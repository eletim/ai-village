import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fixture} from './inbox-fixture.js';
import {verifyAbsentProcessesScript} from '../server/processes.mjs';
import {installInstructionsScript} from '../server/input-envelope.mjs';
import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
import {setup} from './helpers/stopped-generation.mjs';
test('same Agent replacement uses real installer, archives old runtime and preserves work; retry creates nothing',async t=>{
 const {s,a,x,queued,calls,dir,restart}=await setup(t),history=JSON.stringify(s.data.requests),count=s.data.agents.length;
 const receipt=await s.adoptRuntime(a.id,x);
 assert.equal(receipt.agentId,a.id);assert.equal(a.workspaceId,'ws-candidate');assert.equal(a.initialInput.shellTabId,'shell-candidate');assert.equal(a.inputEnvelope.mode,'startup-v2');
 assert.equal(a.agentModel.intent,'start');assert.equal(a.terminatedAt,undefined);assert.equal(receipt.oldRuntime.nativeTurns[0].output,'Keep partial work');
 assert.equal(JSON.stringify(s.data.requests),history);assert.equal(s.data.agents.length,count);assert.equal(queued.runModel.state.kind,'queued');
 assert.match(readFileSync(join(dir,'.purplemux/workspaces/ws-candidate/codex-prompt.md'),'utf8'),/ai-village-instructions/);
 const re=await restart();assert.deepEqual(await re.adoptRuntime(a.id,x),receipt);assert.equal(calls.filter(c=>c[1]==='create').length,1);
});
for(const failure of ['intent','records','remaining','unconfirmed','running','remote','tab','changed proof'])test('same Agent preparation refuses '+failure+' before creation',async t=>{
 const {s,a,x,queued,calls}=await setup(t),old=a.workspaceId;
 if(failure==='intent')a.agentModel.intent=null;
 if(failure==='records')a.ownedProcesses=[];
 if(failure==='remaining')a.processVerification.remainingOwned=1;
 if(failure==='unconfirmed')queued.runModel={...queued.runModel,state:{kind:'ended',outcome:'unconfirmed',reason:'timeout'}};
 if(failure==='running')queued.runModel={...queued.runModel,state:{kind:'running'}};
 if(failure==='remote')a.connection.connectionType='ssh';
 const pmux=s.pmux;s.pmux=async(agent,...args)=>{const r=await pmux(agent,...args);if(args[1]==='list'){if(failure==='tab')r.tabs=[{tabId:a.tabId}];if(failure==='changed proof')a.processVerification.remainingOwned=1;}return r;};
 await assert.rejects(s.adoptRuntime(a.id,x));assert.equal(a.workspaceId,old);assert.equal(calls.filter(c=>c[1]==='create').length,0);
});
for(const failure of ['lost create response','contract failure','provider shell','late old tab'])test('unknown candidate does not re-create: '+failure,async t=>{
 const {s,a,x,calls}=await setup(t),old=a.workspaceId,pmux=s.pmux;let oldReads=0;
 s.pmux=async(agent,...args)=>{const r=await pmux(agent,...args);if(args[1]==='create'&&failure==='lost create response')throw Error('response lost');if(args[1]==='list'&&agent.workspaceId==='ws-candidate'&&failure==='provider shell')r.tabs[0].agentProviderId='codex';if(args[1]==='list'&&agent===a&&++oldReads===4&&failure==='late old tab')r.tabs=[{tabId:a.tabId}];return r;};
 if(failure==='contract failure'){const execute=s.execute;s.execute=async(agent,args)=>args[2]===installInstructionsScript?'{}':execute(agent,args);}
 const result=await s.adoptRuntime(a.id,x);assert.equal(result.state,'unknown');assert.equal(a.workspaceId,old);assert.deepEqual(await s.adoptRuntime(a.id,x),result);assert.equal(calls.filter(c=>c[1]==='create').length,1);
 await assert.rejects(s.adoptRuntime(a.id,{...x,operationId:randomUUID()}));
});
test('read-only process checker refuses real existing PID even with reused start; absent PID succeeds',()=>{
 const run=records=>execFileSync('python3',['-c',verifyAbsentProcessesScript,JSON.stringify(records)],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 const stat=readFileSync('/proc/'+process.pid+'/stat','utf8'),start=stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];
 assert.throws(()=>run([{pid:process.pid,start}]));assert.throws(()=>run([{pid:process.pid,start:'0'}]));
 assert.throws(()=>execFileSync('python3',['-c',"import builtins\ndef denied(*a,**k):raise PermissionError('denied')\nbuiltins.open=denied\n"+verifyAbsentProcessesScript,JSON.stringify([{pid:123,start:'1'}])],{stdio:'pipe'}));assert.equal(JSON.parse(run([{pid:2147483647,start:'1'}])).absent,true);
 assert.throws(()=>run([{pid:process.pid}]));assert.equal(stoppedRuntimeEvidence({}),false);
});


