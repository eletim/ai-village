import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {purposeFixture} from './purpose-fixture.js';
import {VillageOperations} from '../server/operations.mjs';
import {orderedAgents} from '../src/board-state.js';

const cli=f=>(...args)=>new VillageOperations({dir:f.options.dir},null,{direct:f.service}).execute(['agents',...args]);
async function setup(t){
 const {f,first,human}=await purposeFixture(t),d=f.service;
 await d.tick();
 const run=d.flow.run(first.runId),id=run.agentId,project=d.agent(id).projectId;
 await f.submit(run);
 assert.equal(run.runModel.state.kind,'running');
 assert.equal(d.project(project).leaderAgentId,id);
 f.offline(true);
 const cmd=cli(f),plan=async(target=id)=>(await cmd('unregister-plan',target)).result;
 const remove=(p,operationId=randomUUID())=>cmd('unregister',p.agentId,JSON.stringify({operationId,revision:p.revision,retirePlanHash:p.retirePlanHash}));
 return {f,d,first,human,run,id,project,plan,remove,cmd};
}

test('offline leader: one explicit retirement withdraws work and clears leadership durably',async t=>{
 const {f,d,first,human,run,id,project,plan,remove,cmd}=await setup(t);
 const p=await plan(),op=randomUUID(),sent=f.sent.length;
 assert.equal(p.canUnregister,false);
 const plain=await cmd('unregister',id,JSON.stringify({operationId:op,revision:p.revision}));
 assert.equal(plain.ok,false);
 const result=await remove(p,op);
 assert.ok(result.ok,result.error);
 assert.deepEqual(result.result.retired.leaderProjects.map(x=>x.id),[project]);
 assert.equal(result.result.stopResult.status,'unconfirmed');
 assert.equal(d.project(project).leaderAgentId,null);
 assert.equal(d.flow.root(first.humanRequestId).requestGraph.nodes[0].state.kind,'withdrawn');
 assert.equal(d.flow.run(run.id).runModel.state.reason,'human-closed-tracking');
 const restored=await f.restart();
 await restored.tick();
 const replay=await new VillageOperations({dir:f.options.dir},null,{direct:restored}).execute(['agents','unregister',id,JSON.stringify({operationId:op,revision:p.revision,retirePlanHash:p.retirePlanHash})]);
 assert.ok(replay.ok,replay.error);assert.deepEqual(replay.result,result.result);
 assert.equal(restored.project(project).leaderAgentId,null);
 assert.equal(restored.flow.root(first.humanRequestId).requestGraph.nodes[0].state.kind,'withdrawn');
 assert.equal(restored.flow.run(human.id).finalOutput,human.finalOutput);
 assert.ok(restored.flow.run(run.id).runModel.facts.some(x=>x.type==='input'));
 assert.ok(!orderedAgents(restored.snapshot().agents).some(a=>a.id===id));
 assert.equal(f.sent.length,sent);
 f.offline(false);
 const replacement=f.agents[3].id;
 await restored.putProject({revision:restored.project(project).revision,leaderAgentId:replacement},project);
 assert.equal(restored.project(project).leaderAgentId,replacement);
});

test('later delegation invalidates the plan; removing a child leaves the leader active',async t=>{
 const {f,d,run,id,project,plan,remove,first}=await setup(t);
 const stale=await plan();
 f.offline(false);
 const child=await f.delegate(run,f.agents[3]);
 f.offline(true);
 const refused=await remove(stale);
 assert.equal(refused.ok,false);assert.match(refused.error,/対象が変わり/);
 assert.equal(d.project(project).leaderAgentId,id);
 assert.equal((await plan()).impact.requests[0].works.length,2);
 const p=await plan(f.agents[3].id);
 assert.deepEqual(p.impact.requests[0].works.map(w=>w.id),[child.id]);
 const result=await remove(p);
 assert.ok(result.ok,result.error);
 assert.equal(d.project(project).leaderAgentId,id);
 assert.equal(d.flow.run(run.id).runModel.state.kind,'running');
 assert.equal(d.flow.run(child.currentRunId).runModel.state.kind,'cancelled');
 assert.equal(d.flow.root(first.humanRequestId).requestGraph.nodes[0].state.kind,'active');
});

