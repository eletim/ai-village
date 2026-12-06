import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {inputHash} from './model-fixtures.mjs';
import {VillageOperations} from '../server/operations.mjs';

const notes='Preserve completed external effects; no replay. 管理者メモ';
function contract(s,a,n=5){a.inputEnvelope={mode:'startup-v2',contract:n,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:n}}))};}
async function secretary(s,a){a.projectId=(await s.putProject({requestId:randomUUID(),name:'handover test'})).id;}
function migration(a,contexts=[]){a.runtimeMigrations=[{operationId:randomUUID(),handover:notes,requestContexts:contexts}];}
async function resume(s,r){
 const q=s.flow.root(r.humanRequestId);
 const next=await s.flow.continue({humanRequestId:q.id,workId:r.workId,revision:q.revision,operationId:randomUUID(),instruction:'Inspect remaining work only'});
 await s.tick();return next;
}
for(const n of [3,5])test('secretary '+n+': first conversation transport contains full handover and executable read, subsequent input does not repeat',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[0];await secretary(s,a);contract(s,a,n);migration(a);
 const r=await s.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction:'Review the handover'});
 const text=f.sent.at(-1).text;
 assert(text.includes(notes));assert(text.includes('追加の操作許可ではありません'));
 assert(text.includes('conversations read'));assert.equal(r.runtimeMigrationId,a.runtimeMigrations[0].operationId);
 assert.deepEqual(r.runtimeHandover.requiredReads,[['conversations','get',r.conversationId,r.id]]);
 await f.submit(r);
 const read=await new VillageOperations({dir:f.options.dir},null,{direct:s}).execute(r.runtimeHandover.requiredReads[0]);
 assert.equal(read.ok,true,read.error);
 await f.complete(r);
 const next=await s.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction:'Next question'});
 assert(!f.sent.at(-1).text.includes(notes));assert.equal(next.runtimeHandover,undefined);
});

test('contract5 coordinator continuation transports saved handover and all required reads, preserving work contract',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];contract(s,a);
 const r=await s.send(a.id,{requestId:randomUUID(),instruction:'Review only'});await f.submit(r);await f.complete(r);
 migration(a,[{humanRequestId:r.humanRequestId,workId:r.workId}]);
 const next=await resume(s,r),text=f.sent.at(-1).text;
 assert.equal(next.responseMode,'ordinary-coordinator');assert(text.includes(notes));
 assert.equal(s.flow.work(s.flow.root(r.humanRequestId),r.workId).replyContract,5);
 assert.deepEqual(next.runtimeHandover.requiredReads,[['requests','get',r.humanRequestId],['requests','inputs',r.humanRequestId,r.workId],['requests','results',r.humanRequestId,r.workId]]);
 for(const read of next.runtimeHandover.requiredReads)assert(text.includes(JSON.stringify(read)));
 assert.equal(text.split(notes).length,2);await f.submit(next);await f.complete(next);
 const last=await resume(s,next);assert(!f.sent.at(-1).text.includes(notes));assert.equal(last.runtimeHandover,undefined);
});

test('old work keeps its legacy procedure and one handover in the new session',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];
 const r=await s.send(a.id,{requestId:randomUUID(),instruction:'Old work'});
 await f.submit(r);await s.flow.respond({humanRequestId:r.humanRequestId,workId:r.workId,runId:r.id,operationId:randomUUID(),inputs:s.flow.inputs(r.humanRequestId,r.workId).map(i=>i.id),results:[]});await f.complete(r);
 contract(s,a);migration(a,[{humanRequestId:r.humanRequestId,workId:r.workId}]);
 const next=await resume(s,r),text=f.sent.at(-1).text;
 assert.equal(next.responseMode,undefined);assert.equal(s.flow.work(s.flow.root(r.humanRequestId),r.workId).replyContract,undefined);
 assert(text.includes('sessionHandover'));assert.equal(text.split(notes).length,2);
});

test('unknown secretary transport is not replayed across restart',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[0];await secretary(s,a);contract(s,a);migration(a);f.lose(true);
 const r=await s.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction:'Review handover once'});
 assert(f.sent[0].text.includes(notes));f.lose(false);await f.restart();await f.service.tick();
 assert.equal(f.sent.length,1);assert.equal(f.service.flow.run(r.id).runtimeMigrationId,a.runtimeMigrations[0].operationId);
});

test('diagnosis lists historical unconfirmed before stopping and exchange uses the same refusal without changing history',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];a.cwd='/fixture';
 s.data.workshops.push({id:a.workshopId,...a.connection,baseUrl:'http://localhost:9999',workplaces:[a.cwd]});
 const r=await s.send(a.id,{requestId:randomUUID(),instruction:'Fixture history'});
 // Explicit unknown history in an isolated fixture; never resolve or replay it.
 s.flow.run(r.id).runModel.state={kind:'ended',outcome:'unconfirmed',reason:'fixture-unknown'};
 const before=structuredClone(s.data.requests),history=structuredClone(s.flow.run(r.id).runModel);
 let d=s.instructionStatus(a.id);
 assert.deepEqual(d.tracking,[]);assert.deepEqual(d.queued,[]);
 const reason=d.runtimeAdoption.blockers.find(b=>b.code==='unresolved-runs');
 assert.equal(reason.runs[0].runId,r.id);assert(d.runtimeAdoption.blockers.some(b=>b.code==='stop-unconfirmed'));
 assert.deepEqual(s.data.requests,before);assert.deepEqual(s.flow.run(r.id).runModel,history);
 Object.assign(a,{terminatedAt:'2026-12-06T00:00:00Z',ownedProcesses:[{pid:2147483647,start:'1'}],processVerification:{remainingOwned:0,trackedProcesses:1}});
 a.agentModel={...a.agentModel,intent:'stop',observation:{connected:true,process:'absent',activity:'unknown',canSteer:false}};
 d=s.instructionStatus(a.id);assert(!d.runtimeAdoption.blockers.some(b=>b.code==='stop-unconfirmed'));
 await assert.rejects(s.adoptRuntime(a.id,{operationId:randomUUID(),revision:a.metadataRevision||0,handover:notes}),e=>e.message===reason.message);
 assert.deepEqual(s.data.requests,before);assert.deepEqual(s.flow.run(r.id).runModel,history);
});
