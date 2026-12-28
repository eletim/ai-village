import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {agentChange,agentControls,recordStopObservation,currentStopObservation} from '../server/agent-lifecycle.mjs';
import {changeRun} from '../server/run-lifecycle.mjs';
import {stopProcessesScript,verifyPaneOwnerScript} from '../server/processes.mjs';
function stopped(a){agentChange(a,{type:'stop',actor:'human'});a.ownedProcesses=[{pid:123,startTicks:456}];recordStopObservation(a,{tracked:1,remainingOwned:0});}
async function setup(t){
 const f=await fixture(t),d=f.service,[old,target,leader]=f.agents;old.location=target.location='workshop';
 const p=await d.putProject({requestId:randomUUID(),name:'cleanup fixture'});for(const a of f.agents)a.projectId=p.id;await d.putProject({revision:p.revision,leaderAgentId:leader.id},p.id);
 const legacy=await d.flow.start(old.id,{requestId:randomUUID(),instruction:'未達の旧仕事'});await d.flow.dispatchReady();changeRun(legacy,{type:'lost',actor:'program',at:Date.now(),reason:'unknown-old-result'});
 const actor=await d.flow.start(leader.id,{requestId:randomUUID(),instruction:'許可済みの整理'});await d.flow.dispatchReady();await f.submit(actor);stopped(old);await d.save();
 const args=()=>({operationId:'work-transfer-test',planHash:d.transferWorkPlan(old.id,target.id).planHash,targetAgentId:target.id,actorRunId:actor.id,reason:'未達と履歴を保持して責任だけ移管'});
 return {f,d,old,target,leader,legacy,actor,args};
}
test('current stop ownership overrides stale carrier only for the verified runtime',()=>{
 const a={id:'a',workspaceId:'w',tabId:'t',sessionName:'s',connection:{connectionType:'local'},agentModel:{id:'a',intent:'stop',observation:null},ownedProcesses:[{pid:4,startTicks:1}],executionObservation:{at:1}};
 recordStopObservation(a,{remainingOwned:0},'2026-01-01T00:00:00.000Z');assert.equal(agentControls(a).state,'terminated');assert(currentStopObservation(a));
 for(const change of [b=>b.sessionName='new',b=>b.workspaceId='new',b=>b.ownedProcesses[0].startTicks=2,b=>b.runtimeUpgrade={operationId:'new'},b=>b.executionObservation.at=Date.parse(b.terminatedAt)+1,b=>b.agentModel.intent='start',b=>b.processVerification.remainingOwned=1]){const b=structuredClone(a);change(b);assert.equal(currentStopObservation(b),false);assert.notEqual(agentControls(b).state,'terminated');}
 const restarted=JSON.parse(JSON.stringify(a));assert.equal(agentControls(restarted).state,'terminated');
 agentChange(restarted,{type:'observe',actor:'program',observation:{connected:true,process:'alive',activity:'idle'}});assert.equal(currentStopObservation(restarted),false);
});
test('stop rechecks ownership after lost response; deletion does not replay an uncertain stop',async t=>{
 const {f,d,old}=await setup(t);d.data.requests=[];d.data.runs=[];old.executionObservation={at:1};let checks=0,failClose=true;
 d.execute=async(a,args)=>{if(args[0]==='purplemux'&&args[2]==='list')return JSON.stringify({tabs:failClose?[{tabId:a.tabId,sessionName:a.sessionName}]:[]});if(args[0]==='purplemux'&&args[2]==='close'){failClose=false;throw Error('lost-close-response');}if(args[0]==='python3'&&args[2]===verifyPaneOwnerScript)return JSON.stringify({matches:true});if(args[0]==='python3'&&args[2]===stopProcessesScript){checks++;return JSON.stringify({tracked:1,remainingOwned:0});}throw Error('unexpected');};
 await d.stop(old.id,{requireProcessEvidence:true});assert.match(old.error,/lost-close-response/);
 const save=d.save;let calls=0;d.save=async()=>{if(++calls===2)throw Object.assign(Error('save-failure'),{persistenceFailure:true});return save.call(d);};
 const x={operationId:'cleanup-delete-test',revision:old.metadataRevision||0};await assert.rejects(d.deleteAgent(old.id,x),/save-failure/);d.save=save;assert.equal(old.deletedAt,undefined);
 const n=checks,final=await d.deleteAgent(old.id,x);assert.equal(final.status,'deleted');assert.equal(final.stopResult.status,'unconfirmed');assert.equal(final.residualCandidate,true);assert.equal(checks,n);
 assert.deepEqual(await d.deleteAgent(old.id,x),final);assert.equal(checks,n);
 await f.restart();assert.deepEqual(f.service.agent(old.id).deletion,final);

});
test('work transfer preserves unknowns, input and historical ownership; no resend after restart',async t=>{
 const {f,d,old,target,legacy,args}=await setup(t);const before=structuredClone(legacy),n=d.data.runs.length,sends=f.sent.length,x=args();
 const receipt=await d.transferWork(old.id,x);assert.equal(receipt.execution,'not-started');assert.deepEqual(legacy,before);const w=d.flow.work(d.flow.root(legacy.humanRequestId),legacy.workId);assert.equal(w.assignee,target.id);assert.equal(w.runAgents[legacy.id],old.id);
 assert.deepEqual(await d.transferWork(old.id,x),receipt);await assert.rejects(d.transferWork(old.id,{...x,reason:'changed'}),/再利用/);
 await f.restart();await f.service.tick();assert.equal(f.service.data.runs.length,n);assert.equal(f.sent.length,sends);assert.deepEqual(f.service.flow.run(legacy.id),before);assert.equal(f.service.flow.root(legacy.humanRequestId).integrity,undefined);
});
test('transfer rejects stale/wrong authority/scheduled/active, rollback on save failure',async t=>{
 const {d,old,legacy,args}=await setup(t);const x=args();await assert.rejects(d.transferWork(old.id,{...x,actorRunId:legacy.id}),/リーダー/);
 const w=d.flow.work(d.flow.root(legacy.humanRequestId),legacy.workId);w.selfResume={current:{status:'scheduled'}};await assert.rejects(d.transferWork(old.id,x),/対象変更/);await assert.rejects(d.transferWork(old.id,args()),/予約/);delete w.selfResume;
 old.processVerification.remainingOwned=1;await assert.rejects(d.transferWork(old.id,args()),/正式停止/);old.processVerification.remainingOwned=0;
 const save=d.save;d.save=async()=>{throw Error('save-failure');};await assert.rejects(d.transferWork(old.id,args()),/save-failure/);d.save=save;assert.equal(d.flow.work(d.flow.root(legacy.humanRequestId),legacy.workId).assignee,old.id);
});
test('monitor end cancels reservation as program management, preserves original permission and unknowns, restart idempotent',async t=>{
 const {f,d,old,legacy,actor}=await setup(t),q=d.flow.root(legacy.humanRequestId),w=d.flow.work(q,legacy.workId);
 w.metadata.diagnosticPurpose={kind:'fixture-original-permission'};w.selfResume={version:1,current:{id:randomUUID(),at:new Date().toISOString(),text:'monitor',actorRunId:legacy.id,status:'scheduled',event:'self-check'},history:[]};await d.save();const before=structuredClone(legacy),permission=structuredClone(w.metadata);
 const x={operationId:'end-monitor-test',planHash:d.endMonitorPlan(q.id).planHash,actorRunId:actor.id,reason:'許可された監視終了'};
 const save=d.save;d.save=async()=>{throw Error('save-failure');};await assert.rejects(d.endMonitor(q.id,x),/save-failure/);d.save=save;assert.equal(d.flow.work(q,legacy.workId).state.kind,'active');
 const receipt=await d.endMonitor(q.id,x),after=d.flow.work(q,legacy.workId);assert.equal(after.state.kind,'withdrawn');assert.equal(after.selfResume.current.status,'cancelled');assert.deepEqual(after.metadata,permission);assert.deepEqual(legacy,before);assert.equal(after.decisions.at(-1).actor,'program');
 assert.deepEqual(await d.endMonitor(q.id,x),receipt);await f.restart();assert.deepEqual(await f.service.endMonitor(q.id,x),receipt);assert.equal(f.service.flow.root(q.id).integrity,undefined);
});
test('non diagnostic request cannot be cancelled through monitor management',async t=>{const {d,legacy}=await setup(t);assert.throws(()=>d.endMonitorPlan(legacy.humanRequestId),/常設診断/);});
test('a reused pane generation is rejected without close or signals',async t=>{
 const {d,old}=await setup(t);let mutations=0;
 d.execute=async(a,args)=>{if(args[0]==='purplemux'&&args[2]==='list')return JSON.stringify({tabs:[{tabId:a.tabId,sessionName:a.sessionName}]});if(args[0]==='python3'&&args[2]===verifyPaneOwnerScript)return JSON.stringify({matches:false});mutations++;throw Error('must not mutate');};
 await d.stop(old.id,{requireProcessEvidence:true});assert.match(old.error,/世代/);assert.equal(mutations,0);assert.notEqual(agentControls(old).state,'terminated');
});
test('child and root transfer preserve result versions and delivery history, held work cannot block the new owners task',async t=>{
 const {f,d,old,target,actor,args}=await setup(t);const childRoot=await d.flow.start(f.agents[3].id,{requestId:randomUUID(),instruction:'parent'});await d.flow.dispatchReady();await f.submit(childRoot);
 old.agentModel.intent=null;delete old.executionObservation;agentChange(old,{type:'observe',actor:'program',observation:{connected:true,process:'alive',activity:'idle'}});const delegated=await f.delegate(childRoot,old),child=d.flow.run(delegated.currentRunId);stopped(old);changeRun(child,{type:'dispatch-blocked',actor:'program',at:Date.now(),reason:'fixture-unavailable'});await d.flow.settle();
 const q=d.flow.root(child.humanRequestId),w=d.flow.work(q,child.workId),before=structuredClone(w),run=structuredClone(child);
 await d.transferWork(old.id,args());assert.equal(d.flow.work(q,w.id).assignee,target.id);assert.deepEqual(d.flow.work(q,w.id).submissions,before.submissions);assert.deepEqual(d.flow.work(q,w.id).inbox,before.inbox);assert.deepEqual(child,run);
 const next=await d.flow.start(target.id,{requestId:randomUUID(),instruction:'independent authorized task'});assert.equal(d.flow.schedulable(next),true);assert.equal(d.flow.schedulable(child),false);assert.equal(d.flow.schedulable(actor),true);
 const count=d.data.runs.length;await f.restart();await f.service.flow.pump(false,undefined,false);assert.equal(f.service.data.runs.length,count);
});
