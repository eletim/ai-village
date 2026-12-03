import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './inbox-fixture.js';
import {DirectAgents} from '../server/direct.mjs';
test('unchanged observations do not save or replace presentation; real change invalidates it',async t=>{
 const f=await fixture(t),s=f.service;let writes=0;const save=s.save.bind(s);s.save=async()=>{writes++;return save();};
 s.presentation();const cache=s.presentationCache;
 await s.tick();await s.tick();assert.equal(writes,0);assert.equal(s.presentationCache,cache);
 f.agents[0].name='renamed';await s.save();assert.equal(s.presentationCache,null);assert.equal(s.presentation().agents[0].name,'renamed');
});
test('unchanged and skipped Agents coalesce progress; a slow monitor never blocks another cycle',async t=>{
 const f=await fixture(t),s=f.service;let release;const gate=new Promise(r=>release=r),calls=new Map();let pumps=0;const pump=s.flow.pump.bind(s.flow);s.flow.pump=async(...x)=>{pumps++;return pump(...x);};
 const poll=s.poll.bind(s);s.poll=async a=>{calls.set(a.id,(calls.get(a.id)||0)+1);if(a.id===f.agents[0].id)await gate;return poll(a);};
 const first=s.tick();await s.monitors.get(f.agents[1].id);await s.tick();assert.equal(calls.get(f.agents[0].id),1);await s.tick();assert(calls.get(f.agents[1].id)>=2);assert(pumps<=3);release();await first;
});
test('scoped observation rollback preserves unrelated requests and existing object identity',async t=>{
 const f=await fixture(t),s=f.service,a=f.agents[0];const before=structuredClone(a),original=s.store.write;
 s.store.write=async()=>{throw Error('disk failure');};
 await assert.rejects(s.persist(async()=>{a.name='bad';await s.save();},{agent:a}),/disk failure/);
 assert.deepEqual(a,before);s.store.write=original;
});
test('complete monitor latency includes Agent lock wait and cannot become health or mutable proof',async t=>{
 const {EventMonitor}=await import('../server/event-monitor.mjs'),{SelfCheck}=await import('../server/self-check.mjs');
 const f=await fixture(t),s=f.service,a=f.agents[0];t.after(()=>s.close());
 s.selfCheck=new SelfCheck(s);const m=new EventMonitor(s);s.progress=async()=>{};
 const held=s.locked(a.id,()=>new Promise(r=>setTimeout(r,35)));
 m.dirty.add(a.id);m.running.add(a.id);await m.drain(a.id);await held;
 const metric=s.selfCheck.evidence.values.get('observation-latency:local');assert(metric.value.ms>=30);assert.equal(metric.value.count,1);
 const view=s.selfCheck.snapshot();assert.equal(view.observationLatency.local.value.count,1);view.observationLatency.local.value.ms=-1;assert(metric.value.ms>=30);
 await s.selfCheck.collect();assert(!s.selfCheck.checks.some(c=>c.id.startsWith('observation-latency')));
});
test('slow shared progress cannot hold an Agent observation slot or consume a later invalidation',async t=>{
 const {EventMonitor}=await import('../server/event-monitor.mjs');let reads=0,progressCalls=0,release;
 const blocked=new Promise(r=>release=r);const a={id:'a',tabId:'t',connection:{connectionType:'local'}};
 const d={data:{agents:[a],runs:[]},locked:(_,fn)=>fn(),observe:async()=>{reads++;return {changed:true};},progress:()=>{progressCalls++;return blocked;}};
 const m=new EventMonitor(d);t.after(()=>{release();m.close();});
 m.invalidate('a');await new Promise(r=>setTimeout(r,120));assert.equal(reads,1);
 m.invalidate('a');await new Promise(r=>setTimeout(r,120));assert.equal(reads,2);assert.equal(progressCalls,2);assert.equal(m.running.size,0);
});
test('detached progress failure is reported while the next observation still runs',async t=>{
 const {EventMonitor}=await import('../server/event-monitor.mjs');let reads=0;
 const m=new EventMonitor({data:{agents:[{id:'a',tabId:'t',connection:{connectionType:'local'}}],runs:[]},locked:(_,fn)=>fn(),observe:async()=>({changed:++reads===1}),progress:async()=>{throw Error('isolated progression failure');}});t.after(()=>m.close());
 m.dirty.add('a');m.running.add('a');await m.drain('a');await new Promise(setImmediate);assert.equal(m.error,'isolated progression failure');
 m.dirty.add('a');m.running.add('a');await m.drain('a');assert.equal(reads,2);assert.equal(m.running.size,0);
});