for(const outcome of ['completed','interrupted','failed'])test('replacement then ordinary continuation preserves the work: '+outcome,async t=>{
 const {s,a,x,queued}=await setup(t,outcome),q=s.flow.root(queued.humanRequestId);
 const before=await s.adoptRuntime(a.id,x);assert.equal(before.agentId,a.id);assert.equal(before.closedExecutions.length,1);
 const next=await s.flow.continue({humanRequestId:q.id,workId:queued.workId,revision:q.revision,operationId:randomUUID(),instruction:'Inspect existing effects and continue only the remaining work'},outcome!=='completed');
 assert.equal(next.workId,queued.workId);assert.equal(next.agentId,a.id);assert.equal(next.runModel.retryOf,queued.id);
});

async function claudeSetup(t){
 const f=await setup(t,'completed'),{s,a,queued,dir,x}=f;
 a.provider='claude';a.inputEnvelope={mode:'legacy'};x.preserveClosedHistory=true;
 queued.runModel={...queued.runModel,state:{kind:'ended',outcome:'unconfirmed',reason:'timeout'}};
 writeFileSync(join(dir,'.purplemux/workspaces/ws-candidate/claude-prompt.md'),'# purplemux context\nDedicated Claude shell\n');
 const pmux=s.pmux;
 s.pmux=async(agent,...args)=>{
  if(args[0]==='tab'&&args[1]==='create'){f.calls.push(args);return {tabId:'claude-tab',sessionName:'claude-session'};}
  if(args[1]==='status')return {alive:true,cliState:'idle',agentSessionId:'claude-new-id',lastEvent:{name:'session-start',timestamp:1}};
  return pmux(agent,...args);
 };
 s.runtime=async()=>({sessionId:'claude-new-id',unrecorded:true,inputs:[],turns:[]});
 return f;
}
test('explicit legacy Claude migration preserves unconfirmed records and creates installed contract session once',async t=>{
 const {s,a,x,queued,calls}=await claudeSetup(t),old=JSON.stringify(queued),requests=JSON.stringify(s.data.requests);
 const receipt=await s.adoptRuntime(a.id,x);
 assert.equal(receipt.agentId,a.id);assert.equal(a.tabId,'claude-tab');assert.equal(a.initialInput,undefined);assert.equal(a.inputEnvelope.sessionId,'claude-new-id');
 assert.equal(a.inputEnvelope.contract,5);assert.equal(receipt.preservedHistory.oldRuns[0].outcome,'unconfirmed');
 assert.equal(JSON.stringify(queued),old);assert.equal(JSON.stringify(s.data.requests),requests);
 assert.deepEqual(await s.adoptRuntime(a.id,x),receipt);assert.equal(calls.filter(c=>c[0]==='tab'&&c[1]==='create').length,1);
});
test('unknown Claude launch receipt stays pending without duplicate launch',async t=>{
 const {s,a,x,calls}=await claudeSetup(t),pmux=s.pmux,old=a.workspaceId;
 s.pmux=async(agent,...args)=>{const result=await pmux(agent,...args);if(args[0]==='tab'&&args[1]==='create')throw Error('response lost');return result;};
 const receipt=await s.adoptRuntime(a.id,x);assert.equal(receipt.state,'unknown');assert.equal(a.workspaceId,old);
 assert.deepEqual(await s.adoptRuntime(a.id,x),receipt);assert.equal(calls.filter(c=>c[0]==='tab'&&c[1]==='create').length,1);
});

