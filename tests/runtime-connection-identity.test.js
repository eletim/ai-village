import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {runtimeConnectionIdentity,sameRuntimeConnection,sameRuntimeAttributes,currentRuntimeWorkplaceAllowed} from '../src/runtime-connection-identity.js';
async function setup(t,type='local'){
 const f=await fixture(t),s=f.service,[a,b]=f.agents;
 const w=await s.putWorkshop({name:'fixture',connectionType:type,sshHost:type==='ssh'?'alice@fixture-host':null,baseUrl:'http://127.0.0.1:1',workplaces:['/fixture/work']});
 for(const agent of [a,b])Object.assign(agent,{workshopId:w.id,cwd:'/fixture/work',location:'workshop',connection:structuredClone(w)});
 a.connection.updatedAt='old';b.connection.updatedAt='new';b.connection.workplaces.push('/other');b.connection.iconPattern=Array(8).fill('none');b.connection.name='renamed';b.connection.baseUrl='http://127.0.0.1:2';
 const x={operationId:randomUUID(),revision:0,replacementRevision:0,replacementAgentId:b.id};return {f,s,a,b,w,x};
}
for(const type of ['local','ssh'])test(type+' connection identity ignores display metadata but removed donor writer cannot mutate',async t=>{
 const {f,s,a,b,w,x}=await setup(t,type);assert(sameRuntimeAttributes(a,b));assert(currentRuntimeWorkplaceAllowed(a,w));
 const before=JSON.stringify(s.data);await assert.rejects(s.adoptRuntime(a.id,x),/別Agentとの交換は廃止/);assert.equal(JSON.stringify(s.data),before);assert.equal(f.sent.length,0);
});
for(const [label,mutate] of [
 ['target',({b})=>b.connection.sshHost='alice@other-host'],['user',({b})=>b.connection.sshHost='bob@fixture-host'],['transport',({b})=>b.connection.connectionType='local'],
 ['project',({b})=>b.projectId='different-project'],['cwd',({b})=>b.cwd='/other'],['provider',({b})=>b.provider='claude'],['location',({b})=>b.location='mayor'],['workshop',({b})=>b.workshopId='another']
])test('connection preflight rejects '+label+' without observations',async t=>{
 const data=await setup(t,'ssh');mutate(data);assert.equal(sameRuntimeAttributes(data.a,data.b),false);
});
for(const [label,mutate] of [
 ['cwd revoked',({w})=>w.workplaces=['/other']],['target changed',({w})=>w.sshHost='bob@other-host'],['missing workshop',z=>z.w=null],['invalid transport',({a})=>a.connection.connectionType='unknown']
])test('current workplace denies '+label,async t=>{const z=await setup(t,'ssh');mutate(z);assert.equal(currentRuntimeWorkplaceAllowed(z.a,z.w),false);});
test('identity mirrors execute dispatch, preserving SSH user and legacy default without guessing aliases',async t=>{
 const {s,a}=await setup(t);const seen=[];s.localRun=async(cmd,args)=>{seen.push(['local',cmd,args]);return '';};s.remote=async(args,host,id)=>{seen.push(['ssh',host,id,args]);return '';};
 await s.pmux(a,'workspaces').catch(()=>{}); // stub emits empty JSON, but records exact routing
 assert.equal(seen[0][0],'local');a.connection={sshHost:'alice@fixture-host'};await s.execute(a,['purplemux','workspaces']);assert.equal(seen[1][1],'alice@fixture-host');
 assert(sameRuntimeConnection(a.connection,{connectionType:'ssh',sshHost:'alice@fixture-host'}));assert(!sameRuntimeConnection(a.connection,{connectionType:'ssh',sshHost:'fixture-host'}));assert(!sameRuntimeConnection({connectionType:'local'},{connectionType:'ssh',sshHost:'localhost'}));assert.equal(runtimeConnectionIdentity({}),null);
});
