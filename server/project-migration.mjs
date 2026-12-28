import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
import {createHash} from 'node:crypto';
import {ensureProjectWorkspace} from './project-workspaces.mjs';
const fail=message=>{throw Object.assign(Error(message),{status:409});};
// Preparation changes ownership mode, not running sessions or historical outcomes.
// Existing members enter managed slots only through stop + adopt-runtime.
export async function prepareProjectMigration(d,id,x){
 if(!x||typeof x.operationId!=='string'||!/^[\w-]{8,100}$/.test(x.operationId)||!Number.isInteger(x.revision)||Object.keys(x).some(k=>!['operationId','revision'].includes(k)))fail('operationId/revisionが必要です');
 return d.locked('projects',async()=>{
  const p=d.writableProject(id);
  if(p.workspaceMigration){if(p.workspaceMigration.operationId!==x.operationId||p.workspaceMigration.revision!==x.revision)fail('既存の移行操作を確認してください');}
  else{
   if(p.workspaceMode==='project'||p.revision!==x.revision)fail('Projectの方式またはrevisionが変更されています');
   const members=d.data.agents.filter(a=>a.projectId===id&&!a.deletedAt);
   if(!members.length)fail('移行対象がありません');
   for(const a of members){const c=await d.pmux(a,'project-workspace','identity');if(c.version!==1||!c.endpointId||!c.providers?.includes(a.provider))fail('接続先の管理機能が未対応です');}
   p.workspaceMigration={operationId:x.operationId,revision:x.revision,at:new Date().toISOString(),state:'preparing',legacy:members.map(a=>({agentId:a.id,connection:structuredClone(a.connection),workspaceId:a.workspaceId,tabId:a.tabId,sessionName:a.sessionName}))};
   p.workspaceMode='project';p.revision++;await d.save();
  }
  // ensureProjectWorkspace records intent and queries uncertain receipts; no replay.
  try{for(const item of p.workspaceMigration.legacy){const a=d.agent(item.agentId);await ensureProjectWorkspace(d,p,a);}}catch(error){if(error.persistenceFailure)throw error;p.workspaceMigration.state='unknown';p.workspaceError=error.message;await d.save();return structuredClone(p);}
  p.workspaceMigration.state='prepared';await d.save();return structuredClone(p);
 });
}
export async function verifyLegacyWorkspacesAbsent(d,p){
 for(const old of [...(p.workspaceMigration?.legacy||[]),...(p.workspaceResetHistory||[]).flatMap(h=>h.bindings||[])]){
  if(!old.workspaceId)continue;
  const r=await d.pmux({connection:old.connection},'workspaces');
  if(!Array.isArray(r.workspaces)||r.workspaces.some(w=>w.id===old.workspaceId))throw Error('旧Workspaceの整理が未確認です: '+old.workspaceId);
 }
}

// Explicit generation exchange may preserve terminal-but-unconfirmed outcomes.
// Explicitly prepared exchanges may carry a never-dispatched queue unchanged.
// Sent/running and any queued transport evidence still block the exchange.
export function endedProjectHistory(data,a,{preserveQueued=false}={}){
 const p=data.projects.find(p=>p.id===a.projectId);
 let pendingExchange=false;try{const u=a.runtimeUpgrade,x=JSON.parse(u?.payload||'null');pendingExchange=!!u?.candidate&&u.candidate.id===a.id&&x?.operationId===u.operationId&&x?.preserveEndedHistory===true;}catch{}
 if(p?.workspaceMode!=='project'||(!p.workspaceMigration&&!(a.managedSlot&&(a.runtimeUpgrade?.state==='prepared'||pendingExchange))))fail('明示準備したProject移行または管理Agentのセッション交換だけに使用できます');
 const runs=data.runs.filter(r=>r.agentId===a.id);
 const reset=data.runtimeResets?.find(o=>o.force&&o.state!=='released'&&o.members.some(m=>m.id===a.id&&['stopped','adopting'].includes(m.stage)&&m.stopProof&&m.oldRuntime.workspaceId===a.workspaceId)&&stoppedRuntimeEvidence(a));
 const stoppedUnknown=r=>reset&&reset.oldRunIds.includes(r.id)&&r.runModel?.state.kind==='unconfirmed'&&!data.requests.some(q=>(q.requestGraph?.nodes||[]).some(w=>w.assignee===a.id&&!['completed','withdrawn'].includes(w.state.kind)));
 if(runs.some(r=>!['ended','cancelled'].includes(r.runModel?.state?.kind)&&!stoppedUnknown(r)&&!(preserveQueued&&r.runModel?.state?.kind==='queued'&&!r.dispatchAttemptedAt&&!r.unknownSince&&!r.sessionId&&!r.turnId&&!r.inputId&&r.runModel.facts?.length===0)))fail('送信待ち・追跡中の入力が残っています');
 return runs.map(r=>({id:r.id,kind:r.runModel.state.kind,outcome:r.runModel.state.outcome,digest:createHash('sha256').update(JSON.stringify(r)).digest('hex')}));
}
