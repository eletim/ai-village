import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {fixture} from './inbox-fixture.js';
import {EventMonitor} from '../server/event-monitor.mjs';
import {runState} from '../server/run-lifecycle.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<250;i++){if(fn())return;await sleep(4);}assert(fn(),'condition did not settle');}
async function setup(t){
 const keep=setTimeout(()=>{},5000);t.after(()=>clearTimeout(keep));const f=await fixture(t),s=f.service;t.after(()=>s.close());
 const p=await s.putProject({requestId:randomUUID(),name:'isolated async progress'});for(const a of f.agents)a.projectId=p.id;
 await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id},p.id);
 class Host extends EventEmitter{constructor(){super();this.ready=true;this.generation='g';this.observationGeneration='o';}start(){this.emit('ready');}close(){}execute(args){return f.options.localRun(args[0],args.slice(1));}async inspect(){return {paneAlive:true,agentAlive:true};}}
 const attach=()=>{const m=new EventMonitor(s,{hostFactory:()=>new Host()});s.monitor=m;m.start();return m;};
 const send=(i,text)=>s.send(f.agents[i].id,{mode:'conversation',requestId:randomUUID(),instruction:text});
 const root=await send(0,'initial accepted input');await f.submit(root);return {f,s,attach,send,root};
}
test('real progress coalesces observations, repeated invalidation and simultaneous human input without duplicate dispatch',async t=>{
 const {f,s,attach,send}=await setup(t);f.offline(true);const first=await send(0,'first');f.offline(false);
 let release,entered=false;const gate=new Promise(r=>release=r),dispatch=s.flow.dispatchReady.bind(s.flow);t.after(()=>release());
 s.flow.dispatchReady=async(...args)=>{entered=true;await gate;return dispatch(...args);};
 const m=attach();await until(()=>entered);const task=s.progressTask;
 for(let i=0;i<5;i++)for(const a of f.agents)m.invalidate(a.id);
 const secondPending=send(1,'simultaneous human');await sleep(150);assert.equal(s.progressTask,task);assert.equal(m.running.size,0);
 release();const second=await secondPending;await until(()=>!s.progressTask&&s.flow.dispatching.size===0);
 for(const r of [first,second])assert.equal(f.sent.filter(x=>x.text.includes(r.id)).length,1);
 await Promise.all([s.progress(),s.progress(),s.progress()]);for(const r of [first,second])assert.equal(f.sent.filter(x=>x.text.includes(r.id)).length,1);
 assert.equal(s.data.runs.filter(r=>r.conversationId).length,3);
});
test('progress failure after overlapping invalidations leaves queued work recoverable on unchanged observation',async t=>{
 const {f,s,attach,send}=await setup(t);f.offline(true);const first=await send(0,'queued before progress failure');f.offline(false);
 let release,entered=false;const gate=new Promise(r=>release=r),dispatch=s.flow.dispatchReady.bind(s.flow);t.after(()=>release());
 s.flow.dispatchReady=async()=>{entered=true;await gate;throw Error('isolated progress failure');};
 const m=attach();await until(()=>entered);
 for(let i=0;i<4;i++)m.invalidate(f.agents[0].id);
 await sleep(150);release();await until(()=>!s.progressTask);assert.equal(runState(first),'queued');assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,0);
 s.flow.dispatchReady=dispatch;
 // No new save/human input: only the existing observer renews the same evidence.
 m.invalidate(f.agents[0].id);await sleep(180);await until(()=>!s.progressTask&&s.flow.dispatching.size===0);
 assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,1);
});
test('failure after actual dispatch and repeated observer retries never replay unconfirmed input',async t=>{
 const {f,s,attach,send}=await setup(t);f.offline(true);const first=await send(0,'one irreversible transport');f.offline(false);
 const dispatch=s.flow.dispatchReady.bind(s.flow);let failures=0;
 s.flow.dispatchReady=async()=>{await dispatch(undefined,true);failures++;throw Error('failure after dispatch');};
 const m=attach();await until(()=>failures>0&&!s.progressTask&&s.flow.dispatching.size===0);
 assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,1);assert.equal(runState(first),'awaiting_input');
 for(let i=0;i<3;i++){m.invalidate(f.agents[0].id);await sleep(130);}
 assert(failures<20,'failed progress must not spin without an event');assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,1);
 s.flow.dispatchReady=dispatch;m.invalidate(f.agents[0].id);await sleep(140);await until(()=>!s.progressTask);
 assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,1);assert.equal(runState(first),'awaiting_input');
 await f.submit(first);assert.equal(runState(first),'running');assert.equal(f.sent.filter(x=>x.text.includes(first.id)).length,1);
});
test('a failed sole progress pass keeps its dirty request until the next ordinary observer pass',async t=>{
 const {s,f,attach}=await setup(t),m=attach();await sleep(150);await until(()=>!s.progressTask&&m.running.size===0);
 const dispatch=s.flow.dispatchReady.bind(s.flow);let passes=0;
 s.flow.dispatchReady=async()=>{passes++;throw Error('sole pass failed');};
 await assert.rejects(s.progress(),/sole pass failed/);assert.equal(s.progressTask,null);assert.equal(s.progressDirty,true);
 const failed=passes;await sleep(20);assert.equal(passes,failed,'no new retry timer or tight loop');
 s.flow.dispatchReady=async(...args)=>{passes++;return dispatch(...args);};m.invalidate(f.agents[0].id);await sleep(150);await until(()=>!s.progressTask);
 assert(passes>failed);assert.equal(s.progressDirty,false);
});
