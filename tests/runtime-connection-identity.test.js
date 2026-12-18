import test from 'node:test';
import assert from 'node:assert/strict';
import {DirectAgents} from '../server/direct.mjs';
import {setup} from './helpers/stopped-generation.mjs';
import {runtimeConnectionIdentity,sameRuntimeConnection} from '../src/runtime-connection-identity.js';
for(const [label,mutate] of [
 ['cwd authorization',({s,a})=>s.data.workshops.find(w=>w.id===a.workshopId).workplaces=[]],
 ['endpoint',({s,a})=>s.data.workshops.find(w=>w.id===a.workshopId).connectionType='ssh'],
 ['missing workshop',({s})=>s.data.workshops=[]],
 ['unsupported connection',({a})=>a.connection.connectionType='invalid'],
 ['stale revision',({x})=>x.revision++],
 ['foreign donor payload',({x})=>x.replacementAgentId='foreign'],
])test('same-Agent exchange rejects '+label+' before allocating a candidate',async t=>{
 const z=await setup(t);mutate(z);const before=JSON.stringify(z.s.data);
 await assert.rejects(z.s.adoptRuntime(z.a.id,z.x));assert.equal(JSON.stringify(z.s.data),before);assert.equal(z.calls.filter(c=>c[1]==='create').length,0);
});
for(const [label,mutate] of [
 ['connection',a=>a.connection.connectionType='ssh'],['target',a=>a.connection.sshHost='another'],['provider',a=>a.provider='claude'],['cwd',a=>a.cwd='/other'],['project',a=>a.projectId='other'],['workshop',a=>a.workshopId='other'],['location',a=>a.location='other'],['profile',a=>a.launchProfile={version:1,provider:'claude',model:'claude-sonnet-5',effort:'high'}]
])test('rejects registration '+label+' changing while external candidate is prepared',async t=>{
 const {s,a,x,calls}=await setup(t),pmux=s.pmux,old=a.workspaceId;
 s.pmux=async(...args)=>{const r=await pmux(...args);if(args[1]==='workspace'&&args[2]==='create')mutate(a);return r;};
 const r=await s.adoptRuntime(a.id,x);assert.equal(r.state,'unknown');assert.equal(a.workspaceId,old);assert.equal(a.runtimeMigrations,undefined);assert.equal(calls.filter(c=>c[1]==='create').length,1);
 assert.deepEqual(await s.adoptRuntime(a.id,x),r);assert.equal(calls.filter(c=>c[1]==='create').length,1);
});
test('display metadata drift does not change execution ownership; routing still preserves SSH user',async t=>{
 const {s,a,x}=await setup(t),w=s.data.workshops.find(w=>w.id===a.workshopId);w.name='renamed';w.iconPattern=[];w.workplaces.push('/other');const receipt=await s.adoptRuntime(a.id,x);assert.equal(receipt.agentId,a.id);
 s.execute=DirectAgents.prototype.execute.bind(s);const seen=[];s.localRun=async(cmd,args)=>{seen.push(['local',cmd,args]);return '';};s.remote=async(args,host,id)=>{seen.push(['ssh',host,id,args]);return '';};
 await s.execute(a,['purplemux','workspaces']);a.connection={sshHost:'alice@fixture-host'};await s.execute(a,['purplemux','workspaces']);assert.equal(seen[1][1],'alice@fixture-host');
 assert(sameRuntimeConnection(a.connection,{connectionType:'ssh',sshHost:'alice@fixture-host'}));assert(!sameRuntimeConnection(a.connection,{connectionType:'ssh',sshHost:'fixture-host'}));assert.equal(runtimeConnectionIdentity({}),null);
});