test('retiring an offline secretary closes pending conversation work without deleting its worker',async t=>{
 const {f,human,id,plan,remove,project,first}=await setup(t);
 const p=await plan(human.agentId);
 assert.ok(p.impact.pending);
 const originalRuns=f.service.data.runs.filter(r=>r.agentId===human.agentId).length;
 const result=await remove(p);
 assert.ok(result.ok,result.error);
 const restored=await f.restart();
 await restored.tick();
 assert.equal(restored.project(project).leaderAgentId,id);
 assert.equal(restored.flow.root(first.humanRequestId).requestGraph.nodes[0].state.kind,'withdrawn');
 assert.ok(!restored.agent(id).deletedAt);
 assert.equal(restored.conversations.pendingForAgent(human.agentId),false);
 assert.equal(restored.data.runs.filter(r=>r.agentId===human.agentId).length,originalRuns);
});

test('failed save cannot partially unregister or withdraw work',async t=>{
 const {d,id,plan,remove,run,first,project}=await setup(t);
 const p=await plan(),save=d.save;
 d.save=async()=>{throw Object.assign(Error('test write failure'),{persistenceFailure:true});};
 const result=await remove(p);d.save=save;
 assert.equal(result.ok,false);assert.match(result.error,/test write failure/);
 assert.ok(!d.agent(id).deletedAt);
 assert.equal(d.project(project).leaderAgentId,id);
 assert.equal(d.flow.root(first.humanRequestId).requestGraph.nodes[0].state.kind,'active');
 assert.equal(d.flow.run(run.id).runModel.state.kind,'running');
});

for(const waiting of [true,false])test('contract 6 retirement: '+(waiting?'waiting':'running')+' work cannot resume after restart',async t=>{
 const {fixture}=await import('./inbox-fixture.js');
 const f=await fixture(t,{workContract:6}),id=f.agents[0].id;
 const r=await f.service.flow.start(id,{requestId:randomUUID(),instruction:'検証'});
 await f.submit(r);
 if(waiting){
  await f.service.flow.wait({humanRequestId:r.humanRequestId,workId:r.workId,actorRunId:r.id,operationId:randomUUID(),reason:'external result',target:'job1',resumeOn:'event',checkAt:new Date(Date.now()+60000).toISOString()});
  await f.complete(r);
 }
 f.offline(true);
 const cmd=cli(f),p=(await cmd('unregister-plan',id)).result;
 assert.equal(p.impact.requests[0].works[0].state,waiting?'waiting':'active');
 const before=f.sent.length;
 const result=await cmd('unregister',id,JSON.stringify({revision:p.revision,operationId:randomUUID(),retirePlanHash:p.retirePlanHash}));
 assert.ok(result.ok,result.error);
 const d=await f.restart();f.offline(false);await d.tick();
 assert.equal(d.flow.root(r.humanRequestId).requestGraph.nodes[0].state.kind,'withdrawn');
 assert.equal(f.sent.length,before);
 if(waiting)assert.equal(d.flow.run(r.id).finalOutput,r.finalOutput);
 else assert.equal(d.flow.run(r.id).runModel.state.reason,'human-closed-tracking');
});

test('withdrawn work with a live run: secretary can remove only the stranded worker',async t=>{
 const {d,first,run,id,project,plan,remove,cmd,f}=await setup(t);
 const q=d.flow.root(first.humanRequestId);
 d.project(project).leaderAgentId=null;
 d.flow.withdrawLocked(q,d.flow.work(q,q.rootWorkId),{actor:'human',reason:'test withdrawal'});
 const p=await plan();
 assert.deepEqual(p.impact.requests,[]);
 assert.deepEqual(p.impact.runs.map(r=>r.id),[run.id]);
 const normal=await cmd('delete',id,JSON.stringify({operationId:randomUUID(),revision:p.revision}));
 assert.match(normal.error,/unregister-plan/);
 const result=await remove(p);
 assert.ok(result.ok,result.error);
 assert.equal(result.result.stopResult.status,'unconfirmed');
 const restored=await f.restart();
 assert.equal(restored.flow.run(run.id).runModel.state.reason,'human-closed-tracking');
 assert.ok(!orderedAgents(restored.snapshot().agents).some(a=>a.id===id));
});

