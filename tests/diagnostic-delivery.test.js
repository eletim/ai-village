import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {purposeFixture} from './purpose-fixture.js';
import {VillageOperations} from '../server/operations.mjs';
import {diagnosticPurposeValid} from '../server/self-check-reservation.mjs';
async function setup(t){const x=await purposeFixture(t),{f,first}=x;const {delivery}=await x.completeJob(first);return {...x,d:f.service,delivery,cli:new VillageOperations({dir:f.options.dir},null,{direct:f.service})};}
test('current formal result registers separate diagnosis with original human, current actor and idempotent receipt',async t=>{
 const {d,human,first,delivery,cli}=await setup(t);const argv=['order','--run',delivery.id,'--diagnostic','許可済みの村診断・読取・報告だけを継続運用する'];const one=await cli.execute(argv);assert(one.ok,one.error);assert.deepEqual((await cli.execute(argv)).result,one.result);
 const q=d.flow.root(one.result.humanRequestId),w=d.flow.work(q,one.result.workId);assert.notEqual(q.id,first.humanRequestId);assert.equal(q.requestedBy.actorRunId,delivery.id);assert.equal(q.requestedBy.authorization.runId,human.id);assert.equal(w.metadata.diagnosticPurpose.originRequestId,first.humanRequestId);assert(diagnosticPurposeValid(d,q,w));
 d.flow.root(first.humanRequestId).integrity={reason:'hold'};assert(!diagnosticPurposeValid(d,q,w));delete d.flow.root(first.humanRequestId).integrity;
 d.flow.root(first.humanRequestId).instruction+=' 許可変更';assert(!diagnosticPurposeValid(d,q,w));
});
test('later human correction, origin cancellation and report-derived permission cannot register',async t=>{
 const {d,f,human,first,delivery,cli}=await setup(t);const request=()=>cli.execute(['order','--run',delivery.id,'--diagnostic','診断']);
 const root=d.flow.root(first.humanRequestId).requestGraph.nodes.find(w=>w.parentId===null),state=root.state;root.state={kind:'withdrawn'};assert.equal((await request()).ok,false);root.state=state;
 await assert.rejects(d.conversations.job({conversationId:human.conversationId,actorRunId:delivery.id,operationId:randomUUID(),instruction:'診断',diagnostic:true,authorization:{runId:delivery.id,quote:delivery.instruction}}),/人間発言/);
 await d.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'診断運用を取り消して'});assert.equal((await request()).ok,false);
});
test('delivery permission cannot be replaced by another old human or forged delivery reference',async t=>{
 const {d,human,delivery,cli}=await setup(t);const source=delivery.conversationSource;delivery.conversationSource={...source,deliveryId:'unrelated'};assert.equal((await cli.execute(['order','--run',delivery.id,'--diagnostic','診断'])).ok,false);delivery.conversationSource=source;
 const c=d.conversations.record(human.conversationId),event=c.deliveries.find(e=>e.runId===delivery.id);event.humanRequestId='missing';assert.equal((await cli.execute(['order','--run',delivery.id,'--diagnostic','診断'])).ok,false);
});
test('completed implementation purpose and later ordinary human input do not revoke a registered diagnosis',async t=>{
 const {d,f,first,delivery,cli}=await setup(t);const one=await cli.execute(['order','--run',delivery.id,'--diagnostic','診断運用']);assert(one.ok,one.error);const q=d.flow.root(one.result.humanRequestId),w=d.flow.work(q,one.result.workId);
 assert.equal(d.flow.root(first.humanRequestId).requestGraph.nodes.find(w=>w.parentId===null).state.kind,'completed');
 for(const instruction of ['ありがとう','別の話'])await d.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction});
 assert(diagnosticPurposeValid(d,q,w));assert.equal((await cli.execute(['order','--run',delivery.id,'--diagnostic','別診断の新規登録'])).ok,false);
});
