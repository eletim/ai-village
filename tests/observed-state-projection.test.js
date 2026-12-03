import test from 'node:test';
import assert from 'node:assert/strict';
import {bindAgent,applyExecutionObservation,currentExecution,agentControls,projectControls} from '../server/agent-lifecycle.mjs';
import {projectAgent,apiValue} from '../server/state-projection.mjs';
import {executionVerdict} from '../server/self-check.mjs';
import {continuationBoundary} from '../server/purpose-continuation.mjs';
import {durableFingerprint} from '../server/direct-store.mjs';
import {purposeFixture} from './purpose-fixture.js';
const fixture=()=>{
 const a=bindAgent({id:'a',provider:'codex',workspaceId:'w',tabId:'tab',sessionName:'owned'}),host={ready:true,generation:1};
 const snapshot={available:true,sessionId:'s',cursor:10,turns:[{id:'t',state:'completed',completionOffset:10}],inputs:[]},status={alive:true,agentSessionId:'s',cliState:'busy'};
 applyExecutionObservation(a,snapshot,status,{host});return {a,host,snapshot,status};
};
const run={runModel:{phase:'work',state:{kind:'ended',outcome:'failed',reason:'dispatch-blocked'},facts:[{type:'dispatch-blocked',at:1,reason:'rejected'}]}};
// A failed dispatch with no transport fact has a before-dispatch continuation basis.
for(const [name,alter] of [
 ['offline',f=>f.host.ready=false],['closed connection',f=>f.host.closed=true],['generation',f=>f.host.generation++],['HTTP observer generation',f=>f.host.observationGeneration='new'],
 ['workspace',f=>f.a.workspaceId='other'],['tab',f=>f.a.tabId='other'],['session owner',f=>f.a.sessionName='other'],
 ['observed time',f=>f.a.lastCheckedAt=new Date(1).toISOString()],
 ['new status',f=>f.a.runtime={...f.status,agentSessionId:'new'}],
 ['serialized proof',f=>f.a.executionObservation=JSON.parse(JSON.stringify(f.a.executionObservation))]
])test('one invalidated observation rejects UI, steering, continuation and diagnostic: '+name,()=>{
 const f=fixture();assert.equal(agentControls(f.a).canSend,true);assert.equal(continuationBoundary(run,f.snapshot,f.status,f.a),true);alter(f);
 assert.equal(currentExecution(f.a),null);assert.equal(agentControls(f.a).canSend,false);assert.equal(projectAgent(f.a).canSend,false);assert.equal(apiValue(f.a).canSend,false);
 projectControls(f.a,[]);assert.equal(agentControls(f.a).canSteer,false);
 assert.equal(continuationBoundary(run,f.snapshot,f.status,f.a),false);
 assert.equal(executionVerdict(f.a,f.host,true).state,'unconfirmed');
});
test('same read projects activity, terminal and permission separately; old snapshot cannot authorize',()=>{
 const f=fixture();const p=currentExecution(f.a);assert.equal(p.terminal,true);assert.equal(p.ready,true);assert.equal(p.staleBusy,true);
 assert.equal(projectAgent(f.a).activityState,'idle');assert.equal(executionVerdict(f.a,f.host,true).state,'abnormal');
 assert.equal(continuationBoundary(run,undefined,undefined,f.a),false);
 const next={...f.snapshot};applyExecutionObservation(f.a,next,{...f.status,permissionRequest:{}},{host:f.host});
 assert.equal(currentExecution(f.a).terminal,true);assert.equal(currentExecution(f.a).ready,false);assert.equal(projectAgent(f.a).activityState,'waiting_input');
 assert.equal(currentExecution(f.a,{snapshot:f.snapshot,status:f.status}),null);
 const saved=durableFingerprint({agents:[f.a],runs:[]});f.a.executionObservation.at++;assert.equal(durableFingerprint({agents:[f.a],runs:[]}),saved);f.a.executionObservation.at--;
 assert.doesNotThrow(()=>JSON.stringify(apiValue(f.a)));assert.equal(JSON.stringify(apiValue(f.a)).includes('source'),false);
});
for(const [name,change] of [['partial',s=>s.incompleteTail=true],['more',s=>s.more=true],['new input',s=>s.inputs.push({id:'new',offset:11})],['new turn',s=>s.turns.push({id:'new',state:'running',offset:11})],['session mismatch',s=>s.sessionId='new']])test('updated evidence denies send and continuation: '+name,()=>{
 const f=fixture();assert.equal(continuationBoundary(run,f.snapshot,f.status,f.a),true);change(f.snapshot);applyExecutionObservation(f.a,f.snapshot,f.status,{host:f.host});
 assert.equal(agentControls(f.a).canSend,false);assert.equal(currentExecution(f.a).ready,false);assert.equal(continuationBoundary(run,f.snapshot,f.status,f.a),false);
});
test('observe rejects a connection generation changed during native read without updating run receipt',async t=>{
 const {f,human}=await purposeFixture(t),d=f.service,a=d.agent(human.agentId),host={ready:true,generation:1},runtime=d.runtime.bind(d),pmux=d.pmux.bind(d);
 d.monitor={hosts:new Map([['local',host]]),update(){},close(){},execute:(a,args)=>d.execute(a,args)};d.observationPmux=(a,...args)=>pmux(a,...args);
 d.runtime=async(a,s)=>{const value=await runtime(a,s);host.generation++;return value;};
 const before=JSON.stringify(human.runModel);const result=await d.observe(a);
 assert.equal(result.available,false);assert.equal(agentControls(a).canSend,false);assert.equal(JSON.stringify(human.runModel),before);
 d.monitor=null;
});

