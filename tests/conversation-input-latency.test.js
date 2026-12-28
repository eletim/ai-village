import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {runState} from '../server/run-lifecycle.mjs';
const barrier=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};
async function setup(t){const f=await fixture(t),d=f.service,p=await d.putProject({requestId:randomUUID(),name:'Input latency'});for(const a of f.agents)a.projectId=p.id;return {f,d};}
test('a saved conversation input returns before its native transport; durable queue sends only once',{timeout:2000},async t=>{
 const {f,d}=await setup(t),gate=barrier(),entered=barrier(),original=d.execute.bind(d);t.after(gate.release);
 d.execute=async(a,args,...rest)=>{if(args[0]==='purplemux'&&args[2]==='send'){entered.release();await gate.promise;}return original(a,args,...rest);};
 const input={mode:'conversation',requestId:randomUUID(),instruction:'isolated saved input'};
 const start=performance.now();let timer;const r=await Promise.race([d.send(f.agents[0].id,input,'human',{waitDispatch:false}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native send delayed saved acknowledgement')),500);})]).finally(()=>clearTimeout(timer));
 assert.equal(d.flow.run(r.id).requestId,input.requestId);assert.equal(f.sent.length,0);t.diagnostic(`save acknowledgement ${Math.round(performance.now()-start)}ms with native send blocked`);
 await entered.promise;assert.notEqual(runState(r),'completed');gate.release();await Promise.all([...d.flow.dispatching.values()]);assert.equal(f.sent.length,1);
 await d.send(f.agents[0].id,input,'human',{waitDispatch:false});await d.tick();assert.equal(f.sent.length,1);
});
test('conversation acknowledgement does not await an unrelated Agent dispatch',async t=>{
 const {f,d}=await setup(t),gate=barrier();t.after(gate.release);d.flow.dispatching.set(f.agents[3].id,gate.promise);
 const result=await Promise.race([d.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'isolated independent input'}),new Promise((_,reject)=>setTimeout(()=>reject(Error('unrelated transport delayed input')),500))]);
 assert.equal(result.agentId,f.agents[0].id);assert.equal(f.sent.length,1);gate.release();d.flow.dispatching.delete(f.agents[3].id);
});