test('prepared stopped Agent retains the exact queued run before dispatch checks',async t=>{
 const {s,a,queued}=await setup(t);a.runtimeUpgrade={state:'prepared'};
 const before=JSON.stringify(queued.runModel);await s.attemptRun(queued);
 assert.equal(queued.runModel.state.kind,'queued');assert.equal(JSON.stringify(queued.runModel),before);
 assert.equal(queued.dispatchAttemptedAt,undefined);assert.equal(queued.queuedReason,'startup-contract-migration-required');
 a.runtimeUpgrade={state:'unknown',candidate:{id:a.id}};await s.attemptRun(queued);assert.equal(JSON.stringify(queued.runModel),before);
});

test('managed remote exchange repairs contract identity while preserving queued and unconfirmed records',async t=>{
 const {s,a,x,queued}=await setup(t);const stale='another-agent';
 a.connection.connectionType='ssh';a.connection.sshHost='remote';a.connection.baseUrl='http://localhost:9999';Object.assign(s.data.workshops.find(w=>w.id===a.workshopId),a.connection);a.villageConnection={url:'http://127.0.0.1:5173',cliPath:'/tmp/village.mjs',rulesAgentId:stale};
 a.projectId='managed-project';a.runtimeUpgrade={state:'prepared'};
 s.data.projects.push({id:a.projectId,name:'Managed',workspaceMode:'project',workspaceMigration:{}});
 const old={...structuredClone(queued),id:'old-unconfirmed',runModel:{...structuredClone(queued.runModel),id:'old-unconfirmed',state:{kind:'ended',outcome:'unconfirmed',reason:'legacy-unknown'}}};s.data.runs.push(old);
 const saved=JSON.stringify([queued,old]),graph=JSON.stringify(s.data.requests);let contract;
 const pmux=s.pmux;s.pmux=async(agent,...args)=>{
  if(args[0]!=='project-workspace')return pmux(agent,...args);
  const action=args[1];if(action==='identity')return {version:1,endpointId:'endpoint',providers:['codex']};
  if(action==='create')return {state:'ready',workspaceId:'ws-candidate'};
  if(action==='prepare'){contract=JSON.parse(args[2]).contract;return {...JSON.parse(args[2]),id:JSON.parse(args[2]).slotId,state:'ready',shell:{tabId:'shell-candidate',sessionName:'candidate-shell'}};}
  throw Error('unexpected managed operation '+action);
 };
 const receipt=await s.adoptRuntime(a.id,{...x,preserveEndedHistory:true});
 assert.equal(a.runtimeUpgrade.state,'adopted');assert.equal(a.villageConnection.rulesAgentId,a.id);
 assert.equal(receipt.oldRuntime.villageConnection.rulesAgentId,stale);assert.equal(receipt.newRuntime.villageConnection.rulesAgentId,a.id);
 assert.ok(contract.includes(a.id));assert.ok(!contract.includes(stale));
 assert.equal(JSON.stringify([queued,old]),saved);assert.equal(JSON.stringify(s.data.requests),graph);
 assert.equal(receipt.endedProjectHistory.find(r=>r.id===queued.id).kind,'queued');
});
test('prepared continuation queue preserves the previous terminal proof across adoption',async t=>{
 const {s,a,x,queued:previous}=await setup(t,'completed'),q=s.flow.root(previous.humanRequestId);
 const next=await s.flow.continueLocked({humanRequestId:q.id,workId:previous.workId,revision:q.revision,operationId:randomUUID(),instruction:'new remaining work'},false,{purposeContinuation:{human:true,previousRunId:previous.id,revision:q.revision+1}},'human');
 a.runtimeUpgrade={state:'prepared'};const saved=JSON.stringify(next.runModel),receipt=await s.adoptRuntime(a.id,x);
 assert(receipt.closedExecutions.some(e=>e.runId===previous.id));assert.equal(JSON.stringify(next.runModel),saved);
 const {continuationBoundary}=await import('../server/purpose-continuation.mjs');const snapshot=await s.observe(a);
 assert.equal(continuationBoundary(previous,snapshot,a.runtime,a),true);
 previous.runModel.facts[0].at++;assert.equal(continuationBoundary(previous,snapshot,a.runtime,a),false);
});

