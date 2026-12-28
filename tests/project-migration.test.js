import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareProjectMigration,verifyLegacyWorkspacesAbsent,endedProjectHistory} from '../server/project-migration.mjs';
import {terminalLink} from '../server/terminal-links.mjs';
function setup(){
 const p={id:'project-legacy',name:'Legacy',revision:2},a={id:'agent-one',projectId:p.id,provider:'codex',cwd:'/tmp',workspaceId:'old-ws',tabId:'old-tab',sessionName:'old-session',connection:{baseUrl:'http://localhost:8022'}};
 const calls=[];let binding=null,lose=false;
 const d={data:{agents:[a]},writableProject:()=>p,agent:()=>a,locked:async(_,f)=>f(),persist:async f=>f(),save:async()=>{},pmux:async(_,cmd,action)=>{calls.push([cmd,action]);if(cmd==='workspaces')return {workspaces:[{id:'old-ws'}]};if(action==='identity')return {version:1,endpointId:'endpoint-1',providers:['codex']};if(action==='get')return binding;if(action==='create'){binding={state:'ready',workspaceId:'new-ws'};if(lose)throw Error('lost receipt');return binding;}throw Error('Unexpected operation');}};
 return {d,p,a,calls,lose:()=>lose=true};
}
test('managed Agent exchange requires explicit preparation and retains unknown ended history',()=>{
 const a={id:'a',projectId:'p',managedSlot:{id:'slot'}},r={id:'r',agentId:'a',runModel:{state:{kind:'ended',outcome:'unconfirmed'}}};
 const data={projects:[{id:'p',workspaceMode:'project'}],runs:[r]},before=structuredClone(r);
 assert.throws(()=>endedProjectHistory(data,a),/明示準備/);
 a.runtimeUpgrade={state:'prepared'};assert.equal(endedProjectHistory(data,a)[0].outcome,'unconfirmed');assert.deepEqual(r,before);
 for(const kind of ['sent','running','queued','unconfirmed']){r.runModel.state.kind=kind;assert.throws(()=>endedProjectHistory(data,a),/追跡中/);}
 r.runModel.state.kind='ended';delete a.managedSlot;assert.throws(()=>endedProjectHistory(data,a),/明示準備/);
});
test('legacy preparation retains the running identity; uncertain workspace receipt is queried',async()=>{
 const f=setup(),before=structuredClone(f.a),x={operationId:'migration-one',revision:2};f.lose();const partial=await prepareProjectMigration(f.d,f.p.id,x);assert.equal(partial.workspaceMigration.state,'unknown');assert.match(partial.workspaceError,/lost receipt/);
 assert.deepEqual(f.a,before);await prepareProjectMigration(f.d,f.p.id,x);assert.equal(f.p.workspaceMigration.state,'prepared');assert.equal(f.p.workspaceMode,'project');assert.deepEqual(f.a,before);assert.equal(f.calls.filter(c=>c[1]==='create').length,1);assert(!f.calls.some(c=>['stop','send','delete'].includes(c[1])));
 await assert.rejects(prepareProjectMigration(f.d,f.p.id,{...x,operationId:'another-op'}),/既存/);
});
test('unsupported remote capability leaves legacy mode and identity intact',async()=>{
 const f=setup();f.d.pmux=async()=>({version:1,providers:[]});await assert.rejects(prepareProjectMigration(f.d,f.p.id,{operationId:'migration-two',revision:2}),/未対応/);assert.equal(f.p.workspaceMode,undefined);
});
test('project deletion cannot claim completion while a legacy workspace remains',async()=>{
 const f=setup();await prepareProjectMigration(f.d,f.p.id,{operationId:'migration-three',revision:2});await assert.rejects(verifyLegacyWorkspacesAbsent(f.d,f.p),/旧Workspace/);f.d.pmux=async()=>({workspaces:[]});await verifyLegacyWorkspacesAbsent(f.d,f.p);
});
test('stopped runtime has no active terminal link; idle retains exact target',()=>{
 const a={workspaceId:'ws-live',tabId:'tab-live',connection:{baseUrl:'http://100.87.176.23:8022/'},terminatedAt:'2026-12-14',agentModel:{intent:'stop'}};
 assert.equal(terminalLink(a).terminalLink,null);delete a.terminatedAt;assert.match(terminalLink(a).terminalLink,/workspace=ws-live&tab=tab-live/);
});

test('explicit migration preserves unconfirmed terminal history and refuses pending dispatch',()=>{
 const a={id:'a',projectId:'p'},r={id:'r',agentId:'a',runModel:{state:{kind:'ended',outcome:'unconfirmed'}}};
 const data={projects:[{id:'p',workspaceMode:'project',workspaceMigration:{}}],runs:[r]},before=structuredClone(r);
 assert.equal(endedProjectHistory(data,a)[0].outcome,'unconfirmed');assert.deepEqual(r,before);
 for(const kind of ['queued','sent','running']){r.runModel.state.kind=kind;assert.throws(()=>endedProjectHistory(data,a),/追跡中/);}
});

 test('cancelled input is retained as cancelled, never converted to successful history',()=>{
 const a={id:'a',projectId:'p'},r={id:'r',agentId:'a',runModel:{state:{kind:'cancelled'},facts:[{type:'cancel-before-dispatch'}]}};
 const data={projects:[{id:'p',workspaceMode:'project',workspaceMigration:{}}],runs:[r]},before=structuredClone(r);
 const h=endedProjectHistory(data,a)[0];assert.equal(h.kind,'cancelled');assert.equal(h.outcome,undefined);assert.deepEqual(r,before);
 for(const kind of ['queued','sent','running','unknown',undefined]){r.runModel.state.kind=kind;assert.throws(()=>endedProjectHistory(data,a),/追跡中/);}
 });

test('explicit queued preservation accepts only a never-dispatched queue and freezes its digest',()=>{
 const a={id:'a',projectId:'p'},r={id:'r',agentId:'a',runModel:{state:{kind:'queued'},facts:[]}};
 const data={projects:[{id:'p',workspaceMode:'project',workspaceMigration:{}}],runs:[r]};
 assert.throws(()=>endedProjectHistory(data,a));
 const h=endedProjectHistory(data,a,{preserveQueued:true});assert.equal(h[0].kind,'queued');
 for(const key of ['dispatchAttemptedAt','unknownSince','sessionId','turnId','inputId']){r[key]='evidence';assert.throws(()=>endedProjectHistory(data,a,{preserveQueued:true}));delete r[key];}
 r.runModel.facts=[{type:'transport-ack'}];assert.throws(()=>endedProjectHistory(data,a,{preserveQueued:true}));r.runModel.facts=[];
 for(const kind of ['sent','running']){r.runModel.state.kind=kind;assert.throws(()=>endedProjectHistory(data,a,{preserveQueued:true}));}
});
