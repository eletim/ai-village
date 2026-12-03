import test from 'node:test';
import assert from 'node:assert/strict';
import {selfCheckPresentation} from '../server/self-check-presentation.mjs';
import {fixture} from './inbox-fixture.js';
test('retained stopped diagnostic history is not a current route; no footer notices are collected',()=>{
 const s={data:{agents:[{id:'old',agentModel:{intent:'stop'}}],conversations:[],requests:[{id:'q',requestGraph:{nodes:[{id:'w',state:{kind:'active'},assignee:'old'}]}}]}};
 assert.deepEqual(selfCheckPresentation(s,new Map([['q','w']]),[{id:'persistence',state:'abnormal'}]),{notices:[],investigations:[]});
});
test('diagnostic binding uncertainty remains available without the removed human notice aggregate',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[2];
 s.data.requests.push({id:'diagnostic',requestGraph:{nodes:[{id:'work',assignee:a.id,state:{kind:'active'},metadata:{},selfResume:{current:{status:'scheduled'},diagnostics:{episodes:{}}}}]}});
 const regs=new Map([['diagnostic','work']]);assert.equal(selfCheckPresentation(s,regs,[]).investigations[0].state,'unconfirmed');
 s.data.requests.at(-1).requestGraph.nodes[0].state={kind:'completed'};assert.deepEqual(selfCheckPresentation(s,regs,[]),{notices:[],investigations:[]});
});
