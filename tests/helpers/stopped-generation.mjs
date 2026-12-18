import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fixture} from '../inbox-fixture.js';
import {verifyAbsentProcessesScript} from '../../server/processes.mjs';
import {installInstructionsScript} from '../../server/input-envelope.mjs';
import {stoppedRuntimeEvidence} from '../../src/stopped-runtime.js';
export async function setup(t,terminal){
 const f=await fixture(t),s=f.service,a=f.agents[0];
 a.cwd='/fixture';s.data.workshops.push({id:a.workshopId,...a.connection,baseUrl:'http://localhost:9999',workplaces:[a.cwd]});
 if(!terminal)a.inputEnvelope={mode:'legacy'};
 const queued=await s.send(a.id,{instruction:'Keep this work',requestId:randomUUID()});
 if(terminal){await f.submit(queued);if(terminal==='completed')await s.flow.finish({humanRequestId:queued.humanRequestId,workId:queued.workId,runId:queued.id,operationId:randomUUID(),inputs:s.flow.inputs(queued.humanRequestId,queued.workId).filter(i=>!i.handledBy&&i.attempts.includes(queued.id)).map(i=>i.id),results:[]});await f.complete(queued,terminal);}
 Object.assign(a,{terminatedAt:'2026-11-10T00:00:00Z',ownedProcesses:[{pid:2147483647,start:'1'}],processVerification:{remainingOwned:0,trackedProcesses:1}});
 a.nativeTurns=[{id:'archived',sessionId:'old-session',state:'interrupted',output:'Keep partial work'}];
 a.agentModel={...a.agentModel,intent:'stop',observation:{connected:true,process:'absent',activity:'unknown',canSteer:false}};
 const dir=mkdtempSync(join(tmpdir(),'same-agent-installer-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const promptDir=join(dir,'.purplemux/workspaces/ws-candidate');mkdirSync(promptDir,{recursive:true});writeFileSync(join(promptDir,'codex-prompt.md'),'# purplemux context\nDedicated shell\n');
 const calls=[];
 s.pmux=async(agent,...args)=>{
  calls.push(args);
  if(args[1]==='capabilities')return {initialCodexLaunch:{ownedInput:1,client:1}};
  if(args[1]==='create')return {id:'ws-candidate',initialTab:{tabId:'shell-candidate'}};
  if(args[1]==='list')return {tabs:agent.workspaceId==='ws-candidate'?[{workspaceId:'ws-candidate',tabId:'shell-candidate',sessionName:'candidate-shell'}]:[]};
  throw Error('unexpected pmux');
 };
 s.execute=async(agent,args)=>{
  if(args[2]===verifyAbsentProcessesScript)return execFileSync('python3',args.slice(1),{encoding:'utf8'});
  if(args[2]===installInstructionsScript)return execFileSync('python3',['-c','from pathlib import Path\nPath.home=classmethod(lambda cls: Path('+JSON.stringify(dir)+'))\n'+args[2],...args.slice(3)],{encoding:'utf8'});
  throw Error('unexpected execute');
 };
 return {...f,s,a,queued,calls,dir,x:{operationId:randomUUID(),revision:a.metadataRevision||0,handover:'Keep existing Web and completed work. Inspect effects before continuing.'}};
}
export async function managedSetup(t,type='local'){
 const f=await setup(t),{s,a,x}=f;a.projectId='managed-project';a.runtimeUpgrade={state:'prepared'};x.preserveEndedHistory=true;
 a.connection.connectionType=type;a.connection.baseUrl='http://localhost:9999';if(type==='ssh')a.connection.sshHost='fixture';
 Object.assign(s.data.workshops.find(w=>w.id===a.workshopId),a.connection);
 s.data.projects.push({id:a.projectId,name:'Managed test',workspaceMode:'project',workspaceMigration:{}});
 const pmux=s.pmux;s.pmux=async(agent,...args)=>{
  if(args[0]!=='project-workspace')return pmux(agent,...args);
  f.calls.push(args);
  if(args[1]==='identity')return {version:1,endpointId:type,providers:['codex','claude'],launchProfiles:['claude']};
  if(args[1]==='create')return {state:'ready',workspaceId:'ws-candidate'};
  if(args[1]==='prepare'){const x=JSON.parse(args[2]);return {...x,id:x.slotId,state:'ready',shell:{tabId:'shell-candidate',sessionName:'candidate-shell'}};}
  throw Error('unexpected project operation');
 };return f;
}
