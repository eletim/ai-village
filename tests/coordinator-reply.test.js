import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {inputHash} from './model-fixtures.mjs';
import {validateGraph} from '../server/unified-requests.mjs';
async function setup(t){
 const f=await fixture(t),s=f.service;
 for(const a of f.agents.slice(2))a.inputEnvelope={mode:'startup-v2',contract:5,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:5}}))};
 await s.save();const parent=await s.send(f.agents[2].id,{requestId:randomUUID(),instruction:'coordinate'});await f.submit(parent);
 const child=await f.delegate(parent,f.agents[3]);await s.tick();const worker=s.flow.run(child.currentRunId);await f.submit(worker);
 return {f,s,parent,child,worker,q:s.flow.root(parent.humanRequestId)};
}
test('coordinator ordinary replies acknowledge exact batch without claims; finish closes scope without acceptance',async t=>{
 const {f,s,parent,child,worker,q}=await setup(t);assert.equal(parent.responseMode,'ordinary-coordinator');
 await f.complete(parent);assert.equal(q.requestGraph.nodes[0].inputClaims.length,0);
 await f.complete(worker);const r=s.flow.run(q.requestGraph.nodes[0].currentRunId);assert.notEqual(r.id,parent.id);await f.submit(r);
 await s.secretaryCommands.finish(r.id);assert.equal(q.requestGraph.nodes[0].state.kind,'active');await f.complete(r);
 assert.equal(q.requestGraph.nodes[0].state.kind,'completed');assert.equal(q.requestGraph.nodes[0].claims.length,0);assert.equal(q.requestGraph.nodes[0].handling.length,0);
 assert.equal(q.requestGraph.nodes.find(n=>n.id===child.id).state.reason,'scope-submitted:'+r.id);validateGraph(s.data,q);
 await f.restart();await f.service.tick();assert(!f.service.flow.root(q.id).integrity);
});
test('late supplement invalidates already declared boundary and stays pending',async t=>{
 const {f,s,parent,worker,q}=await setup(t);await f.complete(parent);await f.complete(worker);const r=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(r);await s.secretaryCommands.finish(r.id);
 const i=await s.flow.supplement({humanRequestId:q.id,workId:r.workId,operationId:randomUUID(),instruction:'late change'});await f.complete(r);
 const w=q.requestGraph.nodes[0];assert.equal(w.state.kind,'active');assert(w.declarations[0].invalidated);assert(!w.inbox.find(x=>x.id===i.id).handledBy);validateGraph(s.data,q);
});
test('finish rejects partial child while ordinary reply may wait without respond',async t=>{
 const {f,s,parent}=await setup(t);await assert.rejects(s.secretaryCommands.finish(parent.id),/scope-dependencies-unresolved/);await f.complete(parent);
 const w=s.flow.work(s.flow.root(parent.humanRequestId),parent.workId);assert.equal(w.state.kind,'active');assert.equal(w.inputClaims.length,0);assert(w.inbox.every(i=>i.handledBy));
});
test('secretary receives progress and final once; normal reply needs no purpose decision and does not infer achievement',async t=>{
 const f=await fixture(t),s=f.service;
 const p=await s.putProject({requestId:randomUUID(),name:'new contract'});
 for(const a of f.agents){a.projectId=p.id;a.inputEnvelope={mode:'startup-v2',contract:5,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:5}}))};}
 await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id},p.id);
 const human=await s.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'please create test files'});await f.submit(human);
 const receipt=await s.secretaryCommands.order(human.id,'create test files');await f.complete(human);await s.tick();
 const q=s.flow.root(receipt.humanRequestId),leader=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(leader);
 const child=await f.delegate(leader,f.agents[3]);await f.complete(leader);const c=s.conversations.record(human.conversationId);
 const progress=s.flow.run(c.deliveries.find(e=>e.kind==='progress').runId);await f.submit(progress);await f.complete(progress);
 const worker=s.flow.run(child.currentRunId);await f.submit(worker);await f.complete(worker);
 const reviewer=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(reviewer);await s.secretaryCommands.finish(reviewer.id);await f.complete(reviewer);
 const event=c.deliveries.find(e=>e.kind==='result'),reply=s.flow.run(event.runId);assert.equal(event.secretaryContract,5);assert(!reply.requiresPurposeDecision);await f.submit(reply);
 await assert.rejects(s.secretaryCommands.accept(reply.id,'okay'),/acceptは不要/);await f.complete(reply);
 assert.equal(c.purposeDecisions?.length||0,0);const {conversationJob}=await import('../server/conversation-status.mjs');assert.equal(conversationJob(s.data,q).code,'replied');
 await f.restart();await f.service.tick();assert.equal(f.service.conversations.record(c.id).deliveries.filter(e=>e.kind==='result').length,1);assert(!f.service.flow.root(q.id).integrity);
});
test('multiple children: no scope close after only one response; all independent replies remain distinct',async t=>{
 const {f,s,parent,worker,q}=await setup(t);const other=f.agents[1];other.location='workshop';other.inputEnvelope={mode:'startup-v2',contract:5,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:5}}))};
 const c2=await f.delegate(parent,other);await s.tick();const w2=s.flow.run(c2.currentRunId);await f.submit(w2);await f.complete(parent);await f.complete(worker);
 const r=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(r);await assert.rejects(s.secretaryCommands.finish(r.id),/scope-dependencies-unresolved/);await f.complete(r);await f.complete(w2);
 const last=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(last);await s.secretaryCommands.finish(last.id);await f.complete(last);assert.equal(q.requestGraph.nodes[0].state.kind,'completed');assert.equal(q.requestGraph.nodes[0].claims.length,0);validateGraph(s.data,q);
});
test('known interrupted worker can be reported without fabricating success or acceptance',async t=>{
 const {f,s,parent,worker,q}=await setup(t);await f.complete(parent);await f.complete(worker,'interrupted');const r=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(r);await s.secretaryCommands.finish(r.id);await f.complete(r);
 assert.equal(q.requestGraph.nodes[1].submissions[0].outcome,'interrupted');assert.equal(q.requestGraph.nodes[0].claims.length,0);assert.equal(q.requestGraph.nodes[0].state.kind,'completed');validateGraph(s.data,q);
});
test('response save rollback and restart do not duplicate reply or native send',async t=>{
 const {f,s,parent,worker,q}=await setup(t);await f.complete(parent);await f.complete(worker);const r=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(r);await s.secretaryCommands.finish(r.id);
 const write=s.store.write;let failed=false;s.store.write=async(...a)=>{if(!failed&&q.requestGraph.nodes[0].submissions.some(x=>x.id===r.id)){failed=true;throw Error('save fault');}return write.apply(s.store,a);};
 try{await f.complete(r);}catch(e){assert.match(e.message,/save fault/);}s.store.write=write;assert(failed);await f.restart();await f.service.tick();const saved=f.service.flow.root(q.id);assert(!saved.integrity);assert.equal(saved.requestGraph.nodes[0].submissions.filter(x=>x.id===r.id).length,1);assert.equal(f.sent.filter(x=>x.text.includes(r.id)).length,1);
});
test('scheduled continuation blocks finish and survives ordinary response/restart',async t=>{
 const {f,s,parent,q}=await setup(t);await s.flow.selfResume({humanRequestId:q.id,workId:parent.workId,actorRunId:parent.id,operationId:randomUUID(),expectedVersion:0,at:new Date(Date.now()+60000).toISOString(),text:'review later'});
 await assert.rejects(s.secretaryCommands.finish(parent.id),/scope-still-waiting/);await f.complete(parent);await f.restart();assert.equal(f.service.flow.root(q.id).requestGraph.nodes[0].selfResume.current.status,'scheduled');
});
test('unknown initial transport across restart does not acknowledge inputs or resend',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];a.inputEnvelope={mode:'startup-v2',contract:5,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:5}}))};await s.save();f.lose(true);
 const r=await s.send(a.id,{requestId:randomUUID(),instruction:'no replay'});f.lose(false);await f.restart();await f.service.tick();const q=f.service.flow.root(r.humanRequestId);assert.equal(f.sent.length,1);assert(q.requestGraph.nodes[0].inbox.every(i=>!i.handledBy));assert.equal(q.requestGraph.nodes[0].state.kind,'active');
});
test('worker question is continued on the same work; revised result invalidates a prior scope declaration',async t=>{
 const {f,s,parent,worker,child,q}=await setup(t);await f.complete(parent);await f.complete(worker);
 const reviewer=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(reviewer);await s.secretaryCommands.finish(reviewer.id);
 await s.secretaryCommands.followup(reviewer.id,child.id,'missing data supplied');await s.tick();await f.complete(reviewer);
 assert.equal(q.requestGraph.nodes[0].state.kind,'active');assert(q.requestGraph.nodes[0].declarations[0].invalidated);
 const revision=s.flow.run(q.requestGraph.nodes[1].currentRunId);await f.submit(revision);await f.complete(revision);const final=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(final);await s.secretaryCommands.finish(final.id);await f.complete(final);assert.equal(q.requestGraph.nodes.length,2);assert.equal(q.requestGraph.nodes[0].state.kind,'completed');validateGraph(s.data,q);
});
