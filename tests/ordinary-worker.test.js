import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {inputHash} from './model-fixtures.mjs';
import {validateGraph} from '../server/unified-requests.mjs';
const supplement=(s,r,text)=>s.flow.supplement({humanRequestId:r.humanRequestId,workId:r.workId,operationId:randomUUID(),instruction:text});
async function setup(t,{lost=false}={}){
 const f=await fixture(t),s=f.service,a=f.agents[3];a.inputEnvelope={mode:'startup-v2',contract:4,hash:inputHash(s.startupInstructions({inputEnvelope:{contract:4}}))};await s.save();
 const parent=await s.send(f.agents[2].id,{requestId:randomUUID(),instruction:'coordinate'});await f.submit(parent);
 f.lose(lost);const child=await f.delegate(parent,a);await s.tick();const r=s.flow.run(child.currentRunId);assert.equal(r.responseMode,'ordinary-worker');
 return {f,s,parent,child:s.flow.work(s.flow.root(r.humanRequestId),r.workId),r};
}
test('ordinary response is delivered once, not accepted; no IDs/procedures in prompt; restart idempotent',async t=>{
 const {f,s,parent,child,r}=await setup(t);const text=f.sent.find(x=>x.agentId===r.agentId).text;
 assert(!text.includes(r.id)&&!text.includes('ai-village-request')&&!text.includes('requests inputs'));assert(text.includes(child.metadata.instruction));
 await f.submit(r);await f.complete(r);
 assert.equal(child.state.kind,'submitted');assert.equal(child.handling.length,0);assert.equal(child.declarations.length,0);assert(child.inbox.every(i=>i.handledBy===r.id));
 const q=s.flow.root(r.humanRequestId),p=s.flow.work(q,parent.workId);assert.equal(p.inbox.filter(i=>i.result?.resultId===r.id).length,1);validateGraph(s.data,q);
 await f.restart();await f.service.tick();const qq=f.service.flow.root(q.id);assert(!qq.integrity);assert.equal(qq.requestGraph.nodes.find(n=>n.id===p.id).inbox.filter(i=>i.result?.resultId===r.id).length,1);assert.equal(f.sent.filter(x=>x.agentId===r.agentId).length,1);
});
test('late supplement remains pending and gets a new correlated turn, never claimed by prior response',async t=>{
 const {f,s,child,r}=await setup(t);await f.submit(r);const i=await supplement(s,r,'later constraint');await f.complete(r);
 assert(!child.inbox.find(x=>x.id===i.id).handledBy);const next=s.flow.run(child.currentRunId);assert.notEqual(next.id,r.id);assert(f.sent.at(-1).text.includes('later constraint'));assert(!f.sent.at(-1).text.includes('requests get'));
 await f.submit(next);assert.notEqual(next.turnId,r.turnId);await f.complete(next);assert.equal(child.inbox.find(x=>x.id===i.id).handledBy,next.id);validateGraph(s.data,s.flow.root(r.humanRequestId));
});
test('correlated failed/interrupted reply is delivered but is not success',async t=>{
 for(const outcome of ['failed','interrupted']){const {f,s,parent,child,r}=await setup(t);await f.submit(r);await f.complete(r,outcome);assert.equal(child.state.kind,'active');assert.equal(s.flow.results(r.humanRequestId,parent.workId)[0].outcome,outcome);await f.restart();await f.service.tick();assert.equal(f.sent.filter(x=>x.agentId===r.agentId).length,1);}
});
test('question-like normal response remains unaccepted; original parent can continue same work',async t=>{
 const {f,s,child,r}=await setup(t);await f.submit(r);await f.complete(r);assert.equal(child.state.kind,'submitted');
 await supplement(s,r,'answer and missing file');await s.tick();const next=s.flow.run(child.currentRunId);await f.submit(next);await f.complete(next);assert.equal(child.id,r.workId);assert.equal(child.state.kind,'submitted');assert.equal(child.submissions.length,2);
});
test('old contract workshop and promoted leader do not use ordinary reply mode',async t=>{
 const {f,s,r}=await setup(t);const a=s.agent(r.agentId);a.inputEnvelope.contract=2;assert.equal(s.flow.ordinaryWorker(r,a),false);a.inputEnvelope.contract=4;s.data.projects.push({id:'project',leaderAgentId:a.id});assert.equal(s.flow.ordinaryWorker(r,a),false);
});
test('response save failure rolls back acknowledgment and delivery, then replayed observation settles once',async t=>{
 const {f,s,r}=await setup(t);await f.submit(r);const write=s.store.write;let failed=false;
 s.store.write=async(...args)=>{if(s.flow.work(s.flow.root(r.humanRequestId),r.workId).inbox.some(i=>i.handledBy)&&!failed){failed=true;throw Error('save fault');}return write.apply(s.store,args);};
 try{await f.complete(r);}catch(e){assert.match(e.message,/save fault/);}s.store.write=write;assert(failed);await f.restart();await f.service.tick();const q=f.service.flow.root(r.humanRequestId);assert(!q.integrity);const n=q.requestGraph.nodes.find(x=>x.id===r.workId);assert.equal(n.submissions.length,1);assert.equal(f.sent.filter(x=>x.agentId===r.agentId).length,1);
});

test('lost transport response across restart never resends; only native acceptance and terminal settle inputs',async t=>{
 const {f,r}=await setup(t,{lost:true});f.lose(false);await f.restart();await f.service.tick();
 let q=f.service.flow.root(r.humanRequestId),n=q.requestGraph.nodes.find(n=>n.id===r.workId);assert(n.inbox.every(i=>!i.handledBy));assert.equal(f.sent.filter(x=>x.agentId===r.agentId).length,1);
 const current=f.service.flow.run(r.id);await f.submit(current);assert(n.inbox.every(i=>!i.handledBy));await f.complete(current);q=f.service.flow.root(r.humanRequestId);n=q.requestGraph.nodes.find(n=>n.id===r.workId);assert.equal(n.state.kind,'submitted');assert(n.inbox.every(i=>i.handledBy===r.id));assert.equal(f.sent.filter(x=>x.agentId===r.agentId).length,1);
});
test('full custom policy and full supplements are passed without the legacy handover truncation',async t=>{
 const {f,s,r}=await setup(t);const guide={available:true,content:'CUSTOM POLICY: preserve outside files'};
 const text='material '.repeat(900);const i=await supplement(s,r,text),q=s.flow.root(r.humanRequestId),n=s.flow.work(q,r.workId);n.inbox.find(x=>x.id===i.id).attempts.push(r.id);
 const prompt=s.flow.workerPrompt(r,guide);assert(prompt.includes(guide.content));assert(prompt.includes(text));assert(!prompt.includes(r.workId));
});