test('public projected DTO retains controls after clone and runtime elision without authorizing stale evidence',()=>{
 const f=fixture(),projected=structuredClone(projectAgent(f.a));delete projected.runtime;delete projected.sessionName;
 const wire=apiValue(projected);assert.equal(wire.activityState,'idle');assert.equal(wire.canSend,true);
 assert.equal(currentExecution(projected),null);assert.equal(continuationBoundary(run,f.snapshot,f.status,projected),false);
 f.a.executionObservation=JSON.parse(JSON.stringify(f.a.executionObservation));assert.equal(apiValue(f.a).canSend,false);
});

test('cached presentation and lazy workspace serialize current controls and one observation time',async t=>{
 const {f}=await purposeFixture(t),a=f.agents[2],host={ready:true,generation:1};
 const snapshot={available:true,sessionId:'public',cursor:10,turns:[{id:'done',state:'completed',completionOffset:10}],inputs:[]};
 applyExecutionObservation(a,snapshot,{alive:true,agentSessionId:'public',cliState:'busy'},{host});
 const {workspaceSnapshot}=await import('../server/conversation-pages.mjs');
 const read=()=>apiValue(workspaceSnapshot(f.service.presentation(),{},[],{lazyBodies:true})).agents.find(x=>x.id===a.id);
 const updated=await f.service.updateAgent(a.id,{revision:a.metadataRevision||0,name:a.name+' updated'});assert.equal(apiValue(updated).activityState,'idle');
 let v=read();assert.equal(v.activityState,'idle');assert.equal(v.executionObservation.staleBusy,true);assert.equal(Date.parse(v.lastCheckedAt),v.executionObservation.at);
 applyExecutionObservation(a,snapshot,{alive:true,agentSessionId:'public',permissionRequest:{}},{host});
 v=read();assert.equal(v.activityState,'waiting_input');assert.equal(v.canSend,false);assert.equal(v.executionObservation.ready,false);assert.equal(Date.parse(v.lastCheckedAt),v.executionObservation.at);
 host.closed=true;v=read();assert.equal(v.activityState,'unknown');assert.equal(v.canSend,false);
});

for(const [name,invalidate] of [['current',()=>{}],['offline',f=>f.host.ready=false],['new generation',f=>f.host.generation++],['serialized',f=>f.a.executionObservation=structuredClone(f.a.executionObservation)]])test('conversation card uses the same current observation before DTO clone: '+name,async()=>{
 const {humanProjection}=await import('../server/report-view.mjs');const {conversationControl}=await import('../server/conversation-status.mjs');
 const f=fixture();Object.assign(f.a,{location:'mayor',projectId:'p',inputEnvelope:{mode:'startup-v2'}});invalidate(f);
 const source=conversationControl(f.a),view=humanProjection({agents:[f.a],runs:[],requests:[],projects:[{id:'p'}],conversations:[]}).agents[0];
 assert.equal(source.code,name==='current'?'ready':'unknown');assert.deepEqual(view.conversationControl,source);
 assert.equal(view.canSend,name==='current');assert.equal(currentExecution(view),null);
});

