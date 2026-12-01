import test from 'node:test';
import assert from 'node:assert/strict';
import {executionBoundary,terminalBoundary} from '../server/runtime-events.mjs';
import {runtimeObservation} from '../server/agent-lifecycle.mjs';
import {continuationBoundary} from '../server/purpose-continuation.mjs';
const snapshot=()=>({available:true,sessionId:'s',inputs:[{id:'i',turnId:'t',offset:1}],turns:[{id:'t',state:'completed',offset:1,completionOffset:2}]});
const status=()=>({alive:true,agentSessionId:'s',cliState:'busy'});
const run=()=>({runModel:{phase:'work',state:{kind:'ended',reason:'prelaunch-rejected'},facts:[{type:'prelaunch-rejected'}]}});
const rows=[
 ['terminal stale hook',s=>s,t=>t,{},[true,'idle',true]],
 ['failed terminal',s=>({...s,turns:[{...s.turns[0],state:'failed'}]}),t=>t,{},[true,'idle',true]],
 ['interrupted terminal',s=>({...s,turns:[{...s.turns[0],state:'interrupted'}]}),t=>t,{},[true,'idle',true]],
 ['new running turn with idle hook',s=>({...s,turns:[...s.turns,{id:'next',state:'running',offset:3}]}),t=>({...t,cliState:'idle'}),{},[false,'running',false]],
 ['new input',s=>({...s,inputs:[...s.inputs,{id:'next',offset:3}]}),t=>({...t,cliState:'idle'}),{},[false,'unknown',false]],
 ['permission after terminal',s=>s,t=>({...t,permissionRequest:{}}),{},[true,'input-needed',false]],
 ['permission state without payload',s=>s,t=>({...t,cliState:'waiting-for-permission'}),{},[true,'input-needed',false]],
 ['partial',s=>({...s,incompleteTail:true}),t=>t,{},[false,'unknown',false]],
 ['more',s=>({...s,more:true}),t=>t,{},[false,'unknown',false]],
 ['session mismatch',s=>({...s,sessionId:'other'}),t=>t,{},[false,'unknown',false]],
 ['missing native',s=>({...s,available:false}),t=>t,{},[false,'unknown',false]],
 ['unknown process',s=>s,t=>({...t,cliState:'unknown'}),{},[true,'unknown',false]],
 ['process absent',s=>s,t=>({...t,alive:false}),{},[false,'unknown',false]],
 ['initial empty session',s=>({...s,turns:[],inputs:[]}),t=>({...t,cliState:'idle'}),{},[false,'idle',true]],
 ['fresh Claude cannot excuse foreign session',s=>({...s,available:false,sessionId:'foreign'}),t=>({...t,cliState:'idle'}),{freshClaude:true},[false,'unknown',false]],
 ['fresh Claude unrecorded observation',s=>({...s,available:false,sessionId:null,turns:[],inputs:[]}),t=>({...t,agentSessionId:null,cliState:'idle'}),{freshClaude:true},[false,'idle',false]],
];
for(const [name,change,changeStatus,options,[terminal,activity,ready]] of rows)test('shared current evidence: '+name,()=>{
 const s=change(snapshot()),t=changeStatus(status()),e=executionBoundary(s,t,options);
 assert.equal(e.terminal,terminal);assert.equal(e.activity,activity);assert.equal(e.ready,ready);
 assert.equal(runtimeObservation(e).activity,activity);assert.equal(terminalBoundary(s,t),terminal);
 // A pre-dispatch refusal has no run input to correlate; it still must use
 // the exact same current readiness, not a raw idle hook or separate predicate.
 assert.equal(continuationBoundary(run(),s,t),ready&&(terminal||s.turns.length===0));
});
