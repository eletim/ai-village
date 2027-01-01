import {modelOf} from './run-lifecycle.mjs';
import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
const recovery='。明示許可された打ち切り・登録解除は village agents unregister-plan AGENT_ID で影響を照合し、agents unregister を使用してください。停止は未確認として扱います';
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
export async function deleteAgent(d,id,input){return d.locked('projects',async()=>{
 if(!input||typeof input.operationId!=='string'||!/^[\w-]{8,100}$/.test(input.operationId)||!Number.isInteger(input.revision)||Object.keys(input).some(k=>!['operationId','revision'].includes(k)))fail('operationIdとrevisionが必要です',400);
 const a=d.agent(id);let attempt=false;
 await d.locked(id,()=>d.persist(async()=>{
  if(a.deletion){
   if(a.deletion.operationId!==input.operationId||a.deletion.revision!==input.revision)fail('削除操作が更新されています');
   return;
  }
  if(d.agentDeleting(a))fail('削除処理中または削除済みです');
  if((a.metadataRevision||0)!==input.revision)fail('Agentが更新されています');
  if(d.conversations.pendingForAgent(id))fail('会話へ戻る未完了の仕事・配送があるAgentは削除できません。依頼の処理方針を先に確認してください'+recovery);
  const led=d.data.projects.filter(p=>!p.deletedAt&&p.leaderAgentId===id);
  if(led.length)fail('Projectのリーダーに設定されています。先にリーダーを解除してから削除してください: '+led.map(p=>p.name||p.id).join(', ')+recovery);
  if(d.data.requests.some(q=>q.requestGraph?.nodes.some(n=>n.assignee===id&&['active','waiting','review','submitted'].includes(n.state.kind)))||d.data.runs.some(r=>r.agentId===id&&['queued','sent','running'].includes(modelOf(r).state.kind)))fail('未完了の依頼があるAgentは削除できません。依頼を確認し、正式に完了または打切りを判断してください'+recovery);
  // Persist the write fence and single stop intent before any external operation.
  a.deletion={...input,status:'running',startedAt:new Date().toISOString(),stopResult:{status:'attempting'}};
  d.updateAvailability(a);await d.save();attempt=true;
 }));
 if(a.deletion.status==='deleted')return structuredClone(a.deletion);
 let stopResult={status:'unconfirmed',reason:'以前の停止結果が不明です。停止は再送せず、管理登録だけ整理しました'};
 if(attempt){
  try{
   await d.stop(id,{requireProcessEvidence:true,requireExistingOwnership:true});
   stopResult=stoppedRuntimeEvidence(a)?{status:'confirmed'}:{status:'unconfirmed',reason:a.error||'所有プロセスの終了未確認'};
  }catch(e){if(e.persistenceFailure)throw e;stopResult={status:'unconfirmed',reason:e.message};}
 }
 return d.persist(async()=>{
  a.deletion.status='deleted';a.deletion.managementResult='retired';a.deletion.stopResult=stopResult;a.deletion.residualCandidate=stopResult.status!=='confirmed';a.deletion.error=null;
  a.deletedAt ||= new Date().toISOString();a.metadataRevision=(a.metadataRevision||0)+1;
  // No process absence, native success or historical run result is invented here.
  await d.save();return structuredClone(a.deletion);
 });
});}
