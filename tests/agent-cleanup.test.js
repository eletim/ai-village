import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';import {cleanupPlan,cleanupAgent} from '../server/agent-cleanup.mjs';
async function setup(t){const f=await fixture(t),d=f.service,a=f.agents[0],p=await d.putProject({requestId:randomUUID(),name:'cleanup'});a.projectId=p.id;a.deletedAt=new Date().toISOString();a.managedSlot={id:'slot-one',generation:'gen-one',bindingEndpoint:'endpoint-one'};a.launchReceipt={operationId:'launch-one'};
 let effects=0,receipt=null,lost=false,supported=true;const slot={id:'slot-one',agentId:a.id,generation:'gen-one',launchId:'launch-one'};const peer={version:1,force:false,planHash:'peer-hash',items:[{id:'process-one',action:'SIGTERM',record:{pid:99999999,start:'1'}}]};
 d.pmux=async(_a,cmd,action,body)=>{const x=body&&JSON.parse(body);if(action==='identity')return {endpointId:'endpoint-one'};if(action==='get')return {workspaceId:a.workspaceId,slots:{'slot-one':slot}};if(!supported)throw Error('unsupported API');if(action==='cleanup-plan')return {...peer,force:x.force};if(action==='cleanup-receipt')return receipt;if(action==='cleanup'){assert.equal(a.cleanups[0].state,'intent');effects++;receipt={items:[{state:'done'}]};if(lost)throw Error('response lost');return receipt;}throw Error('unexpected');};d.execute=async()=>JSON.stringify([]);
 return {d,a,f,peer,slot,get effects(){return effects;},lose:()=>lost=true,unsupported:()=>supported=false};}
test('deleted-only, force explicit on matching plan, history and registration unchanged',async t=>{
 const x=await setup(t),{d,a}=x;const before=structuredClone(d.data.runs),deleted=a.deletedAt;
 const p=await cleanupPlan(d,a.id,{force:true});assert(p.canExecute);
 await assert.rejects(cleanupAgent(d,a.id,{operationId:randomUUID(),planVersion:1,planHash:p.planHash}));assert.equal(x.effects,0);
 const input={operationId:randomUUID(),planVersion:1,planHash:p.planHash};const r=await cleanupAgent(d,a.id,input,{force:true});assert.equal(r.state,'received');assert.equal(x.effects,1);assert.deepEqual(await cleanupAgent(d,a.id,input,{force:true}),r);assert.equal(x.effects,1);assert.deepEqual(d.data.runs,before);assert.equal(a.deletedAt,deleted);
 delete a.deletedAt;await assert.rejects(cleanupPlan(d,a.id));
});
test('unknown response reads peer receipt, never sends cleanup again',async t=>{
 const x=await setup(t),{d,a}=x,p=await cleanupPlan(d,a.id),input={operationId:randomUUID(),planVersion:1,planHash:p.planHash};x.lose();assert.equal((await cleanupAgent(d,a.id,input)).state,'unknown');assert.equal((await cleanupAgent(d,a.id,input)).state,'received');assert.equal(x.effects,1);
});
test('unsupported service stays read-only; shared ownership and changed generation refuse',async t=>{
 const x=await setup(t),{d,a,f}=x;f.agents[1].ownedProcesses=[{pid:99999999,start:'1'}];const p=await cleanupPlan(d,a.id);assert.equal(p.canExecute,false);await assert.rejects(cleanupAgent(d,a.id,{operationId:randomUUID(),planVersion:1,planHash:p.planHash}));assert.equal(x.effects,0);
 x.unsupported();assert.equal((await cleanupPlan(d,a.id)).canExecute,false);x.slot.generation='reused';assert.equal((await cleanupPlan(d,a.id)).canExecute,false);
});
test('failed intent save has no external effect',async t=>{
 const x=await setup(t),{d,a}=x,p=await cleanupPlan(d,a.id);d.save=async()=>{throw Error('disk failed');};await assert.rejects(cleanupAgent(d,a.id,{operationId:randomUUID(),planVersion:1,planHash:p.planHash}));assert.equal(x.effects,0);assert.equal(d.agent(a.id).cleanups,undefined);
});
