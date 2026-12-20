import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {changeRun} from './run-lifecycle.mjs';
import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
const fail=message=>{throw Object.assign(Error(message),{status:409});};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const registration=a=>({id:a.id,projectId:a.projectId,workshopId:a.workshopId,location:a.location,provider:a.provider,cwd:a.cwd,connection:a.connection,launchProfile:a.launchProfile});
const open=w=>['active','waiting','review','submitted'].includes(w.state?.kind);
const runtime=a=>Object.fromEntries(['workspaceId','tabId','sessionName','managedSlot','inputEnvelope','initialInput','ownedProcesses','processVerification','terminatedAt','runtimeMigrations'].filter(k=>a[k]!==undefined).map(k=>[k,structuredClone(a[k])]));
export function resetHeld(d,id){return (d.data.runtimeResets||[]).some(o=>o.state!=='released'&&o.members.some(m=>m.id===id));}
export function resetPlan(d){
 const agents=d.data.agents.filter(a=>!a.deletedAt&&!a.runtimeRetiredTo),ids=new Set(agents.map(a=>a.id));
 const runs=d.data.runs.filter(r=>ids.has(r.agentId));
 const blockers=runs.filter(r=>['sent','running','unconfirmed'].includes(r.runModel?.state.kind)||r.runModel?.state.kind==='queued'&&(r.dispatchAttemptedAt||r.runModel.facts.length)).map(r=>({code:'execution-boundary-required',agentId:r.agentId,runId:r.id,state:r.runModel.state}));
 for(const a of agents){if(!a.projectId||!d.data.projects.some(p=>p.id===a.projectId&&p.workspaceMode==='project'))blockers.push({code:'managed-project-required',agentId:a.id});if(!a.workspaceId||!a.tabId||!a.sessionName)blockers.push({code:'runtime-identity-required',agentId:a.id});}
 for(const q of d.data.requests)if(q.integrity)blockers.push({code:'quarantined-history',humanRequestId:q.id,details:q.integrity});
 const works=d.data.requests.flatMap(q=>(q.requestGraph?.nodes||[]).map(w=>({humanRequestId:q.id,workId:w.id,assignee:w.assignee,state:w.state,pendingInputs:(w.inbox||[]).filter(i=>!i.handledBy&&!i.retiredBy),children:w.children,waits:w.waits,resultDelivery:w.resultDelivery})));
 for(const w of works.filter(open))blockers.push({code:'open-work',humanRequestId:w.humanRequestId,workId:w.workId,state:w.state,reason:'進行中の依頼が残っています'});
 for(const r of runs.filter(r=>r.runModel?.state.kind==='queued'&&!r.dispatchAttemptedAt&&!r.runModel.facts.length))blockers.push({code:'pending-input',runId:r.id,reason:'未送信入力が残っています'});
 const plan={members:agents.map(a=>({...registration(a),revision:a.metadataRevision||0,runtime:runtime(a)})),projects:d.data.projects.map(p=>({id:p.id,revision:p.revision,owner:p.workspaceOwner,bindings:p.workspaceBindings})),works,execution:runs.map(r=>({id:r.id,agentId:r.agentId,model:r.runModel})),blockers};
 return {...plan,planHash:digest(plan)};
}
export async function prepareReset(d,x){
 if(!x||Object.keys(x).some(k=>!['operationId','planHash','reason','force'].includes(k))||x.force!==undefined&&x.force!==true||! /^[\w-]{8,55}$/.test(x.operationId)||!x.planHash||!x.reason?.trim())fail('operationId (8-55 characters)/planHash/reason required');
 return d.locked('runtime-reset',async()=>{
  const old=d.data.runtimeResets?.find(o=>o.id===x.operationId);if(old){if(old.planHash!==x.planHash||old.reason!==x.reason||old.force!==(x.force===true))fail('Operation reused');return structuredClone(old);}
  if(d.data.runtimeResets?.some(o=>o.state!=='released'))fail('Existing reset must be inspected');
  const plan=resetPlan(d);if(plan.planHash!==x.planHash)fail('Reset inventory changed; read a fresh plan');const blocked=plan.blockers.filter(b=>!x.force||!['open-work','pending-input','execution-boundary-required'].includes(b.code));if(blocked.length)fail('Reset blocked: '+JSON.stringify(blocked));
  if(plan.execution.some(r=>r.model.state.kind==='queued'&&r.model.facts.length))fail('Ambiguous queued execution must be inspected');
  // Backup before fencing/stopping; capture exact records without copying secrets to output.
  const parent=resolve(d.dir,'runtime-reset');await mkdir(parent,{recursive:true,mode:0o700});const dir=resolve(parent,x.operationId);await mkdir(dir,{mode:0o700});
  await backup(d.store.db,resolve(dir,'before.sqlite'));
  await writeFile(resolve(dir,'inventory.json'),JSON.stringify(plan,null,2),{flag:'wx',mode:0o600});
  return d.persist(async()=>{
   if(resetPlan(d).planHash!==x.planHash)fail('Reset inventory changed during backup');
   const o={id:x.operationId,force:x.force===true,oldRunIds:plan.execution.map(r=>r.id),aborted:[],planHash:x.planHash,reason:x.reason,createdAt:new Date().toISOString(),backup:resolve(dir,'before.sqlite'),state:'held',members:plan.members.map(a=>({id:a.id,registration:registration(a),oldRuntime:a.runtime,stage:'held'})),projects:structuredClone(plan.projects)};
   (d.data.runtimeResets||=[]).push(o);
   if(o.force){
    const reason='再初期化で打ち切り: '+o.id+' / '+o.reason;
    for(const q of d.data.requests){
     const ids=(q.requestGraph?.nodes||[]).filter(open).map(w=>w.id);
     for(const wid of ids){const w=q.requestGraph.nodes.find(w=>w.id===wid);if(!open(w))continue;d.flow.withdrawLocked(q,w,{actor:'human',reason});}
     if(ids.length){q.runtimeReset={operationId:o.id,at:o.createdAt,workIds:ids,reason};q.revision++;o.aborted.push({humanRequestId:q.id,workIds:ids,reason});}
    }
    for(const r of d.data.runs.filter(r=>o.oldRunIds.includes(r.id)&&r.runModel.state.kind==='queued'))changeRun(r,{type:'cancel',actor:'human'});
   }
   await d.save();return structuredClone(o);
  });
 });
}
export async function advanceReset(d,id){return d.locked('runtime-reset',async()=>{
 const o=d.data.runtimeResets?.find(o=>o.id===id);if(!o)fail('Reset not found');if(['prepared','released'].includes(o.state))return structuredClone(o);
 const save=()=>d.persist(async()=>{await d.save();});
 try{
  if(digest(d.data.agents.filter(a=>!a.deletedAt&&!a.runtimeRetiredTo).map(a=>a.id).sort())!==digest(o.members.map(m=>m.id).sort()))fail('Current Agent membership changed; inspect inventory');
  for(const m of o.members){const a=d.agent(m.id);if(digest(registration(a))!==digest(m.registration))fail('Agent registration changed: '+m.id);}
  if(d.data.requests.some(q=>(q.requestGraph?.nodes||[]).some(open))||d.data.runs.some(r=>!o.oldRunIds.includes(r.id)&&['queued','sent','running','unconfirmed'].includes(r.runModel.state.kind)))fail('New work/input after inventory; inspect and explicitly withdraw, never continue automatically');
  // Recheck boundary immediately before EACH stop. A concurrent send sees the fence.
  for(const m of o.members){
   if(!['held','stopping'].includes(m.stage))continue;const a=d.agent(m.id);
   if(!o.force&&d.data.runs.some(r=>r.agentId===m.id&&['sent','running','unconfirmed'].includes(r.runModel.state.kind)))fail('Execution remains active or unknown: '+m.id);
   if(m.stage==='stopping'&&!stoppedRuntimeEvidence(a))fail('Previous stop unresolved; inspect ownership and use formal stop explicitly: '+m.id);
   if(m.stage==='held'){m.stage='stopping';await save();await d.stop(m.id);}
   if(!stoppedRuntimeEvidence(a))fail('Stop process absence not confirmed: '+m.id);
   m.stopProof=runtime(a);m.stage='stopped';await save();
  }
  // Rotate only after all target runtime processes have confirmed stop evidence.
  if(!o.rotated){await d.persist(async()=>{
   for(const prior of o.projects){const p=d.project(prior.id);if(!o.members.some(m=>m.registration.projectId===p.id))continue;
    if(p.workspaceOwner!==prior.owner||digest(p.workspaceBindings)!==digest(prior.bindings))fail('Project workspace binding changed');
    (p.workspaceResetHistory||=[]).push({operationId:id,owner:p.workspaceOwner,bindings:structuredClone(p.workspaceBindings),at:new Date().toISOString()});
    p.workspaceOwner=randomUUID();p.workspaceBindings=[];p.revision++;
    p.workspaceMigration||={operationId:id,state:'prepared',legacy:o.members.filter(m=>m.registration.projectId===p.id).map(m=>({agentId:m.id,connection:m.registration.connection,...m.oldRuntime}))};
   }o.rotated=true;await d.save();});}
  for(const m of o.members){
   const a=d.agent(m.id);if(m.stage==='adopted')continue;
   const operationId=id+'-'+m.id;
   const done=a.runtimeMigrations?.find(r=>r.operationId===operationId);
   if(done){m.stage='adopted';m.newRuntime=structuredClone(done.newRuntime);await save();continue;}
   if(m.stage==='adopting')fail('Adoption receipt unresolved; inspect saved candidate, never repeat creation: '+m.id);
   if(a.initialInput){await d.persist(async()=>{delete a.initialInput;await d.save();});}
   await d.prepareRuntime(a.id,{operationId:operationId+'-prepare',revision:a.metadataRevision||0});
   m.stage='adopting';await save();
   const receipt=await d.adoptRuntime(a.id,{operationId,revision:a.metadataRevision||0,preserveEndedHistory:true,handover:'Runtime reset '+id+'. Prior work is historical only. No business handover, continuation or replay. Only new authorized work may start.'});
   if(!receipt.newRuntime)fail('Adoption not confirmed: '+m.id);
   m.newRuntime=structuredClone(receipt.newRuntime);m.stage='adopted';await save();
  }
  o.state='prepared';delete o.error;await save();
 }catch(e){if(e.persistenceFailure)throw e;o.state='blocked';o.error=e.message;await save();}
 return structuredClone(o);
});}
export async function resumeReset(d,id){return d.locked('runtime-reset',()=>d.persist(async()=>{
 const o=d.data.runtimeResets?.find(o=>o.id===id);if(!o)fail('Reset not found');if(o.state==='released')return structuredClone(o);
 if(digest(d.data.agents.filter(a=>!a.deletedAt&&!a.runtimeRetiredTo).map(a=>a.id).sort())!==digest(o.members.map(m=>m.id).sort()))fail('Current Agent membership changed; inspect inventory');
 if(o.state!=='prepared'||o.members.some(m=>m.stage!=='adopted'))fail('Every runtime must be adopted before release');
 if(d.data.requests.some(q=>(q.requestGraph?.nodes||[]).some(open))||d.data.runs.some(r=>['queued','sent','running'].includes(r.runModel.state.kind)))fail('Pending work/input remains; release cannot continue old business');
 for(const m of o.members){const a=d.agent(m.id);if(digest(registration(a))!==digest(m.registration)||a.workspaceId!==m.newRuntime.workspaceId||a.managedSlot?.id!==m.newRuntime.managedSlot?.id)fail('Adopted runtime changed');}
 o.state='released';o.releasedAt=new Date().toISOString();await d.save();return structuredClone(o);
}));}