test('registration-only never touches a missing or reused remote runtime and fences old actor writes',async t=>{
 const {d,id,plan,remove,run,first,f}=await setup(t);
 const p=await plan();let external=0;
 d.execute=d.pmux=d.stop=async()=>{external++;throw Error('external access forbidden');};
 const a=d.agent(id);a.tabId='reused-tab';a.ownedProcesses=[{pid:123,start:'old-generation'}];
 const result=await remove(p);assert.ok(result.ok,result.error);assert.equal(external,0);
 assert.equal(result.result.stopResult.status,'unconfirmed');assert.equal(result.result.residualCandidate,true);
 await assert.rejects(d.flow.actor(d.flow.root(first.humanRequestId),d.flow.work(d.flow.root(first.humanRequestId),run.workId),run.id));
 await assert.rejects(d.send(id,{requestId:randomUUID(),instruction:'must reject'}));
 await d.poll(a);assert.equal(external,0);
 const facts=structuredClone(run.runModel.facts),state=structuredClone(run.runModel.state);
 f.offline(false);await f.complete(run);
 assert.deepEqual(run.runModel.state,state);assert.deepEqual(run.runModel.facts,facts);
});

test('plain unregister preserves unrelated work and reads its saved receipt on duplicate',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t,{workContract:6}),d=f.service,id=f.agents[3].id,cmd=cli(f);
 const other=await d.flow.start(f.agents[0].id,{requestId:randomUUID(),instruction:'unrelated'});await f.submit(other);
 const before=structuredClone(other),p=(await cmd('unregister-plan',id)).result,op=randomUUID();assert.equal(p.canUnregister,true);
 const args=JSON.stringify({operationId:op,revision:p.revision});const result=await cmd('unregister',id,args);assert.ok(result.ok,result.error);
 assert.equal(result.result.retired,undefined);assert.deepEqual(other,before);
 assert.deepEqual((await cmd('unregister',id,args)).result,result.result);
 assert.equal((await cmd('unregister',id,JSON.stringify({operationId:randomUUID(),revision:p.revision}))).ok,false);
});

test('stale Agent revision and in-progress Project deletion reject without effects',async t=>{
 const {d,id,project,plan,remove}=await setup(t);const p=await plan();d.agent(id).metadataRevision=p.revision+1;
 assert.equal((await remove(p)).ok,false);assert.ok(!d.agent(id).deletedAt);
 d.project(project).deletion={operationId:randomUUID(),status:'running'};
 const blocked=await plan();assert.equal(blocked.retirePlanHash,null);
 assert.equal((await remove(blocked)).ok,false);assert.ok(!d.agent(id).deletedAt);
});

test('leader retirement closes an already-running descendant without unregistering it',async t=>{
 const {d,run,id,project,plan,remove,f}=await setup(t);f.offline(false);
 const child=await f.delegate(run,f.agents[3]);await d.tick();const cr=d.flow.run(child.currentRunId);await f.submit(cr);f.offline(true);
 const p=await plan();assert.ok(p.impact.runs.some(x=>x.id===cr.id));
 const out=await remove(p);assert.ok(out.ok,out.error);assert.equal(d.project(project).leaderAgentId,null);
 assert.equal(cr.runModel.state.reason,'human-closed-tracking');assert.ok(!d.agent(cr.agentId).deletedAt);
 await assert.rejects(d.flow.actor(d.flow.root(cr.humanRequestId),d.flow.work(d.flow.root(cr.humanRequestId),cr.workId),cr.id));
 assert.ok(d.agent(id).deletedAt);
});
