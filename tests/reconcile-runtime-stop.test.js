import test from 'node:test';import assert from 'node:assert/strict';
import {exitedLaunchProcesses,reconcileRuntimeStop} from '../server/reconcile-runtime-stop.mjs';
import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
function fixture(){
 const a={id:'a',projectId:'p',workspaceId:'w',tabId:'tab',sessionName:'session',managedSlot:{id:'s',generation:'g'},inputEnvelope:{hash:'contract'},launchReceipt:{operationId:'r',pid:101,startTicks:'11'},metadataRevision:1,agentModel:{intent:'stop',observation:{}},runtimeUpgrade:{state:'prepared'}};
 const r={id:'r',agentId:'a',runModel:{state:{kind:'ended',outcome:'unconfirmed'}},inputCorrelation:{digest:'body'}};
 const b={workspaceId:'w',slots:{s:{id:'s',agentId:'a',generation:'g',launchId:'r'}}};
 const e={operationId:'r',runId:'r',projectSlot:'s',workspaceId:'w',tabId:'tab',contractHash:'contract',bodyHash:'body',processAbsent:true,processMatches:false,receipt:{workspaceId:'w',tabId:'tab',sessionName:'session',pid:101,startTicks:'11'},stages:{spawned:{pid:102,startTicks:'12'},exit:{stage:'exited',exitCode:0,signal:null}}};
 return {a,r,b,e};
}
test('exact exited launch is bounded to recorded process generations',()=>{const f=fixture();assert.deepEqual(exitedLaunchProcesses(f.a,f.r,f.b,f.e),[{pid:101,start:'11'},{pid:102,start:'12'}]);});
test('incomplete, live, foreign or unsuccessful launch evidence is refused',()=>{
 const changes=[f=>f.e.processAbsent=false,f=>f.e.processMatches=true,f=>delete f.e.stages.exit,f=>f.e.stages.exit.exitCode=1,f=>f.e.stages.exit.signal='SIGTERM',f=>f.e.receipt.pid++,f=>f.e.receipt.startTicks='other',f=>f.e.receipt.sessionName='other',f=>f.e.bodyHash='other',f=>f.e.contractHash='other',f=>f.e.projectSlot='other',f=>f.b.slots.s.agentId='other',f=>f.b.slots.s.generation='other',f=>f.r.runModel.state.kind='running',f=>delete f.e.stages.spawned];
 for(const change of changes){const f=fixture();change(f);assert.throws(()=>exitedLaunchProcesses(f.a,f.r,f.b,f.e));}
});
for(const natural of [false,true])test('formal reconciliation records absence, preserves history without signals; natural='+natural,async()=>{
 const f=fixture(),calls=[],before=structuredClone(f.r);
 if(natural)f.a.agentModel={intent:null,observation:{connected:true,process:'absent',activity:'unknown'}};
 const d={data:{runs:[f.r]},locked:async(_,fn)=>fn(),agent:()=>f.a,writableAgent:a=>a,project:()=>({id:'p',workspaceOwner:'v'}),persist:async fn=>fn(),save:async()=>{},pmux:async(_a,cmd,action)=>{calls.push([cmd,action]);if(action==='get')return f.b;if(action==='initial-status')return f.e;if(action==='list')return {tabs:[]};if(action==='release-shell')return {};throw Error('unexpected mutation');},execute:async(_a,args)=>{assert.equal(args[0],'python3');assert(!args[2].includes('os.kill'));return JSON.stringify({absent:true,checked:2});}};
 const x={operationId:'reconcile-one',revision:1};const result=await reconcileRuntimeStop(d,'a',x);assert.equal(result.state,'stopped');assert(stoppedRuntimeEvidence(f.a));assert.deepEqual(f.r,before);
 const n=calls.length;assert.deepEqual(await reconcileRuntimeStop(d,'a',x),result);assert.equal(calls.length,n);
 if(natural){f.a.managedSlot.generation='different';assert.equal(stoppedRuntimeEvidence(f.a),false);}
});