test('public Agent read detaches capability references and refreshes conversation controls with the same evidence',async()=>{
 const {publicAgentState}=await import('../server/agent-presentation.mjs'),f=fixture();Object.assign(f.a,{location:'mayor',projectId:'p',inputEnvelope:{mode:'startup-v2'}});
 const wire={...structuredClone(f.a),...publicAgentState(f.a)};
 assert.equal(wire.conversationControl.code,'ready');assert.equal(wire.canSend,true);assert.equal(currentExecution(wire),null);
 wire.runtime.agentSessionId='changed';wire.executionObservation.ready=false;assert.equal(currentExecution(f.a).ready,true);assert.equal(f.a.runtime.agentSessionId,'s');
 assert.equal(currentExecution(JSON.parse(JSON.stringify(wire))),null);
 f.host.closed=true;const offline=publicAgentState(f.a);assert.equal(offline.conversationControl.code,'unknown');assert.equal(offline.canSend,false);
});

test('undetected observer change expires in common reader and fresh read restores normal control',()=>{
 const f=fixture(),at=f.a.executionObservation.at;
 assert.equal(currentExecution(f.a,{now:at+300000})?.ready,true);
 assert.equal(currentExecution(f.a,{now:at+300001}),null);
 f.a.executionObservation.at=Date.now()-300001;f.a.lastCheckedAt=new Date(f.a.executionObservation.at).toISOString();
 assert.equal(agentControls(f.a).canSend,false);
 applyExecutionObservation(f.a,f.snapshot,f.status,{host:f.host});assert.equal(agentControls(f.a).canSend,true);
});
test('HTTP observer generation changes during native read reject old evidence and preserve receipts',async t=>{
 const {f,human}=await purposeFixture(t),d=f.service,a=d.agent(human.agentId),host={ready:true,generation:1,observationGeneration:1},runtime=d.runtime.bind(d),pmux=d.pmux.bind(d);
 d.monitor={hosts:new Map([['local',host]]),update(){},close(){},execute:(a,args)=>d.execute(a,args)};d.observationPmux=(a,...args)=>pmux(a,...args);
 d.runtime=async(a,s)=>{const result=await runtime(a,s);host.observationGeneration++;return result;};
 const before=JSON.stringify(human.runModel);const result=await d.observe(a);
 assert.equal(result.available,false);assert.equal(agentControls(a).canSend,false);assert.equal(JSON.stringify(human.runModel),before);d.monitor=null;
});
test('dispatch reobserves even an unexpired ready view and never sends after observer failure',async t=>{
 const {fixture:inbox}=await import('./inbox-fixture.js'),{randomUUID}=await import('node:crypto');
 const f=await inbox(t),d=f.service,a=f.agents[0],project=await d.putProject({requestId:randomUUID(),name:'Fresh gate'});a.projectId=project.id;await d.observe(a);assert.equal(agentControls(a).canSend,true);
 f.offline(true);
 await d.send(a.id,{mode:'conversation',requestId:randomUUID(),instruction:'isolated fresh gate'});
 assert.equal(f.sent.length,0);assert.equal(agentControls(a).canSend,false);
});
test('HTTP invalidation followed by session-null observation keeps legacy CLI unknown and normal peer ready',()=>{
 const legacy=fixture(),normal=fixture();legacy.host.observationGeneration='updated';assert.equal(agentControls(legacy.a).canSend,false);
 applyExecutionObservation(legacy.a,{available:false,reason:'agent-session-id-unavailable',inputs:[],turns:[]},{alive:true,agentSessionId:null,cliState:'idle'},{host:legacy.host});
 assert.equal(agentControls(legacy.a).canSend,false);assert.equal(agentControls(legacy.a).activityState,'unknown');
 assert.equal(agentControls(normal.a).canSend,true);assert.equal(currentExecution(normal.a).sessionId,'s');
});
