import {createHash} from 'node:crypto';
import {changeRun,modelOf} from './run-lifecycle.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const unfinished=new Set(['active','waiting','review','submitted']);
const open=w=>unfinished.has(w.state.kind);
const live=r=>['queued','sent','running'].includes(modelOf(r).state.kind);

// Match the subtree withdrawn by withdrawLocked, including descendants assigned
// to other agents. A child retirement must not withdraw its parent or siblings.
function affectedWork(q,id,ownsConversation){
 const nodes=q.requestGraph?.nodes||[];
 const targets=new Set(nodes.filter(w=>open(w)&&(ownsConversation||w.assignee===id)).map(w=>w.id));
 for(let more=true;more;){
  more=false;
  for(const w of nodes)if(targets.has(w.parentId)&&!targets.has(w.id)){targets.add(w.id);more=true;}
 }
 return nodes.filter(w=>targets.has(w.id)&&open(w)).map(w=>({id:w.id,agentId:w.assignee,state:w.state.kind,currentRunId:w.currentRunId,reservation:w.selfResume?.current||null,waits:(w.waits||[]).filter(x=>!x.resolvedAt)}));
}

export function unregisterPlan(d,id){
 const a=d.agent(id),blockers=[],revision=a.metadataRevision||0;
 const projectDeletion=d.data.projects.find(p=>p.id===a.projectId)?.deletion;
 const unavailable=a.deletedAt||(projectDeletion&&projectDeletion.status!=='partial');
 if(a.deletedAt)blockers.push('登録削除済みです');
 else if(projectDeletion)blockers.push('Project削除処理は別途確認が必要です。登録解除では残存資源を削除しません');
 const leaderProjects=d.data.projects.filter(p=>!p.deletedAt&&p.leaderAgentId===id).map(p=>({id:p.id,revision:p.revision}));
 for(const p of leaderProjects)blockers.push('リーダー指定: '+p.id);
 const conversations=new Set(d.data.conversations.filter(c=>c.agentId===id).map(c=>c.id));
 const pending=d.conversations.pendingForAgent(id);
 if(pending)blockers.push('秘書の未完了の仕事・配送があります');
 const requests=[],byRequest=new Map();
 for(const q of d.data.requests){
  const works=affectedWork(q,id,conversations.has(q.conversationId));
  if(!works.length)continue;
  requests.push({id:q.id,revision:q.revision,works});
  byRequest.set(q.id,new Set(works.map(w=>w.id)));
  blockers.push('未完了の依頼: '+q.id);
 }
 const runs=[];
 for(const r of d.data.runs){
  if(r.agentId!==id&&!byRequest.get(r.humanRequestId)?.has(r.workId))continue;
  if(!live(r))continue;
  runs.push({id:r.id,agentId:r.agentId,state:modelOf(r).state.kind});
  blockers.push('未終了の実行: '+r.id);
 }
 const impact={leaderProjects,requests,runs,pending,projectDeletionId:projectDeletion?.operationId||null};
 const retirePlanHash=unavailable?null:createHash('sha256').update(JSON.stringify({id,revision,impact})).digest('hex');
 return {agentId:id,name:a.name,projectId:a.projectId,revision,blockers,canUnregister:!blockers.length,impact,retirePlanHash,
  managementAction:'force-management-end',canRetire:!!retirePlanHash,
  warning:'接続先のプロセスは停止しません。停止は未確認・残存可能性あり。履歴・成果物は残ります。',
  retirement:'retirePlanHashを指定すると表示したリーダー指定を解除し、対象の仕事と配下を打ち切り、村での追跡を終了します。実行済みの外部操作は取り消されません。'};
}

function retire(d,impact,at,operationId){
 const reason='Agent登録解除による打ち切り: '+operationId;
 for(const {id} of impact.leaderProjects){
  const p=d.project(id);p.leaderAgentId=null;p.revision++;p.updatedAt=at;
 }
 for(const {id,works} of impact.requests){
  const q=d.flow.root(id);
  for(const item of works){
   const w=d.flow.work(q,item.id);
   if(open(w))d.flow.withdrawLocked(q,w,{actor:'human',reason});
   if(w.id===q.rootWorkId)q.cancelledAt=at;
  }
  q.revision++;
 }
 for(const {id} of impact.runs){
  const r=d.flow.run(id);
  if(live(r))changeRun(r,modelOf(r).state.kind==='queued'?{type:'cancel',actor:'human'}:{type:'close-tracking',actor:'human',reason});
 }
}

export async function unregisterAgent(d,id,input){
 if(!input||typeof input.operationId!=='string'||!/^[-\w]{8,100}$/.test(input.operationId)||!Number.isInteger(input.revision)||Object.keys(input).some(k=>!['operationId','revision','retirePlanHash'].includes(k)))fail('operationIdとrevisionが必要です',400);
 const forced='retirePlanHash' in input;
 if(forced&&(typeof input.retirePlanHash!=='string'||!input.retirePlanHash))fail('解除計画を確認してください',400);
 return d.locked('projects',()=>d.locked(id,()=>d.locked('request-graph',()=>d.persist(async()=>{
  const a=d.agent(id),old=a.deletion;
  if(old?.mode==='registration-only'&&old.operationId===input.operationId&&old.revision===input.revision&&old.retirePlanHash===input.retirePlanHash)return structuredClone(old);
  if(old?.operationId===input.operationId)fail('以前の削除操作とは別のoperationIdを指定してください');
  const plan=unregisterPlan(d,id);
  if(plan.revision!==input.revision)fail('Agentが更新されています。agents unregister-planで再確認してください');
  if(forced&&plan.retirePlanHash!==input.retirePlanHash)fail('解除対象が変わりました。agents unregister-planで再確認してください');
  if(!forced&&plan.blockers.length)fail(plan.blockers.join('\n')+'\nagents unregister-planで打ち切り対象を確認してください');
  const at=new Date().toISOString();
  if(forced)retire(d,plan.impact,at,input.operationId);
  a.deletion={...input,mode:'registration-only',status:'deleted',startedAt:at,managementResult:'retired',
   stopResult:{status:'unconfirmed',reason:plan.warning,previousObservation:{error:a.error||null,observation:structuredClone(a.agentModel?.observation||null)}},residualCandidate:true,...(old?{previousDeletion:old}:{}),...(forced?{retired:plan.impact}:{})};
  a.deletedAt=at;a.metadataRevision=plan.revision+1;
  d.updateAvailability(a);await d.save();
  return structuredClone(a.deletion);
 }))));
}
