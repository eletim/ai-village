import {assessCleanup,cleanupReceiptNext} from './cleanup-assessment.mjs';
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail=m=>{throw Object.assign(Error(m),{status:409});};
export const cleanupGuidance='掃除は削除済みAgentへの明示許可が必要です。管理終了だけでは外部停止/掃除は禁止。停止と掃除まで同じ人間依頼で許可済みなら追加依頼は不要です。agents cleanup-plan AGENT_ID [--force] のassessment.inventory/nextで残存と次操作を照合します。session remainsなら同じcleanupを繰り返さず、所有/許可一致時は削除後もagents stop AGENT_ID→agents stop-status AGENT_ID→再計画→agents cleanup AGENT_ID JSON {operationId,planVersion,planHash} [--force]→再計画のassessment.allAbsentまで進めます。空計画・観測不能・不明・zombieは全対象不在ではありません。forceは明示許可だけ、曖昧な「全部掃除」から推定しません。共有/別世代/所有不一致は停止せず理由を報告。応答不明はagents cleanup-receipt/stop-statusで保存結果を照会し停止や掃除を盲目的に再送しません。cleanup同operationId再照会はpeer receipt読取のみです。';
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
 const startingScope=hash(scope(a));
 const claims=d.data.agents.filter(x=>x.id!==id).flatMap(x=>(x.ownedProcesses||[]).map(r=>({agentId:x.id,pid:r.pid,start:r.start}))).sort((a,b)=>a.pid-b.pid||a.agentId.localeCompare(b.agentId));
 let bound,peer,error;try{bound=await binding(d,a);peer=await d.pmux(a,'project-workspace','cleanup-plan',JSON.stringify({...bound.target,force}));if(peer.version!==1)throw Error('Unsupported cleanup version');}catch(e){error=e.message;}
 let items=peer?.items;
 if(!items){
  const records=[...(a.ownedProcesses||[]),...(bound?.slot.shell?.pid?[{...bound.slot.shell,start:bound.slot.shell.startTicks}]:[])];
  try{items=JSON.parse(await d.execute(a,['python3','-c',readOnlyProcesses,JSON.stringify(records)])).map(r=>({id:'pid:'+r.pid,status:'blocked',action:null,observation:r,reason:'PurpleMux cleanup API unavailable; no fallback to stop. '+error}));}catch(e){items=[{status:'blocked',action:null,reason:error+'; OS read: '+e.message}];}
  for(const tabId of [a.tabId,bound?.slot.shell?.tabId].filter(Boolean))items.push({id:'display:'+tabId,status:'blocked',action:null,reason:'display-only ownership-fenced cleanup API unavailable'});
 }
 const conflicts=(peer?.items||[]).filter(i=>i.record&&claims.some(c=>c.pid===i.record.pid)).map(i=>i.id);
 if(hash(scope(a))!==startingScope)error='Agent ownership changed during read';
 const assessment=await assessCleanup(d,a,bound?.slot,peer,items,conflicts,error);
 const boundary={scope:scope(a),claims};return {assessment,next:assessment.next,planVersion:1,agentId:id,force,canExecute:!!peer&&!error&&!conflicts.length,blockers:[...(error?[error]:[]),...conflicts.map(i=>'other Agent ownership: '+i)],items,boundary,peer,target:bound?.target,planHash:hash({boundary,force,peerHash:peer?.planHash||null})};
}
export async function cleanupAgent(d,id,x,{force=false}={}){
 if(!x||typeof x.operationId!=='string'||!/^[-\w]{8,100}$/.test(x.operationId)||x.planVersion!==1||typeof x.planHash!=='string'||Object.keys(x).some(k=>!['operationId','planVersion','planHash'].includes(k)))fail('operationId/planVersion/planHashが必要です。'+cleanupGuidance);
 return d.locked('projects',()=>d.locked(id,async()=>{
  const a=d.agent(id);if(!a.deletedAt)fail('削除済みAgent専用です');
  let op=(a.cleanups||[]).find(o=>o.operationId===x.operationId);
  if(op){
   if(op.planHash!==x.planHash||op.force!==force)fail('操作IDの再利用です');
   if(op.state==='received')return {...structuredClone(op),next:cleanupReceiptNext(op)};
   let receipt;try{const b=await binding(d,a);if(hash(scope(a))!==op.scopeHash)fail('所有が変わっています');receipt=await d.pmux(a,'project-workspace','cleanup-receipt',JSON.stringify({...b.target,operationId:x.operationId}));}catch(e){return {...structuredClone(op),next:cleanupReceiptNext(op),reconciliationError:e.message};}
   if(!receipt)return {...structuredClone(op),next:cleanupReceiptNext(op),reconciliationError:'peer receipt absent; no resend'};
   await d.persist(async()=>{op.result=receipt;op.state='received';op.history.push({at:new Date().toISOString(),kind:'receipt-reconciled'});await d.save();});return {...structuredClone(op),next:cleanupReceiptNext(op)};
  }
  const plan=await cleanupPlan(d,id,{force});if(!plan.canExecute||plan.planHash!==x.planHash)fail('計画/所有/対応版を再照合してください。'+plan.blockers.join('; '));
  op={...x,force,state:'intent',scopeHash:hash(scope(a)),plan,history:[{at:new Date().toISOString(),kind:'intent'}]};
  await d.persist(async()=>{(a.cleanups||=[]).push(op);await d.save();});
  let result;try{result=await d.pmux(a,'project-workspace','cleanup',JSON.stringify({...plan.target,operationId:x.operationId,version:1,planHash:plan.peer.planHash,force}));}catch(e){await d.persist(async()=>{op.state='unknown';op.error=e.message;op.history.push({at:new Date().toISOString(),kind:'unknown'});await d.save();});return {...structuredClone(op),next:cleanupReceiptNext(op)};}
  await d.persist(async()=>{op.state='received';op.result=result;op.history.push({at:new Date().toISOString(),kind:'receipt'});await d.save();});return {...structuredClone(op),next:cleanupReceiptNext(op)};
 }));
}
