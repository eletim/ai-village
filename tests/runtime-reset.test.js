import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {DatabaseSync} from 'node:sqlite';import {resetPlan,prepareReset,advanceReset,resumeReset,resetHeld} from '../server/runtime-reset.mjs';
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'reset-fixture-')),db=new DatabaseSync(join(dir,'village.sqlite'));db.exec('CREATE TABLE data(id TEXT)');t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
 const a={id:'agent-0001',projectId:'project-0001',provider:'codex',location:'mayor',connection:{connectionType:'local'},cwd:'/tmp',workshopId:'local',workspaceId:'ws-old',tabId:'old-tab',sessionName:'old-session',metadataRevision:0};
 const p={id:a.projectId,revision:0,workspaceMode:'project',workspaceOwner:'owner-old',workspaceBindings:[{endpointId:'endpoint-old',workspaceId:'ws-old'}]};
 const d={dir,store:{db},data:{agents:[a],projects:[p],requests:[],runs:[]},save:async()=>{},persist:async f=>f(),locked:async(_key,f)=>f(),agent:()=>a,project:()=>p,stops:0,adopts:0,stop:async()=>{d.stops++;a.agentModel={intent:'stop',observation:{connected:true,process:'absent'}};a.terminatedAt=new Date().toISOString();a.ownedProcesses=[{pid:12345,start:'42'}];a.processVerification={remainingOwned:0,trackedProcesses:1};},prepareRuntime:async()=>{a.metadataRevision++;},adoptRuntime:async(_id,x)=>{d.adopts++;const rec={operationId:x.operationId,newRuntime:{workspaceId:'ws-new',managedSlot:{id:'new-slot'}}};a.workspaceId='ws-new';a.managedSlot=rec.newRuntime.managedSlot;(a.runtimeMigrations||=[]).push(rec);return rec;}};return{d,a,p};}
const prep=d=>prepareReset(d,{operationId:'operation-reset-0001',planHash:resetPlan(d).planHash,reason:'explicit isolated reset'});
test('inventory lists work/waits/unknowns without alteration and rejects active execution',async t=>{const{d}=await fixture(t);d.data.runs=[{id:'run',agentId:'agent-0001',runModel:{state:{kind:'unconfirmed'},facts:[]}}];const before=JSON.stringify(d.data);assert.equal(resetPlan(d).blockers[0].code,'execution-boundary-required');await assert.rejects(prep(d),/blocked/);assert.equal(JSON.stringify(d.data),before);assert.equal(d.stops,0);});
test('backup/fence precede external stop; identities retained, old workspace archived; explicit resume only',async t=>{const{d,a,p}=await fixture(t);const op=await prep(d);assert.ok((await readFile(op.backup)).length);assert.equal(d.stops,0);assert.equal(resetHeld(d,a.id),true);const r=await advanceReset(d,op.id);assert.equal(r.state,'prepared');assert.equal(a.id,'agent-0001');assert.equal(a.workspaceId,'ws-new');assert.notEqual(p.workspaceOwner,'owner-old');assert.equal(p.workspaceResetHistory[0].owner,'owner-old');assert.equal(resetHeld(d,a.id),true);await resumeReset(d,op.id);assert.equal(resetHeld(d,a.id),false);await advanceReset(d,op.id);await resumeReset(d,op.id);assert.equal(d.stops,1);assert.equal(d.adopts,1);});
test('lost stop proof remains blocked and never blindly stops twice',async t=>{const{d}=await fixture(t);d.stop=async()=>{d.stops++;throw Error('lost stop response');};const o=await prep(d);assert.equal((await advanceReset(d,o.id)).state,'blocked');assert.match((await advanceReset(d,o.id)).error,/Previous stop unresolved/);assert.equal(d.stops,1);assert.equal(d.adopts,0);});
test('response loss after persisted adoption recovers the same receipt without another creation',async t=>{const{d}=await fixture(t);const adopt=d.adoptRuntime;d.adoptRuntime=async(...args)=>{await adopt(...args);throw Error('response lost');};const o=await prep(d);assert.equal((await advanceReset(d,o.id)).state,'blocked');assert.equal((await advanceReset(d,o.id)).state,'prepared');assert.equal(d.adopts,1);});
test('unknown adoption stays fenced, no second creation',async t=>{const{d}=await fixture(t);d.adoptRuntime=async()=>{d.adopts++;return{state:'unknown'};};const o=await prep(d);assert.equal((await advanceReset(d,o.id)).state,'blocked');await advanceReset(d,o.id);assert.equal(d.adopts,1);await assert.rejects(resumeReset(d,o.id));});
test('stale inventory and changed registration reject before effect',async t=>{const{d,a}=await fixture(t);const h=resetPlan(d).planHash;a.cwd='/other';await assert.rejects(prepareReset(d,{operationId:'reset-stale-0001',planHash:h,reason:'test'}),/changed/);const o=await prep(d);a.cwd='/changed';assert.equal((await advanceReset(d,o.id)).state,'blocked');assert.equal(d.stops,0);});

