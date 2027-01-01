import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {VillageOperations} from '../server/operations.mjs';
import {registrationGuidance} from '../server/registration-guidance.mjs';
for(const kind of ['missing-tab','offline','missing-process'])test('stop failure discovers registration path without unregistering: '+kind,async t=>{
 const f=await fixture(t),d=f.service,a=f.agents[0];
 if(kind==='missing-tab')a.tabId=null;
 else d.pmux=async()=>{if(kind==='offline')throw Error('offline');return {tabs:[]};};
 const ops=new VillageOperations({dir:f.options.dir},null,{direct:d});
 const r=await ops.execute(['agents','stop',a.id]);assert.equal(r.ok,false);
 assert.match(r.error,/agents unregister-plan/);assert.match(r.outcome.next,/単なる停止指示では登録解除は禁止/);
 assert.ok(!a.deletedAt);assert.ok(!a.deletion);
 const refused=await ops.execute(['agents','reconcile-stopped-runtime',a.id,JSON.stringify({operationId:randomUUID(),revision:0})]);
 assert.equal(refused.ok,false);assert.match(refused.error,/agents unregister-plan/);assert.equal(refused.outcome.next,registrationGuidance);
 assert.equal(d.instructionStatus(a.id).registrationGuidance,registrationGuidance);
 const help=await ops.execute(['help']);assert.match(help.result.find(x=>x.name==='agents stop').usage,/retirePlanHash/);
 assert.ok(!a.deletedAt);assert.ok(!a.deletion);
});
for(const instruction of ['この対象を削除してください。\n履歴は保持','停止だけ。登録解除は禁止。\n本文そのまま'])test('existing session receives guidance with unchanged human body: '+instruction.slice(0,7),async t=>{
 const f=await fixture(t,{workContract:6}),d=f.service,a=f.agents[0],p=await d.putProject({requestId:randomUUID(),name:'guidance fixture'});for(const a of f.agents)a.projectId=p.id;
 const envelope=structuredClone(a.inputEnvelope),r=await d.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction});
 const delivered=f.sent.findLast(x=>x.agentId===a.id).text;
 assert.ok(delivered.includes(registrationGuidance));assert.ok(delivered.includes(instruction));assert.equal(r.instruction,instruction);assert.deepEqual(a.inputEnvelope,envelope);
 assert.ok(!a.deletedAt);assert.ok(!a.deletion);assert.equal(d.data.requests.length,0);
 await f.submit(r);await f.complete(r);assert.ok(!a.deletedAt);
});
