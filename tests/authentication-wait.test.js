import test from 'node:test';import assert from 'node:assert/strict';
import {agentControls,applyExecutionObservation} from '../server/agent-lifecycle.mjs';
import {observeAuthentication} from '../server/authentication-observation.mjs';
import {agentStatus,activeTerminalLink} from '../src/agent-status.js';
const fixture=()=>{
 const a={id:'a',provider:'claude',workspaceId:'new-w',tabId:'new-t',sessionName:'pane',agentModel:{id:'a',intent:null,observation:null}};
 const s={alive:true,cliState:'idle',agentSessionId:'s'},snap={available:true,sessionId:'s',inputs:[],turns:[{id:'t',state:'failed',error:'authentication_failed'}]};
 applyExecutionObservation(a,snap,s);return {a,s,snap};
};
test('current native auth failure blocks send/queue and renders yellow login wait without rewriting native state',async()=>{
 const {a,s,snap}=fixture(),history=JSON.stringify(snap);
 a.authenticationObservation=await observeAuthentication({execute:async()=>'{"available":true,"loggedIn":false}'},a,snap,s);
 const controls=agentControls(a);assert.equal(controls.state,'idle');assert.equal(controls.authenticationRequired,true);assert.equal(controls.canSend,false);assert.equal(controls.canQueue,false);assert.equal(controls.canSteer,false);
 assert.equal(agentStatus({...a,...controls}).state,'login_required');assert.equal(JSON.stringify(snap),history);
});
test('verified metadata recovery permits a new diagnostic, preserving failed history; later native success displays completion',()=>{
 const {a,s,snap}=fixture();a.authenticationObservation={sessionId:'s',turnId:'t',available:true,loggedIn:true,at:Date.now()};
 assert.equal(agentControls(a).canSend,true);assert.equal(agentControls(a).authenticationRecovered,true);assert.equal(snap.turns[0].state,'failed');
 const newer={...snap,turns:[...snap.turns,{id:'new',state:'completed'}]};applyExecutionObservation(a,newer,s);assert.equal(agentControls(a).authenticationRequired,undefined);
});
test('unknown/session mismatch/other failures are not relabelled login wait; stale metadata cannot unblock',()=>{
 const {a,s,snap}=fixture();a.authenticationObservation={sessionId:'other',turnId:'t',available:true,loggedIn:true,at:Date.now()};assert.equal(agentControls(a).canSend,false);
 a.authenticationObservation={sessionId:'s',turnId:'t',available:true,loggedIn:true,at:0};assert.equal(agentControls(a).canSend,false);
 applyExecutionObservation(a,{available:false,turns:[],inputs:[],reason:'session-unavailable'},{alive:true,cliState:'idle',agentSessionId:null});assert.equal(agentControls(a).authenticationRequired,undefined);assert.equal(agentStatus({...a,...agentControls(a)}).state,'unknown');
 const b=fixture();b.snap.turns[0].error='other_error';applyExecutionObservation(b.a,b.snap,b.s);assert.equal(agentControls(b.a).authenticationRequired,undefined);
});
test('terminal link retains configured host but always targets current registration; unknown target is not invented',()=>{
 assert.equal(activeTerminalLink({workspaceId:'new-w',tabId:'new-t',terminalUrl:'https://remote.example:8022/?workspace=old&tab=old'}),'https://remote.example:8022/?workspace=new-w&tab=new-t');
 assert.equal(activeTerminalLink({terminalUrl:'https://remote.example'}),null);assert.equal(activeTerminalLink({workspaceId:'w',tabId:'t',terminalUrl:'javascript:alert(1)'}),null);
});

test('formal dispatch remains unsent on auth failure and sends one new input after verified login metadata',async t=>{
 const {fixture}=await import('./inbox-fixture.js');const {authenticationStatusScript}=await import('../server/authentication-observation.mjs');const f=await fixture(t),s=f.service,a=f.agents[0];a.provider='claude';
 const native=f.runtimes.get(a.id);native.turns=[{id:'authentication-error',state:'failed',error:'authentication_failed'}];let loggedIn=false;const execute=s.execute.bind(s);
 s.execute=async(agent,args)=>args[2]===authenticationStatusScript?JSON.stringify({available:true,loggedIn}):execute(agent,args);
 await s.observe(a);assert.equal(agentControls(a).canSend,false);
 const r=await s.send(a.id,{requestId:'login-wait-test',instruction:'Harmless diagnostic only'});assert.equal(f.sent.length,0);assert.equal(r.runModel.state.kind,'queued');
 loggedIn=true;a.authenticationObservation.at=0;await s.tick();assert.equal(f.sent.length,1);assert.equal(r.runModel.state.kind,'sent');assert.equal(native.turns[0].state,'failed');
});

test('ready-for-review native terminal uses read-only auth recovery probe; busy state does not',async()=>{
 const {a,s,snap}=fixture();let calls=0;const d={execute:async()=>{calls++;return '{"available":true,"loggedIn":false}';}};
 const observed=await observeAuthentication(d,a,snap,{...s,cliState:'ready-for-review'});assert.equal(observed.available,true);assert.equal(observed.loggedIn,false);assert.equal(calls,1);
 assert.equal(await observeAuthentication(d,a,snap,{...s,cliState:'busy'}),null);assert.equal(calls,1);
});