test('legacy nodes without inbox remain listed, quarantined history blocks reset',async t=>{const{d}=await fixture(t);d.data.requests=[{id:'legacy',requestGraph:{nodes:[{id:'old',assignee:'agent-0001',state:{kind:'completed'}}]},integrity:{reason:'unverified'}}];const p=resetPlan(d);assert.equal(p.works.length,1);assert.deepEqual(p.works[0].pendingInputs,[]);assert.equal(p.blockers[0].code,'quarantined-history');await assert.rejects(prep(d),/blocked/);});
test('reset fence rechecked at final dispatch commit after asynchronous observation',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t,{workContract:6});const d=f.service,a=f.agents[0],observe=d.observe.bind(d);let fenced=false;
 d.observe=async(...args)=>{const r=await observe(...args);if(!fenced){fenced=true;d.data.runtimeResets=[{id:'race-reset',state:'held',members:[{id:a.id}]}];}return r;};
 const r=await d.flow.start(a.id,{requestId:'fence-final-commit-test',instruction:'must remain unsent'});await d.tick();assert.equal(r.runModel.state.kind,'queued');assert.equal(r.runModel.facts.length,0);assert.equal(r.dispatchAttemptedAt,undefined);
});

test('oversized operation rejects before backup or stop; membership change blocks release',async t=>{const{d}=await fixture(t);await assert.rejects(prepareReset(d,{operationId:'x'.repeat(56),planHash:resetPlan(d).planHash,reason:'test'}),/8-55/);assert.equal(d.stops,0);const o=await prep(d);await advanceReset(d,o.id);d.data.agents.push({id:'new-agent'});await assert.rejects(resumeReset(d,o.id),/membership changed/);assert.equal(resetHeld(d,'agent-0001'),true);});

async function workFixture(t){const {fixture}=await import('./inbox-fixture.js');const f=await fixture(t,{workContract:6});for(const a of f.agents)a.projectId='reset-project';f.service.data.projects.push({id:'reset-project',workspaceMode:'project',workspaceOwner:'owner',workspaceBindings:[],workspaceMigration:{state:'prepared'}});return f;}
test('default refuses open requests with reasons and no state or backup side effect',async t=>{
 const f=await workFixture(t),d=f.service;f.offline(true);await d.flow.start(f.agents[0].id,{requestId:'reset-open-request',instruction:'pending'});const before=JSON.stringify(d.data);
 await assert.rejects(prep(d),/open-work/);assert.equal(JSON.stringify(d.data),before);const {access}=await import('node:fs/promises');await assert.rejects(access(join(d.dir,'runtime-reset')));
});
test('explicit force records withdrawal, cancels only unsent, preserves unknown facts and input',async t=>{
 const f=await workFixture(t),d=f.service;d.projectGuides.get=async()=>({available:true,content:'isolated test policy',hash:'test'});const r=await d.flow.start(f.agents[0].id,{requestId:'reset-unknown-request',instruction:'unknown'});await f.submit(r);const {changeRun}=await import('../server/run-lifecycle.mjs');changeRun(r,{type:'lost',actor:'program',at:Date.now(),reason:'response-ownership-unconfirmed'});
 f.offline(true);const queued=await d.flow.start(f.agents[1].id,{requestId:'reset-queued-request',instruction:'never sent'});const prior=JSON.stringify(r.runModel);const inbox=structuredClone(d.flow.root(r.humanRequestId).requestGraph.nodes[0].inbox);
 const o=await prepareReset(d,{operationId:'reset-force-test-0001',planHash:resetPlan(d).planHash,reason:'isolated authorized force',force:true});assert.equal(o.aborted.length,2);assert.equal(r.runModel.state.kind,'unconfirmed');assert.equal(JSON.stringify(r.runModel),prior);assert.equal(queued.runModel.state.kind,'cancelled');
 const q=d.flow.root(r.humanRequestId);assert.equal(q.runtimeReset.operationId,o.id);const count=d.data.runs.length;assert.equal(d.conversations.settle({...q,conversationId:'not-needed-after-reset'}),false);assert.equal(d.data.runs.length,count);const w=q.requestGraph.nodes[0];assert.equal(w.state.kind,'withdrawn');assert.match(w.state.reason,/再初期化で打ち切り/);assert.deepEqual(w.inbox,inbox);assert.equal(resetHeld(d,r.agentId),true);
 const {endedProjectHistory}=await import('../server/project-migration.mjs');const a=d.agent(r.agentId);await assert.rejects(async()=>endedProjectHistory(d.data,a),/追跡中/);
 const m=o.members.find(m=>m.id===a.id),stored=d.data.runtimeResets[0].members.find(m=>m.id===a.id);Object.assign(a,{agentModel:{intent:'stop',observation:{connected:true,process:'absent'}},terminatedAt:new Date().toISOString(),ownedProcesses:[{pid:123,start:'42'}],processVerification:{remainingOwned:0,trackedProcesses:1}});stored.stage='stopped';stored.stopProof={verified:true};assert.ok(endedProjectHistory(d.data,a).some(x=>x.id===r.id&&x.kind==='unconfirmed'));
});
test('new work after inventory cannot silently continue or be force-withdrawn',async t=>{const {d}=await fixture(t);const o=await prep(d);d.data.requests.push({id:'late',requestGraph:{nodes:[{id:'late-work',state:{kind:'active'}}]}});assert.match((await advanceReset(d,o.id)).error,/New work\/input/);assert.equal(d.stops,0);assert.equal(d.data.requests[0].requestGraph.nodes[0].state.kind,'active');});

