import {createHash} from 'node:crypto';
import {verifyInstructionsScript,matchesRunInput} from './input-envelope.mjs';
import {correlate} from './runtime-events.mjs';
import {changeRun} from './run-lifecycle.mjs';
import {applyGraph,validateGraph} from './unified-requests.mjs';
const fail=m=>{throw Object.assign(Error(m),{status:409});};
// Read external evidence, then recheck the exact stored boundary under the existing writer.
// No external input, restart or process operation occurs here.
export async function correctContractEvidence(flow,x){
 const d=flow.d;return d.locked('request-graph',async()=>{
  const q=flow.root(x.humanRequestId),w=flow.work(q,x.workId),r=flow.run(x.actorRunId),payload=JSON.stringify(x),old=q.requestGraph.operations.find(o=>o.id===x.operationId);
  if(old){if(old.payload!==payload||!old.evidenceCorrection)fail('operationIdの再利用です');return structuredClone(old.evidenceCorrection);}
  function boundary(){if(w.replyContract!==6||!r||r.workId!==w.id||r.humanRequestId!==q.id||w.currentRunId!==r.id||w.assignee!==r.agentId||w.runAgents[r.id]!==r.agentId||r.runModel.state.kind!=='unconfirmed'||r.runModel.supersededBy)fail('同じ新契約runの不明状態だけ証拠訂正できます');if(d.data.runs.some(o=>o.id!==r.id&&o.agentId===r.agentId&&['queued','sent','running'].includes(o.runModel?.state.kind)))fail('別の配送/実行があり訂正できません');}
  boundary();const a=d.agent(r.agentId),before=JSON.stringify([a.inputEnvelope,a.workspaceId,a.tabId,a.sessionName,a.connection,r.runModel]);
  return d.locked(a.id,async()=>{
   const fixedHash=createHash('sha256').update(d.startupInstructions(a)).digest('hex');
   if(a.deletedAt||a.deletion||a.runtimeRetiredTo||a.runtimeUpgrade?.state==='prepared'||a.agentModel?.intent==='stop'||a.inputEnvelope?.hash!==fixedHash)fail('現役の固定契約と所有を確認してください');
   if(a.managedSlot)await d.verifyManagedContract(a);
   else {const check=JSON.parse(await d.execute(a,['python3','-c',verifyInstructionsScript,a.workspaceId,a.provider,fixedHash]));if(check.verified!==true)fail('固定契約を確認できません');}
   const status=await d.observationPmux(a,'tab','status','-w',a.workspaceId,a.tabId),snapshot=await d.runtime(a,status),observed=correlate(r,snapshot);
   const input=snapshot.inputs?.find(i=>matchesRunInput(r,i));
   if(!snapshot.available||snapshot.incompleteTail||snapshot.more||snapshot.fileIdentity!==r.baselineRuntime?.fileIdentity||snapshot.sessionId!==a.inputEnvelope.sessionId||status.agentSessionId!==snapshot.sessionId||!input||!['running','completed','failed','interrupted'].includes(observed.state)||!observed.turnId||input.turnId!==observed.turnId||snapshot.turns.at(-1)?.id!==observed.turnId)fail('同じ入力・session・turnの実行/終端証拠を確認できません');
   const existing=r.runModel.facts.findLast(f=>f.type==='input');if(existing&&(existing.sessionId!==snapshot.sessionId||existing.turnId!==observed.turnId||existing.inputId!==input.id&&!input.aliases?.some(i=>i.id===existing.inputId)))fail('元の受付証拠と一致しません');
   const proof={sessionId:snapshot.sessionId,turnId:observed.turnId,inputId:existing?.inputId||input.id,inputHash:input.hash,fileIdentity:snapshot.fileIdentity,contractHash:fixedHash,observedState:observed.state};
   return d.persist(async()=>{
    boundary();if(before!==JSON.stringify([a.inputEnvelope,a.workspaceId,a.tabId,a.sessionName,a.connection,r.runModel]))fail('証拠照合中に所有/状態が変わりました');
    const at=Date.now();(r.evidenceCorrections||=[]).push({operationId:x.operationId,at,priorState:structuredClone(r.runModel.state),proof});
    if(existing)changeRun(r,{type:'reconcile-observation',actor:'program',at,operationId:x.operationId,...proof});
    else changeRun(r,{type:'input',actor:'program',at,sessionId:proof.sessionId,turnId:proof.turnId,inputId:proof.inputId,matchedRunId:r.id,text:input.text||'',competing:false});
    r.sessionId=proof.sessionId;r.turnId=proof.turnId;r.inputId=proof.inputId;
    if(observed.state!=='running'){changeRun(r,{type:'terminal',actor:'program',at,sessionId:proof.sessionId,turnId:proof.turnId,outcome:observed.state==='completed'?'normal':observed.state});r.output=observed.output||r.output;r.finalOutput=observed.finalOutput||r.finalOutput;r.completedAt=new Date(at).toISOString();}
    delete r.error;delete r.unknownSince;applyGraph(d.data,q,{type:'observe',actor:'program'});
    const receipt={runId:r.id,workId:w.id,sent:false,state:r.runModel.state.kind};q.requestGraph.operations.push({id:x.operationId,payload,evidenceCorrection:receipt});q.revision++;validateGraph(d.data,q);await d.save();return receipt;
   });
  });
 });
}
