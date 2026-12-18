import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {contractIdentity,assertContractIdentity} from '../server/contract-identity.mjs';

test('transport endpoint does not own Agent identity, and scoped contracts stay separate',async t=>{
 const {service:s,agents}=await fixture(t);
 for(const endpoint of ['http://host-a:5173','http://host-b:5173']){
  const [a,b]=agents;a.villageConnection={url:endpoint,cliPath:'/tmp/village.mjs',rulesAgentId:a.id};b.villageConnection={...a.villageConnection,rulesAgentId:b.id};
  for(const [own,other] of [[a,b],[b,a]]){assertContractIdentity(own);const text=s.connectionRules(own).startup5();assert.ok(text.includes(own.id));assert.ok(!text.includes(other.id));}
 }
 const local=agents[2];assertContractIdentity(local);assert.equal(contractIdentity(local).rulesAgentId,local.id);
 for(const id of [agents[0].id,'',null]){local.villageConnection={rulesAgentId:id};assert.throws(()=>assertContractIdentity(local),/identity/);}
});

test('wrong identity holds normal order without send; prepare holds normal followup, then same queue dispatches once',async t=>{
 const {service:s,agents,sent,submit}=await fixture(t),a=agents[2];
 a.villageConnection={url:'http://other:5173',cliPath:'/tmp/village.mjs',rulesAgentId:agents[3].id};
 const r=await s.send(a.id,{instruction:'existing authorized input',requestId:randomUUID()});
 assert.equal(r.runModel.state.kind,'queued');assert.equal(sent.length,0);
 a.runtimeUpgrade={state:'prepared'};delete a.villageConnection;
 await s.attemptRun(r);assert.equal(r.runModel.state.kind,'queued');assert.equal(sent.length,0);
 // The adopted-state boundary is separately exercised by stopped-runtime-adoption.
 a.runtimeUpgrade={state:'adopted',operationId:'fixture-exchange'};
 await s.attemptRun(r);await s.attemptRun(r);assert.equal(sent.length,1);await submit(r);
 await s.attemptRun(r);assert.equal(sent.length,1);assert.equal(r.runModel.facts.filter(f=>f.type==='input').length,1);
});

test('identity change during asynchronous verification is refused before durable dispatch',async t=>{
 const {service:s,agents,sent}=await fixture(t),a=agents[2];a.runtimeUpgrade={state:'prepared'};
 const r=await s.send(a.id,{instruction:'kept input',requestId:randomUUID()});a.runtimeUpgrade={state:'adopted'};
 const verify=s.verifyInstructions.bind(s);s.verifyInstructions=async agent=>{await verify(agent);agent.villageConnection={rulesAgentId:'wrong'};};
 await assert.rejects(s.attemptRun(r),/identity/);assert.equal(sent.length,0);assert.equal(r.runModel.state.kind,'queued');assert.equal(r.runModel.facts.length,0);
});