// Inject mutations after awaited operations, not just before advance starts.
for(const boundary of ['stop','prepare','adopt','rotation-persist','final-persist'])for(const mutation of ['work','registration','nested-registration','membership'])test(`advance fences ${mutation} arriving during ${boundary}, preserves receipts`,async t=>{
 const {d,a,p}=await fixture(t),second={...structuredClone(a),id:'agent-0002',workspaceId:'ws-second'};d.data.agents.push(second);d.agent=id=>d.data.agents.find(a=>a.id===id);
 d.stop=async id=>{d.stops++;Object.assign(d.agent(id),{agentModel:{intent:'stop',observation:{connected:true,process:'absent'}},terminatedAt:new Date().toISOString(),ownedProcesses:[{pid:12345,start:'42'}],processVerification:{remainingOwned:0,trackedProcesses:1}});};
 d.prepareRuntime=async id=>{d.agent(id).metadataRevision++;};
 d.adoptRuntime=async(id,x)=>{d.adopts++;const a=d.agent(id),rec={operationId:x.operationId,newRuntime:{workspaceId:'new-'+id,managedSlot:{id:'slot-'+id}}};Object.assign(a,rec.newRuntime);(a.runtimeMigrations||=[]).push(rec);return rec;};
 const o=await prepareReset(d,{operationId:'operation-reset-0001',planHash:resetPlan(d).planHash,reason:'force race',force:true});let injected=false;
 const inject=()=>{if(injected)return;injected=true;if(mutation==='work')d.data.requests.push({id:'late',requestGraph:{nodes:[{id:'late-work',state:{kind:'active'},inbox:[{id:'late-input',text:'keep'}]}]}});else if(mutation==='registration')second.cwd='/changed-during-await';else if(mutation==='nested-registration')second.connection.connectionType='ssh';else d.data.agents.push({...structuredClone(second),id:'new-agent'});};
 if(['final-persist','rotation-persist'].includes(boundary)){const persist=d.persist;d.persist=async f=>{if(d.data.runtimeResets[0].members.every(m=>m.stage===(boundary==='final-persist'?'adopted':'stopped')))inject();return persist(f);};}
 else{const key={stop:'stop',prepare:'prepareRuntime',adopt:'adoptRuntime'}[boundary],original=d[key];d[key]=async(...args)=>{const result=await original(...args);inject();return result;};}
 const result=await advanceReset(d,o.id);assert.equal(injected,true);assert.equal(result.state,'blocked');assert.match(result.error,/New work\/input|registration changed|membership changed/);
 if(boundary==='stop'){assert.equal(d.stops,1);assert.equal(d.adopts,0);assert.equal(p.workspaceOwner,'owner-old');assert.equal(result.members[0].stage,'stopped');assert.ok(result.members[0].stopProof);}
 if(boundary==='prepare')assert.equal(d.adopts,0);
 if(boundary==='rotation-persist'){assert.equal(d.adopts,0);assert.equal(p.workspaceOwner,'owner-old');}
 if(boundary==='adopt'){assert.equal(d.adopts,1);assert.equal(result.members[0].stage,'adopted');assert.ok(result.members[0].newRuntime);}
 if(mutation==='work')assert.deepEqual(d.data.requests[0].requestGraph.nodes[0],{id:'late-work',state:{kind:'active'},inbox:[{id:'late-input',text:'keep'}]});
 const counts=[d.stops,d.adopts];assert.equal((await advanceReset(d,o.id)).state,'blocked');assert.deepEqual([d.stops,d.adopts],counts);
});

