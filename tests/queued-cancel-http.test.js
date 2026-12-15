import {receipt} from './model-fixtures.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {completionHTTPFixture} from './helpers/completion-http-fixture.mjs';
test('Human UI HTTP cancels only the addressed unsent input, durable across restart',async t=>{
 const f=await completionHTTPFixture(15901);t.after(()=>f.close());const a=f.agents[0];
 const prepared=await f.post('/human/agents/'+a.id+'/prepare-runtime',{operationId:randomUUID(),revision:1});assert.equal(prepared.status,200,JSON.stringify(prepared.body));
 const sent=await f.post('/agents/'+a.id+'/runs',{requestId:randomUUID(),instruction:'preserved unsent root'});assert.equal(sent.status,200,JSON.stringify(sent.body));const r=sent.body;
 assert.equal(r.runModel.state.kind,'queued');assert.equal((await f.lines(f.capture)).length,0);
 const x={humanRequestId:r.humanRequestId,agentId:a.id,runId:r.id};assert.equal((await f.post('/human/requests/cancel-queued',{...x,agentId:'foreign'})).status,404);
 const cancelled=await f.post('/human/requests/cancel-queued',x);assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));assert.equal(receipt(cancelled.body).acceptance,'cancelled');
 await f.restart();const again=await f.post('/human/requests/cancel-queued',x);assert.equal(again.status,200);assert.equal(again.body.runModel.state.kind,'cancelled');assert.equal((await f.lines(f.capture)).length,0);
});
