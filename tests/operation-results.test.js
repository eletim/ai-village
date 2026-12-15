import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {VillageOperations} from '../server/operations.mjs';
async function ops(t,d){const dir=await mkdtemp(join(tmpdir(),'operation-results-'));t.after(()=>rm(dir,{recursive:true,force:true}));return new VillageOperations({dir},null,{direct:d});}
for(const [command,method,value] of [
 [['agents','create','{}'],'create',{id:'a',error:'起動結果不明',agentModel:{intent:'start',observation:{process:'unknown'}}}],
 [['agents','stop','a'],'stop',{id:'a',error:'終了結果不明',agentModel:{intent:'stop',observation:{process:'unknown'}}}],
 [['agents','adopt-runtime','a','{}'],'adoptRuntime',{state:'unknown',candidate:{id:'a'},error:'contract check failed'}],
 [['projects','delete','p','{}'],'deleteProject',{status:'partial',remaining:[{id:'a',error:'offline'}]}],
])test('CLI does not call incomplete '+command.slice(0,2).join(' ')+' successful',async t=>{
 const api=await ops(t,{[method]:async()=>value}),r=await api.execute(command);
 assert.equal(r.ok,false);assert.ok(r.error);assert.ok(r.result);assert.ok(r.outcome.next);assert.equal(r.outcome.completed,false);
});
test('prepare explicitly guarantees only saved hold, not session restoration',async t=>{
 const api=await ops(t,{prepareRuntime:async()=>({state:'prepared',operationId:'prepare-test'})});
 const r=await api.execute(['agents','prepare-runtime','a','{}']);assert.equal(r.ok,true);assert.equal(r.outcome.phase,'prepared');assert.equal(r.outcome.completed,false);assert.match(r.outcome.next,/adopt|交換/);
});
test('successful deletion guarantees deleted; errors retain reason and HTTP status',async t=>{
 const api=await ops(t,{deleteProject:async()=>({status:'deleted',remaining:[]}),stop:async()=>{throw Object.assign(Error('wrong process generation'),{status:409});}});
 const deleted=await api.execute(['projects','delete','p','{}']);assert.equal(deleted.ok,true);assert.equal(deleted.outcome.completed,true);
 const r=await api.execute(['agents','stop','a']);assert.equal(r.ok,false);assert.equal(r.status,409);assert.match(r.error,/wrong process generation/);
});

test('real failed creation retains registration, exact cause and request identity without allocation replay',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t),d=f.service;let calls=0;
 d.data.workshops.push({id:'creation-host',connectionType:'local',baseUrl:'http://localhost:8022',workplaces:['/fixture']});
 d.pmux=async()=>{calls++;throw Error('fixture endpoint unavailable');};
 const api=await ops(t,d),x={requestId:'creation-once-test',workshopId:'creation-host',cwd:'/fixture',provider:'claude'};
 const args=['agents','create',JSON.stringify(x)],r=await api.execute(args);
 assert.equal(r.ok,false);assert.match(r.error,/fixture endpoint unavailable/);assert.ok(r.result.id);assert.equal(calls,1);
 assert.equal(d.agent(r.result.id).error,r.error);assert.deepEqual((await api.execute(args)).result,r.result);assert.equal(calls,1);
});
test('missing tab without process ownership cannot be successful stop',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t),d=f.service,a=f.agents[0];let mutations=0;
 d.pmux=async()=>({tabs:[]});d.execute=async()=>{mutations++;throw Error('must not execute');};
 const api=await ops(t,d),r=await api.execute(['agents','stop',a.id]);
 assert.equal(r.ok,false);assert.match(r.error,/所有プロセス/);assert.equal(a.terminatedAt,undefined);assert.equal(mutations,0);
});
test('Project registration without required Workspace is incomplete, not created',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t),d=f.service;
 const api=await ops(t,d),r=await api.execute(['projects','create','workspace-create-test','Dedicated test']);
 assert.equal(r.ok,false);assert.ok(r.result.id);assert.match(r.error,/configured local workshop/);assert.equal(d.project(r.result.id).workspaceError,r.error);
});
test('audit failure preserves the already executed domain receipt and never invokes it twice',async t=>{
 const {mkdir}=await import('node:fs/promises');let calls=0;
 const api=await ops(t,{deleteProject:async()=>{calls++;return {status:'deleted',operationId:'retained'};}});
 await mkdir(join(api.dir,'operations.jsonl'));
 const r=await api.execute(['projects','delete','p','{}']);assert.equal(r.ok,false);assert.equal(r.auditSaved,false);assert.equal(r.result.status,'deleted');assert.equal(r.result.operationId,'retained');assert.equal(calls,1);assert.match(r.error,/再送しない/);
});
test('invalid command and arguments are actionable client errors, not opaque server failures',async t=>{
 const api=await ops(t,{});
 for(const argv of [['not-an-operation'],['help','followup']]){const r=await api.execute(argv);assert.equal(r.ok,false);assert.equal(r.status,400);assert.match(r.error,/help|usage/);}
});
test('execution receipt distinguishes attempted transmission from transport acknowledgement and native acceptance',async()=>{
 const {executionReceipt}=await import('../server/operation-outcome.mjs');const r={id:'r',runModel:{state:{kind:'sent'},facts:[{type:'dispatch'}]}};
 const unknown=executionReceipt(r);assert.equal(unknown.sendAttempted,true);assert.equal(unknown.sent,null);assert.equal(unknown.accepted,null);
 r.runModel.facts.push({type:'transport-ack'});assert.equal(executionReceipt(r).sent,true);assert.equal(executionReceipt(r).accepted,null);
 r.runModel.facts.push({type:'input'});assert.equal(executionReceipt(r).accepted,true);
});
test('Project preparation and name sync do not promote partial external changes to success',async t=>{
 const api=await ops(t,{prepareProjectMigration:async()=>({id:'p',workspaceMigration:{state:'unknown'},workspaceError:'endpoint lost'}),updateAgent:async()=>({id:'a',name:'saved',nameSyncError:'slot offline'})});
 const p=await api.execute(['projects','prepare-migration','p','{}']);assert.equal(p.ok,false);assert.equal(p.result.id,'p');assert.match(p.error,/endpoint lost/);
 const a=await api.execute(['agents','rename','a','0','saved']);assert.equal(a.ok,false);assert.equal(a.result.name,'saved');assert.match(a.error,/slot offline/);
});
