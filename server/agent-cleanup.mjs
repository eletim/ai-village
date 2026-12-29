import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail=m=>{throw Object.assign(Error(m),{status:409});};
export const cleanupGuidance='掃除は削除済みAgentへの別の明示許可が必要です。agents cleanup-plan AGENT_ID [--force] で計画を読み、agents cleanup AGENT_ID JSON {operationId,planVersion,planHash} [--force] を使用します。停止/登録解除だけの許可では掃除・forceは禁止。forceも所有証明必須です。応答不明は agents cleanup-receipt AGENT_ID で読取確認し盲目的に再送しません。';
const scope=a=>({id:a.id,deletedAt:a.deletedAt,revision:a.metadataRevision||0,connectionHash:hash(a.connection),workspaceId:a.workspaceId,slot:a.managedSlot,launch:a.launchReceipt,owned:a.ownedProcesses});
const readOnlyProcesses=`import os,json,sys
out=[]
for r in json.loads(sys.argv[1]):
 try:
  s=open('/proc/'+str(r['pid'])+'/stat').read();t=s[s.rfind(')')+2:].split();v={'pid':r['pid'],'recordedStart':r.get('start'),'currentStart':t[19],'state':t[0],'matches':t[19]==r.get('start'),'recordedBootPresent':bool(r.get('bootId'))}
 except FileNotFoundError:v={'pid':r['pid'],'state':'absent'}
 except Exception:v={'pid':r.get('pid'),'state':'unreadable'}
 out.append(v)
print(json.dumps(out))`;
async function binding(d,a){
 const p=d.project(a.projectId),identity=await d.pmux(a,'project-workspace','identity');
 if(!a.managedSlot||identity.endpointId!==a.managedSlot.bindingEndpoint)fail('接続先所有が一致しません');
 const target={villageId:p.workspaceOwner,projectId:p.id,slotId:a.managedSlot.id};
 const b=await d.pmux(a,'project-workspace','get',JSON.stringify(target)),s=b?.slots?.[a.managedSlot.id];
 if(b?.workspaceId!==a.workspaceId||s?.agentId!==a.id||s.generation!==a.managedSlot.generation||s.launchId!==a.launchReceipt?.operationId)fail('Agent/slot/launch世代が一致しません');
 return {target,slot:s};
}
export async function cleanupPlan(d,id,{force=false}={}){
 const a=d.agent(id);if(!a.deletedAt)fail('削除済みAgent専用です。'+cleanupGuidance);
 const claims=d.data.agents.filter(x=>x.id!==id).flatMap(x=>(x.ownedProcesses||[]).map(r=>({agentId:x.id,pid:r.pid,start:r.start}))).sort((a,b)=>a.pid-b.pid||a.agentId.localeCompare(b.agentId));
 let bound,peer,error;try{bound=await binding(d,a);peer=await d.pmux(a,'project-workspace','cleanup-plan',JSON.stringify({...bound.target,force}));if(peer.version!==1)throw Error('Unsupported cleanup version');}catch(e){error=e.message;}
 let items=peer?.items;
 if(!items){
  const records=[...(a.ownedProcesses||[]),...(bound?.slot.shell?.pid?[{...bound.slot.shell,start:bound.slot.shell.startTicks}]:[])];
  try{items=JSON.parse(await d.execute(a,['python3','-c',readOnlyProcesses,JSON.stringify(records)])).map(r=>({id:'pid:'+r.pid,status:'blocked',action:null,observation:r,reason:'PurpleMux cleanup API unavailable; no fallback to stop. '+error}));}catch(e){items=[{status:'blocked',action:null,reason:error+'; OS read: '+e.message}];}
  for(const tabId of [a.tabId,bound?.slot.shell?.tabId].filter(Boolean))items.push({id:'display:'+tabId,status:'blocked',action:null,reason:'display-only ownership-fenced cleanup API unavailable'});
 }
 const conflicts=(peer?.items||[]).filter(i=>i.record&&claims.some(c=>c.pid===i.record.pid)).map(i=>i.id);
 const boundary={scope:scope(a),claims};return {planVersion:1,agentId:id,force,canExecute:!!peer&&!conflicts.length,blockers:[...(error?[error]:[]),...conflicts.map(i=>'other Agent ownership: '+i)],items,boundary,peer,target:bound?.target,planHash:hash({boundary,force,peerHash:peer?.planHash||null})};
}
export async function cleanupAgent(d,id,x,{force=false}={}){
 if(!x||typeof x.operationId!=='string'||!/^[-\w]{8,100}$/.test(x.operationId)||x.planVersion!==1||typeof x.planHash!=='string'||Object.keys(x).some(k=>!['operationId','planVersion','planHash'].includes(k)))fail('operationId/planVersion/planHashが必要です。'+cleanupGuidance);
 return d.locked('projects',()=>d.locked(id,async()=>{
  const a=d.agent(id);if(!a.deletedAt)fail('削除済みAgent専用です');
  let op=(a.cleanups||[]).find(o=>o.operationId===x.operationId);
  if(op){
   if(op.planHash!==x.planHash||op.force!==force)fail('操作IDの再利用です');
   if(op.state==='received')return structuredClone(op);
   let receipt;try{const b=await binding(d,a);if(hash(scope(a))!==op.scopeHash)fail('所有が変わっています');receipt=await d.pmux(a,'project-workspace','cleanup-receipt',JSON.stringify({...b.target,operationId:x.operationId}));}catch(e){return {...structuredClone(op),reconciliationError:e.message};}
   if(!receipt)return {...structuredClone(op),reconciliationError:'peer receipt absent; no resend'};
   await d.persist(async()=>{op.result=receipt;op.state='received';op.history.push({at:new Date().toISOString(),kind:'receipt-reconciled'});await d.save();});return structuredClone(op);
  }
  const plan=await cleanupPlan(d,id,{force});if(!plan.canExecute||plan.planHash!==x.planHash)fail('計画/所有/対応版を再照合してください。'+plan.blockers.join('; '));
  op={...x,force,state:'intent',scopeHash:hash(scope(a)),plan,history:[{at:new Date().toISOString(),kind:'intent'}]};
  await d.persist(async()=>{(a.cleanups||=[]).push(op);await d.save();});
  let result;try{result=await d.pmux(a,'project-workspace','cleanup',JSON.stringify({...plan.target,operationId:x.operationId,version:1,planHash:plan.peer.planHash,force}));}catch(e){await d.persist(async()=>{op.state='unknown';op.error=e.message;op.history.push({at:new Date().toISOString(),kind:'unknown'});await d.save();});return structuredClone(op);}
  await d.persist(async()=>{op.state='received';op.result=result;op.history.push({at:new Date().toISOString(),kind:'receipt'});await d.save();});return structuredClone(op);
 }));
}
