import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {selfCheckPresentation} from '../server/self-check-presentation.mjs';
import {fixture} from './inbox-fixture.js';
import {purposeFixture} from './purpose-fixture.js';
const view=(s,regs=new Map(),checks=[],runs=new Map())=>selfCheckPresentation(s,regs,checks,runs);
test('ordinary abnormal and unknown checks are details, not human decisions; stopped history is not a route',()=>{
 const s={data:{agents:[{id:'old',agentModel:{intent:'stop'}}],conversations:[],requests:[{id:'q',requestGraph:{nodes:[{id:'w',state:{kind:'active'},assignee:'old'}]}}]}};
 assert.deepEqual(view(s,new Map([['q','w']]),[{id:'contract',state:'abnormal'},{id:'deletion-evidence',state:'unconfirmed'}]),{notices:[],investigations:[]});
 assert.equal(view(s,new Map(),[{id:'persistence',state:'abnormal'}]).notices[0].kind,'service');
 assert.equal(view(s,new Map(),[{id:'monitor',state:'unconfirmed',refreshPending:true}]).notices.length,0);
});
test('only committed human question becomes an actionable link; unrelated human input is not a resolution',async t=>{
 const {f,human,first,completeJob,args}=await purposeFixture(t),one=await completeJob(first),s=f.service;
 await s.conversations.decide({...args(one),decision:'question',question:'公開日を決めてください'});
 assert.equal(view(s).notices.length,0);await f.complete(one.delivery);
 const n=view(s).notices[0];assert.equal(n.kind,'question');assert.equal(n.text,'公開日を決めてください');assert.equal(n.conversationId,human.conversationId);assert.equal(n.agentId,human.agentId);
 await s.send(human.agentId,{mode:'conversation',requestId:randomUUID(),instruction:'別の話です'});assert.equal(view(s).notices[0].kind,'question');
});
test('saved long queued conversation and unavailable secretary are reported once; normal queued work is not a failure',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[0],p=await s.putProject({requestId:randomUUID(),name:'会話'});a.projectId=p.id;
 const first=await s.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction:'依頼'}),c=s.data.conversations.find(c=>c.id===first.conversationId);
 const r=s.conversations.enqueue(c,{requestId:randomUUID(),instruction:'次の依頼',source:{kind:'human'}});
 assert(c);a.agentModel.observation={connected:false,process:'unknown',activity:'unknown'};
 const checks=[{id:'queue',subject:r.id,state:'abnormal'}],runs=new Map([[r.id,r]]);
 assert.equal(view(s,new Map(),[],runs).notices.length,0);
 assert.equal(view(s,new Map(),checks,runs).notices[0].kind,'delivery');
 a.deletedAt='now';assert.equal(view(s,new Map(),checks,runs).notices.length,0);
});
test('invalid current diagnostic binding is uncertainty, not reservation-ended; retired registration cannot warn',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];
 s.data.requests.push({id:'diagnostic',requestGraph:{nodes:[{id:'work',assignee:a.id,state:{kind:'active'},metadata:{},selfResume:{current:{status:'scheduled'},diagnostics:{episodes:{}}}}]}});
 const regs=new Map([['diagnostic','work']]);let p=view(s,regs);assert.equal(p.investigations[0].state,'unconfirmed');assert.equal(p.notices[0].kind,'reporting');
 s.data.requests.at(-1).requestGraph.nodes[0].state={kind:'completed'};assert.equal(view(s,regs).notices.length,0);
});