test('fresh start retires unknown remote runtimes, preserves history and never retries stop',async t=>{
 const {d,a,p}=await fixture(t);p.workspaceMode='legacy';delete a.tabId;let calls=0;d.stop=async()=>{calls++;throw Error('remote unreachable');};
 const x={operationId:'fresh-reset-0001',planHash:resetPlan(d).planHash,reason:'explicit fresh start',force:true,freshStart:true};
 const o=await prepareReset(d,x);assert.equal(a.runtimeRetiredTo,'fresh-start:'+o.id);assert.equal(a.terminatedAt,undefined);
 const r=await advanceReset(d,o.id);assert.equal(r.state,'prepared');assert.equal(r.members[0].stopAttempt.status,'unconfirmed');assert.equal(r.members[0].residualCandidate,true);assert.equal(p.workspaceBindings.length,0);assert.equal(d.adopts,0);
 await advanceReset(d,o.id);await resumeReset(d,o.id);await advanceReset(d,o.id);await prepareReset(d,x);assert.equal(calls,1);assert.equal(a.terminatedAt,undefined);assert.equal(d.data.agents.length,1);assert.ok((await readFile(o.backup)).length);assert.equal(p.workspaceResetHistory[0].bindings[0].workspaceId,'ws-old');
});
test('fresh start resumed after ambiguous stop never sends a second stop',async t=>{
 const {d}=await fixture(t);const o=await prepareReset(d,{operationId:'fresh-crash-0001',planHash:resetPlan(d).planHash,reason:'test',force:true,freshStart:true});
 d.data.runtimeResets[0].members[0].stage='stopping';d.data.runtimeResets[0].members[0].stopAttempt={status:'attempting'};
 const r=await advanceReset(d,o.id);assert.equal(d.stops,0);assert.equal(r.members[0].stopAttempt.status,'unconfirmed');assert.equal(r.state,'prepared');
});
test('fresh start fences old actor and observation before stop; original input remains',async t=>{
 const f=await workFixture(t),d=f.service;d.projectGuides.get=async()=>({available:true,content:'isolated',hash:'fixture'});const r=await d.flow.start(f.agents[0].id,{requestId:'fresh-old-actor',instruction:'preserve original'});await f.submit(r);
 const before=JSON.stringify(r.runModel),count=f.sent.length;
 const o=await prepareReset(d,{operationId:'fresh-authority-0001',planHash:resetPlan(d).planHash,reason:'fresh',force:true,freshStart:true});
 await assert.rejects(d.flow.actor(d.flow.root(r.humanRequestId),d.flow.work(d.flow.root(r.humanRequestId),r.workId),r.id),/旧ランタイム/);
 assert.equal((await d.observe(f.agents[0])).available,false);await d.tick();assert.equal(f.sent.length,count);assert.equal(JSON.stringify(r.runModel),before);assert.equal(r.instruction,'preserve original');assert.equal(d.flow.root(r.humanRequestId).runtimeReset.operationId,o.id);
});

test('fresh reset records mixed successful and failed stops independently',async t=>{
 const {d,a}=await fixture(t),second={...structuredClone(a),id:'agent-0002'};d.data.agents.push(second);d.agent=id=>d.data.agents.find(a=>a.id===id);
 const stop=d.stop;d.stop=async id=>{if(id===second.id)throw Error('offline');return stop(id);};
 const o=await prepareReset(d,{operationId:'fresh-mixed-0001',planHash:resetPlan(d).planHash,reason:'mixed',force:true,freshStart:true});const r=await advanceReset(d,o.id);
 assert.equal(r.state,'prepared');assert.deepEqual(r.members.map(m=>m.stopAttempt.status),['confirmed','unconfirmed']);assert.deepEqual(r.members.map(m=>m.residualCandidate),[false,true]);assert.equal(second.terminatedAt,undefined);
 const {agentStatus}=await import('../src/agent-status.js');assert.equal(agentStatus(second).label,'管理退役');
});
