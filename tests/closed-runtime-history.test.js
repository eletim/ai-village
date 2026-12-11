import test from 'node:test';
import assert from 'node:assert/strict';
import {closedRuntimeHistory,preservedFreshSession,preservedHistoryIntact} from '../server/closed-runtime-history.mjs';
import {retirementRunAllowed} from '../server/legacy-retirement.mjs';
const setup=()=>{
 const a={id:'a',provider:'claude',connection:{connectionType:'local'},workspaceId:'new-w',tabId:'new-t',sessionName:'new-pane',inputEnvelope:{mode:'startup-v2',hash:'hash',sessionId:'new-s'}};
 const r={id:'old-r',agentId:'a',humanRequestId:'old-q',runModel:{state:{kind:'ended',outcome:'unconfirmed'},facts:[{type:'dispatch'},{type:'input'}]}};
 const q={id:'old-q',rootWorkId:'root',requestGraph:{nodes:[{id:'root',assignee:'a',state:{kind:'completed'}}]}};
 const data={runs:[r],requests:[q]};
 const status={alive:true,cliState:'idle',agentSessionId:'new-s',lastEvent:{name:'session-start',timestamp:1}};
 a.runtime=status;return {a,r,q,data,status,snapshot:{sessionId:'new-s',unrecorded:true,inputs:[],turns:[]}};
};
const migrate=f=>{const p=closedRuntimeHistory(f.data,f.a);f.a.runtimeMigrations=[{agentId:f.a.id,at:'2026-12-11T12:00:00Z',preservedHistory:p,newRuntime:structuredClone(f.a)}];return p;};
test('closed unconfirmed history remains unchanged; new native startup proof admits only fresh session',()=>{
 const f=setup(),before=JSON.stringify(f.data);migrate(f);
 assert.equal(JSON.stringify(f.data),before);assert.equal(preservedFreshSession(f.a,f.data.runs,f.status,f.snapshot,'hash'),true);
 assert.equal(preservedHistoryIntact(f.data,f.a),true);
 assert.equal(retirementRunAllowed(f.data,f.a,{id:'retry',humanRequestId:'old-q',createdAt:'2026-12-12T00:00:00Z'}),false);
 f.data.requests.push({id:'new-q',createdAt:'2026-12-12T00:00:00Z'});
 assert.equal(retirementRunAllowed(f.data,f.a,{id:'new-r',humanRequestId:'new-q',createdAt:'2026-12-12T00:00:00Z'}),true);
 f.r.runModel.state.outcome='normal';assert.equal(preservedHistoryIntact(f.data,f.a),false);
});
for(const bad of ['queued','running','unknown','unacked','active-purpose','active-work','reservation','missing-purpose','remote','managed'])test('refuses migration: '+bad,()=>{
 const f=setup();
 if(['queued','running'].includes(bad))f.r.runModel.state.kind=bad;
 if(bad==='unknown')f.r.unknownSince='now';
 if(bad==='unacked')f.r.runModel.facts=[{type:'dispatch'}];
 if(bad==='active-purpose')f.q.requestGraph.nodes[0].state.kind='active';
 if(bad==='active-work')f.q.requestGraph.nodes.push({id:'child',assignee:'a',state:{kind:'active'}});
 if(bad==='reservation')f.q.requestGraph.nodes[0].selfResume={current:{status:'scheduled'}};
 if(bad==='missing-purpose')f.data.requests=[];
 if(bad==='remote')f.a.connection.connectionType='ssh';
 if(bad==='managed')f.a.managedSlot={};
 assert.throws(()=>migrate(f));
});
for(const bad of ['native-session','runtime-session','event','busy','used','partial','prompt','old-history','new-dispatch'])test('refuses fresh-session proof: '+bad,()=>{
 const f=setup();migrate(f);
 if(bad==='native-session')f.snapshot.sessionId='old';
 if(bad==='runtime-session')f.status.agentSessionId='old';
 if(bad==='event')f.status.lastEvent.timestamp=2;
 if(bad==='busy')f.status.cliState='busy';
 if(bad==='used')f.snapshot.inputs.push({id:'input'});
 if(bad==='partial')f.snapshot.incompleteTail=true;
 if(bad==='prompt')f.a.inputEnvelope.hash='other';
 if(bad==='old-history')f.r.output='changed';
 if(bad==='new-dispatch')f.data.runs.push({id:'n',agentId:'a',runModel:{state:{kind:'queued'},facts:[{type:'dispatch'}]}});
 assert.equal(preservedFreshSession(f.a,f.data.runs,f.status,f.snapshot,'hash'),false);
});
