import test from 'node:test';import assert from 'node:assert/strict';
import {setup} from './helpers/stopped-generation.mjs';
import {verifyUnusedShellScript} from '../server/processes.mjs';
async function fixture(t){
 const f=await setup(t,'completed'),{s,a,x}=f;a.projectId='managed-project';a.managedSlot={id:'old-slot',generation:'old-generation'};a.runtimeUpgrade={state:'prepared'};x.preserveEndedHistory=true;
 a.connection.baseUrl='http://localhost:9999';
 s.data.projects.push({id:a.projectId,name:'Managed',workspaceMode:'project'});
 const base=s.pmux,execute=s.execute;let slot;let fault=false,unused=true;
 s.pmux=async(agent,...args)=>{
  if(args[0]!=='project-workspace'){if(fault&&slot&&args[1]==='list')throw Error('post-create observation failed');return base(agent,...args);}
  f.calls.push(args);
  if(args[1]==='identity')return {version:1,endpointId:'endpoint',providers:['codex']};
  if(args[1]==='create')return {state:'ready',workspaceId:'ws-candidate'};
  if(args[1]==='prepare'){const value=JSON.parse(args[2]);slot={...value,id:value.slotId,state:'ready',shell:{tabId:'shell-candidate',sessionName:'candidate-shell',pid:123,startTicks:'1'}};return slot;}
  if(args[1]==='get')return {workspaceId:'ws-candidate',slots:{[slot.id]:slot}};
  throw Error('unexpected operation');
 };
 s.execute=async(agent,args)=>args[2]===verifyUnusedShellScript?JSON.stringify({unused}):execute(agent,args);
 return {...f,setFault:v=>fault=v,setUnused:v=>unused=v,slot:()=>slot};
}
test('managed Project without migration retains prepared history through candidate creation',async t=>{
 const f=await fixture(t),before=JSON.stringify(f.s.data.runs);const result=await f.s.adoptRuntime(f.a.id,f.x);assert.equal(result.agentId,f.a.id,JSON.stringify(result));assert.equal(f.a.runtimeUpgrade.state,'adopted');assert.equal(JSON.stringify(f.s.data.runs),before);
});
for(const failure of [null,'used shell','launched slot','registration'])test('saved candidate reconciliation never creates another shell: '+failure,async t=>{
 const f=await fixture(t);f.setFault(true);const pending=await f.s.adoptRuntime(f.a.id,f.x);assert.equal(pending.state,'unknown');const creates=f.calls.filter(c=>['create','prepare'].includes(c[1])).length;f.setFault(false);
 const x={operationId:'reconcile-candidate',revision:f.a.metadataRevision,adoptionOperationId:f.x.operationId};
 if(failure==='used shell')f.setUnused(false);
 if(failure==='launched slot')f.slot().launchId='started';
 if(failure==='registration')f.a.runtimeUpgrade.candidate.cwd='/different';
 let result;try{result=await f.s.reconcileRuntimeAdoption(f.a.id,x);}catch(error){assert(failure);}
 if(failure){assert.notEqual(f.a.runtimeUpgrade.state,'adopted');}else{assert.equal(result.agentId,f.a.id);assert.deepEqual(result.reconciliation,x);assert.equal(f.a.tabId,'shell-candidate');}
 assert.equal(f.calls.filter(c=>['create','prepare'].includes(c[1])).length,creates);
});
