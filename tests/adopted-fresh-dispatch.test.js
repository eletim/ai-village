import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {adoptionFreshProof} from '../server/adopted-fresh-runtime.mjs';
const p={version:1,provider:'claude',model:'claude-sonnet-5',effort:'high'};
async function setup(t){
 const f=await fixture(t),s=f.service,[a,b]=f.agents;a.cwd='/fixture';s.data.workshops.push({id:a.workshopId,...a.connection,workplaces:[a.cwd]});Object.assign(b,{workshopId:a.workshopId,location:a.location,projectId:a.projectId,cwd:a.cwd,connection:structuredClone(a.connection)});
 const statuses=new Map();for(const [i,x] of [a,b].entries()){x.provider='claude';x.launchProfile=structuredClone(p);const sid=`11111111-1111-4111-8111-11111111111${i}`;const native=f.runtimes.get(x.id);native.sessionId=sid;statuses.set(x.workspaceId,{alive:true,cliState:'idle',agentProviderId:'claude',agentSessionId:sid,lastEvent:{name:'session-start',at:1,seq:1},launchEvidence:{receipt:{profile:p,workspaceId:x.workspaceId,tabId:x.tabId,sessionName:x.sessionName,sessionId:sid,appliedAt:'2026-01-01T00:00:00Z'},startup:{sessionId:sid,model:p.model,source:'startup',observedAt:'2026-01-01T00:00:00Z'}}});delete x.inputEnvelope.sessionId;delete x.observedSessionId;}
 s.runtime=async x=>structuredClone(f.runtimes.get(x.workspaceId.replace(/^ws-/,'')));
 const original=s.observationPmux.bind(s);s.observationPmux=async(x,...args)=>args[1]==='status'?structuredClone(statuses.get(x.workspaceId)):original(x,...args);
 const r=await s.send(a.id,{instruction:'old normal',requestId:randomUUID()});assert.equal(f.sent.length,1,JSON.stringify({r,a}));await f.submit(r);await s.flow.finish({humanRequestId:r.humanRequestId,workId:r.workId,runId:r.id,operationId:randomUUID(),inputs:[s.flow.inputs(r.humanRequestId,r.workId)[0].id],results:[]});await f.complete(r);
 const fresh=f.runtimes.get(b.id);fresh.available=false;fresh.unrecorded=true;delete fresh.fileIdentity;delete fresh.cursor;
 await s.prepareRuntime(a.id,{operationId:randomUUID(),revision:0});const queued=await s.send(a.id,{instruction:'new queued',requestId:randomUUID()});
 return {f,s,a,b,r,queued,statuses,x:{operationId:randomUUID(),revision:1,replacementRevision:0,replacementAgentId:b.id,handover:'old completed; no external effect'}};
}
// Only seeds an already saved legacy receipt. No removed product writer is called.
async function restoreLegacy(z){
 const {s,a,b,f,x}=z;await s.observe(a);await s.observe(b);
 const oldRuntime=structuredClone(a),newRuntime=structuredClone(b),freshProof=adoptionFreshProof(a,b,s.data.runs,f.runtimes.get(a.id));assert(freshProof);
 const receipt={agentId:a.id,operationId:x.operationId,oldRuntime,newRuntime,freshProof};
 for(const key of ['workspaceId','tabId','sessionName','runtime','inputEnvelope','observedSessionId','launchProfile'])a[key]=structuredClone(b[key]);
 a.runtimeMigrations=[receipt];a.runtimeUpgrade={state:'adopted'};b.runtimeRetiredTo=a.id;b.agentModel.intent='stop';await s.save();return receipt;
}
test('saved legacy fresh receipt dispatches queued input once and preserves old history',async t=>{
 const z=await setup(t),{s,a,r,queued,f}=z,before=structuredClone(r);await restoreLegacy(z);
 await s.attemptRun(queued);await s.attemptRun(queued);assert.equal(f.sent.length,2);assert.equal(queued.agentId,a.id);assert.deepEqual(r,before);
});
for(const scenario of ['edited','removed','new-send','restart-event','contract-before-save'])test('legacy receipt holds queued on '+scenario,async t=>{
 const z=await setup(t),{s,a,r,queued,f,statuses}=z;await restoreLegacy(z);
 if(scenario==='edited')r.finalOutput='changed';if(scenario==='removed')s.data.runs=s.data.runs.filter(v=>v!==r);if(scenario==='new-send')s.data.runs.push({...structuredClone(r),id:randomUUID(),sessionId:null});if(scenario==='restart-event')delete statuses.get(a.workspaceId).lastEvent;
 if(scenario==='contract-before-save'){const verify=s.verifyInstructions.bind(s);s.verifyInstructions=async x=>{await verify(x);r.finalOutput='changed during await';};}
 await s.attemptRun(queued);assert.equal(f.sent.length,1);assert.equal(queued.runModel.state.kind,'queued');assert.equal(queued.dispatchAttemptedAt,undefined);
});
test('saved legacy receipt survives restart but missing startup event holds first input',async t=>{
 const z=await setup(t),{a,f,queued,statuses}=z;const receipt=await restoreLegacy(z);const s=await f.restart();assert.deepEqual(s.agent(a.id).runtimeMigrations[0],JSON.parse(JSON.stringify(receipt)));
 s.runtime=async x=>structuredClone(f.runtimes.get(x.workspaceId.replace(/^ws-/,'')));s.observationPmux=async x=>{const status=structuredClone(statuses.get(x.workspaceId));delete status.lastEvent;return status;};
 await s.attemptRun(s.flow.run(queued.id));assert.equal(f.sent.length,1);assert.equal(s.flow.run(queued.id).runModel.state.kind,'queued');
});
test('legacy current identity lost during contract verification is re-observed before dispatch',async t=>{
 const z=await setup(t),{s,queued,f,statuses}=z;await restoreLegacy(z);const verify=s.verifyInstructions.bind(s);s.verifyInstructions=async a=>{await verify(a);statuses.get(a.workspaceId).agentSessionId=randomUUID();};
 await s.attemptRun(queued);assert.equal(f.sent.length,1);assert.equal(queued.dispatchAttemptedAt,undefined);
});