for(const boundary of ['workspace-create','slot-prepare','adoption-save'])test('reset guard inside managed adoption retains created candidate on '+boundary,async t=>{
 const {s,a,x}=await setup(t,'completed');
 const {resetPlan,assertResetCurrent}=await import('../server/runtime-reset.mjs');
 for(const q of s.data.requests)for(const w of q.requestGraph.nodes)w.state={kind:'withdrawn',reason:'isolated reset fixture'};
 a.projectId='managed-reset-project';a.runtimeUpgrade={state:'prepared'};a.connection.baseUrl='http://localhost:9999';
 s.data.projects.push({id:a.projectId,name:'Reset',workspaceMode:'project',workspaceOwner:'owner-new',workspaceBindings:[],workspaceMigration:{}});
 const members=resetPlan(s).members.map(m=>{const {runtime,revision,...registration}=m;return{id:m.id,registration,stage:'adopting',oldRuntime:runtime};});
 const op={id:'reset-guard-fixture',state:'held',members,oldRunIds:s.data.runs.map(r=>r.id)};s.data.runtimeResets=[op];
 const guard=()=>assertResetCurrent(s,op),pmux=s.pmux,calls=[];let injected=false;
 const inject=()=>{if(injected)return;injected=true;s.data.requests.push({id:'late-guard',requestGraph:{nodes:[{id:'late-work',state:{kind:'active'},inbox:[{id:'keep-input'}]}]}});};
 s.pmux=async(agent,...args)=>{
  if(args[0]!=='project-workspace')return pmux(agent,...args);
  calls.push(args[1]);if(args[1]==='identity')return{version:1,endpointId:'reset-endpoint',providers:['codex']};
  if(args[1]==='create'){if(boundary==='workspace-create')inject();return{state:'ready',workspaceId:'ws-candidate'};}
  if(args[1]==='prepare'){if(boundary==='slot-prepare')inject();const r=JSON.parse(args[2]);return{...r,id:r.slotId,state:'ready',shell:{tabId:'shell-candidate',sessionName:'candidate-shell'}};}
  throw Error('unexpected operation '+args[1]);
 };
 const persist=s.persist.bind(s);s.persist=async fn=>{if(boundary==='adoption-save'&&a.runtimeUpgrade?.candidate?.tabId)inject();return persist(fn);};
 const old=a.workspaceId,result=await s.adoptRuntime(a.id,{...x,preserveEndedHistory:true},undefined,guard);
 assert.equal(injected,true);assert.equal(result.state,'unknown');assert.match(result.error,/New work\/input/);assert.equal(a.workspaceId,old);assert.equal(a.runtimeMigrations?.length||0,0);
 assert.equal(s.project(a.projectId).workspaceBindings[0].workspaceId,'ws-candidate');
 assert.equal(calls.filter(c=>c==='create').length,1);assert.equal(calls.filter(c=>c==='prepare').length,boundary==='workspace-create'?0:1);
 if(boundary!=='workspace-create'){assert.equal(result.candidate.tabId,'shell-candidate');assert.ok(result.candidate.managedSlot);}
 assert.equal(s.data.requests.at(-1).requestGraph.nodes[0].inbox[0].id,'keep-input');
 const count=calls.length;await assert.rejects(s.adoptRuntime(a.id,{...x,preserveEndedHistory:true},undefined,guard),/New work\/input/);assert.equal(calls.length,count);
});
