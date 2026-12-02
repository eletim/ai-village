import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
test('material batch uses one current actor projection; read, foreign and later material remain bounded',async t=>{
 const f=await fixture(t),d=f.service,p=await d.putProject({requestId:randomUUID(),name:'material fixture'});f.agents[0].projectId=p.id;
 const r=await d.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'この会話内だけで相談'});await f.submit(r);
 let calls=0;const get=d.conversations.get.bind(d.conversations);d.conversations.get=(...args)=>{calls++;return get(...args);};
 const material=await d.conversations.material(r.conversationId,r.id,[{kind:'turn',id:r.id}]);assert.equal(calls,1);assert.equal(material.materials[0].content.instruction,r.instruction);
 calls=0;await d.conversations.read(r.conversationId,r.id);assert.equal(calls,1);
 await assert.rejects(d.conversations.material(r.conversationId,'foreign',{kind:'turn',id:r.id}),{status:403});
 await assert.rejects(d.conversations.material(r.conversationId,r.id,[{kind:'turn',id:r.id},{kind:'turn',id:'later'}]),{status:404});
});
