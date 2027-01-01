import {registrationGuidance} from './registration-guidance.mjs';
import {verifyAbsentProcessesScript} from './processes.mjs';
import {releaseProjectShell} from './project-workspaces.mjs';
import {recordStopObservation} from './agent-lifecycle.mjs';
const fail=message=>{throw Object.assign(Error(message+'\n'+registrationGuidance),{status:409});};
export function exitedLaunchProcesses(a,r,b,e){
 const slot=b?.slots?.[a.managedSlot?.id],receipt=e?.receipt,spawned=e?.stages?.spawned;
 if(!r||r.agentId!==a.id||!['ended','cancelled'].includes(r.runModel?.state.kind)||
  b.workspaceId!==a.workspaceId||slot?.agentId!==a.id||slot?.generation!==a.managedSlot.generation||slot?.launchId!==r.id||
  e.operationId!==r.id||e.runId!==r.id||e.projectSlot!==slot.id||e.workspaceId!==a.workspaceId||e.tabId!==a.tabId||
  e.contractHash!==a.inputEnvelope?.hash||e.bodyHash!==r.inputCorrelation?.digest||e.processAbsent!==true||e.processMatches!==false||
  receipt?.workspaceId!==a.workspaceId||receipt?.tabId!==a.tabId||receipt?.sessionName!==a.sessionName||
  receipt?.pid!==a.launchReceipt?.pid||receipt?.startTicks!==a.launchReceipt?.startTicks||
  e.stages?.exit?.stage!=='exited'||e.stages.exit.exitCode!==0||e.stages.exit.signal!==null)
  fail('終了した初回起動の所有・終了記録を照合できません。再送しません');
 const processes=[receipt,spawned].map(p=>({pid:p?.pid,start:p?.startTicks}));
 if(processes.some(p=>!Number.isSafeInteger(p.pid)||p.pid<1||typeof p.start!=='string'||!/^\d+$/.test(p.start))||new Set(processes.map(p=>p.pid)).size!==2)fail('起動プロセスの世代記録が不正です');
 return processes;
}
// Reconcile a previously requested stop from durable successful native exit and
// fresh absence checks. No signal, input, launch, or history reinterpretation.
export async function reconcileRuntimeStop(d,id,x){
 if(!x||typeof x.operationId!=='string'||! /^[\w-]{8,100}$/.test(x.operationId)||!Number.isInteger(x.revision)||Object.keys(x).some(k=>!['operationId','revision'].includes(k)))fail('operationId/revisionが必要です');
 return d.locked(id,async()=>{
  const a=d.writableAgent(d.agent(id));
  if(a.stopReconciliation?.operationId===x.operationId){if(a.stopReconciliation.revision!==x.revision)fail('operationIdの再利用です');return structuredClone(a.stopReconciliation);}
  const absentObservation=a.agentModel?.observation?.connected===true&&a.agentModel.observation.process==='absent';
  if((a.metadataRevision||0)!==x.revision||(a.agentModel?.intent!=='stop'&&!absentObservation)||a.runtimeUpgrade?.state!=='prepared'||!a.managedSlot||a.ownedProcesses)fail('明示準備済みで停止依頼または不在観測がある、所有記録のない管理Agentだけを照合できます');
  const runs=d.data.runs.filter(r=>r.agentId===id);
  if(runs.some(r=>!['ended','cancelled'].includes(r.runModel?.state.kind)))fail('未終了の入力があります');
  const r=runs.find(r=>r.id===a.launchReceipt?.operationId),p=d.project(a.projectId);
  const b=await d.pmux(a,'project-workspace','get',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id}));
  if(!r)fail('初回起動記録がありません');
  const e=await d.pmux(a,'tab','initial-status',r.id),owned=exitedLaunchProcesses(a,r,b,e);
  const absent=async()=>{
   const {tabs}=await d.pmux(a,'tab','list','-w',a.workspaceId);
   if(!Array.isArray(tabs)||tabs.some(t=>t.tabId===a.tabId||t.sessionName===a.sessionName))fail('旧tabの不在を確認できません');
   const v=JSON.parse(await d.execute(a,['python3','-c',verifyAbsentProcessesScript,JSON.stringify(owned)]));
   if(v.absent!==true||v.checked!==owned.length)fail('旧プロセスの不在を確認できません');
  };
  await absent();await releaseProjectShell(d,a);await absent();
  return d.persist(async()=>{
   a.ownedProcesses=owned;a.processVerification={remainingOwned:0,trackedProcesses:owned.length};
   recordStopObservation(a,a.processVerification,new Date().toISOString());a.error=null;
   a.stopReconciliation={operationId:x.operationId,revision:x.revision,launchId:r.id,at:a.terminatedAt,state:'stopped',workspaceId:a.workspaceId,tabId:a.tabId,sessionName:a.sessionName,generation:a.managedSlot.generation,evidence:structuredClone(e)};
   a.metadataRevision=(a.metadataRevision||0)+1;await d.save();return structuredClone(a.stopReconciliation);
  });
 });
}
