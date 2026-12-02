import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {purposeFixture} from './purpose-fixture.js';
import {VillageOperations} from '../server/operations.mjs';
import {executionBoundary} from '../server/runtime-events.mjs';
import {continuationBoundary} from '../server/purpose-continuation.mjs';
import {SelfCheck,reconcileEpisodes} from '../server/self-check.mjs';

for(const outcome of ['failed','interrupted','completed'])test('OFF project: stale busy with exact '+outcome+' native turn continues through ordinary followup once',async t=>{
 const {f,human,first}=await purposeFixture(t),d=f.service;
 const p=d.project(d.agent(human.agentId).projectId);await d.putProject({revision:p.revision,externalNotifications:false},p.id);assert.equal(d.project(p.id).externalNotifications,false);
 await d.tick();const leader=d.flow.run(first.runId);await f.submit(leader);if(outcome==='completed')await d.flow.finish({humanRequestId:leader.humanRequestId,workId:leader.workId,runId:leader.id,operationId:randomUUID(),inputs:d.flow.inputs(leader.humanRequestId,leader.workId).map(i=>i.id),results:[]});await f.complete(leader,outcome);
 const a=d.agent(leader.agentId),pmux=d.pmux.bind(d);d.pmux=async(a,...args)=>{const s=await pmux(a,...args);if(a.id===leader.agentId&&args[0]==='tab'&&args[1]==='status')return {...s,cliState:'busy'};return s;};
 const c=d.conversations.record(human.conversationId);let r=d.flow.run(c.deliveries.at(-1).runId);await f.submit(r);
 if(outcome==='completed'){const v=new VillageOperations({dir:f.options.dir},null,{direct:d});assert.equal((await v.execute(['accept','--run',r.id,'成果を確認した'])).ok,true);await f.complete(r);r=await d.send(human.agentId,{mode:'conversation',requestId:randomUUID(),instruction:'元の仕事に追加修正をしてください'});await f.submit(r);}
 const snapshot=await d.observe(a),status=a.runtime;
 const savedKey=d.observationKey(a,[]);a.executionObservation.at++;assert.equal(d.observationKey(a,[]),savedKey);a.executionObservation.at--;
 assert.equal(status.cliState,'busy');assert.equal(a.agentModel.observation.activity,'idle');assert.equal(a.executionObservation.staleBusy,true);
 assert.equal(continuationBoundary(leader,snapshot,status,a),true);
 for(const change of [s=>({...s,available:false}),s=>({...s,more:true}),s=>({...s,incompleteTail:true}),s=>({...s,sessionId:'foreign'}),s=>({...s,inputs:[...s.inputs,{id:'new',offset:s.cursor+1,turnId:'new'}]}),s=>({...s,turns:[...s.turns,{id:'new',state:'running',offset:s.cursor+1}]})])assert.equal(continuationBoundary(leader,change(snapshot),status,a),false);
 assert.equal(continuationBoundary(leader,snapshot,{...status,permissionRequest:{}},a),false);
 assert.equal(continuationBoundary(leader,snapshot,{...status,alive:false},a),false);
 assert.equal(continuationBoundary(leader,snapshot,{...status,cliState:'unknown'},a),false);
 const v=new VillageOperations({dir:f.options.dir},null,{direct:d}),before=d.data.runs.length;
 const out=await v.execute(['followup','--run',r.id,first.humanRequestId,'元の許可内の未完了分だけ継続']);assert.equal(out.ok,true,out.error);assert.equal(out.result.action,'continue-purpose');
 assert.deepEqual((await v.execute(['followup','--run',r.id,first.humanRequestId,'元の許可内の未完了分だけ継続'])).result,out.result);assert.equal(d.data.runs.length,before+1);
 assert.equal(leader.runModel.state.outcome,outcome==='completed'?'normal':outcome);assert.equal(d.flow.root(first.humanRequestId).requestedBy.authorization.runId,human.id);
});

test('same native monitor proof is visible to diagnostics and opens one episode without probing',async t=>{
 const {f,human,first}=await purposeFixture(t),d=f.service;await d.tick();const r=d.flow.run(first.runId);await f.submit(r);await f.complete(r,'failed');const a=d.agent(r.agentId);
 const snapshot=await d.observe(a),status={...a.runtime,cliState:'busy'};a.runtime=status;a.executionObservation={...executionBoundary(snapshot,status),at:Date.parse(a.lastCheckedAt),sessionId:status.agentSessionId};
 const check=new SelfCheck(d);t.after(()=>check.close());d.monitor={hosts:new Map([['local',{ready:true,lastReceived:Date.now()}]])};check.evidence.local=async()=>{};d.startupInstructions=()=>'';
 await check.collect();const row=check.checks.find(c=>c.id==='execution-boundary'&&c.subject===a.id);assert.equal(row.state,'abnormal');assert.equal(row.facts.reason,'stale-busy-after-native-terminal');
 const one=reconcileEpisodes({},[row],Date.now()),two=reconcileEpisodes(one,[row],Date.now()+30000);assert.equal(two[a.id].number,1);
 a.initialInput={};await check.collect();assert.equal(check.checks.find(c=>c.id==='execution-boundary'&&c.subject===a.id).state,'not-applicable');delete a.initialInput;
 d.monitor.hosts.get('local').generation='new';await check.collect();assert.equal(check.checks.find(c=>c.id==='execution-boundary'&&c.subject===a.id).state,'unconfirmed');
 a.agentModel.observation.connected=false;await check.collect();assert.equal(check.checks.find(c=>c.id==='execution-boundary'&&c.subject===a.id).state,'unconfirmed');
});
