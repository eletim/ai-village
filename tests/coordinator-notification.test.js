import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {inputHash} from './model-fixtures.mjs';
for(const late of [false,true])test('contract 5 notification sink: waiting zero, final once, restart no replay; late='+late,async t=>{
 const f=await fixture(t),s=f.service;
 const p=await s.putProject({requestId:randomUUID(),name:'new contract'});
 for(const a of f.agents){a.projectId=p.id;a.inputEnvelope={mode:'startup-v2',contract:5,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:5}}))};}
 await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id},p.id);
 const human=await s.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'please create test files'});await f.submit(human);
 const receipt=await s.secretaryCommands.order(human.id,'create test files');await f.complete(human);await s.tick();
 const q=s.flow.root(receipt.humanRequestId),leader=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(leader);
 const child=await f.delegate(leader,f.agents[3]);await f.complete(leader);const c=s.conversations.record(human.conversationId);
 assert.equal(c.deliveries.filter(e=>e.kind==='progress').length,0);
 assert.equal(f.notifications.filter(n=>n.kind==='conversation').length,0);
 const worker=s.flow.run(child.currentRunId);await f.submit(worker);await f.complete(worker);
 const reviewer=s.flow.run(q.requestGraph.nodes[0].currentRunId);await f.submit(reviewer);await s.secretaryCommands.finish(reviewer.id);await f.complete(reviewer);
 const event=c.deliveries.find(e=>e.kind==='result'),reply=s.flow.run(event.runId);assert.equal(event.secretaryContract,5);assert(!reply.requiresPurposeDecision);await f.submit(reply);
 await assert.rejects(s.secretaryCommands.accept(reply.id,'okay'),/acceptは不要/);
 if(late)await s.send(human.agentId,{mode:'conversation',requestId:randomUUID(),instruction:'追加の確認'});
 await f.complete(reply);
 assert.equal(f.notifications.filter(n=>n.id==='conversation-answer:'+reply.id).length,late?0:1);if(late){assert.equal(reply.notification,undefined);assert(s.data.runs.some(r=>r.conversationSequence>reply.conversationSequence&&r.conversationSource?.kind==='human'));}else assert.equal(reply.notification.status,'sent');
 assert.equal(c.purposeDecisions?.length||0,0);const {conversationJob}=await import('../server/conversation-status.mjs');if(!late)assert.equal(conversationJob(s.data,q).code,'replied');
 await f.restart();await f.service.tick();assert.equal(f.service.conversations.record(c.id).deliveries.filter(e=>e.kind==='result').length,1);assert(!f.service.flow.root(q.id).integrity);assert.equal(f.notifications.filter(n=>n.id==='conversation-answer:'+reply.id).length,late?0:1);
});
