import test from 'node:test';import assert from 'node:assert/strict';
import {ensureProjectWorkspace,managedProjectDeletion,prepareProjectAgent} from '../server/project-workspaces.mjs';
function fixture(){
 const p={id:'project-test',name:'Project',workspaceMode:'project'},bindings=new Map(),calls=[];let lost=false,offline=false;
 const d={save:async()=>{},persist:async f=>f(),locked:async(_k,f)=>f(),project:()=>p,connectionRules:()=>({startup5:()=>'<ai-village-instructions version="5">contract</ai-village-instructions>'}),pmux:async(a,_kind,action,raw)=>{
  calls.push(action);if(offline)throw Error('offline');const x=raw&&JSON.parse(raw);
  if(action==='identity')return {version:1,endpointId:a.connection.endpoint,providers:['codex','claude'],launchProfiles:['claude']};
  if(action==='get')return bindings.get(a.connection.endpoint);
  if(action==='create'){const b={...x,workspaceId:'ws-'+a.connection.endpoint,state:'ready',slots:{}};bindings.set(a.connection.endpoint,b);if(lost){lost=false;throw Error('response lost');}return b;}
  if(action==='prepare'){const b=bindings.get(a.connection.endpoint);b.slots[x.slotId]={...x,id:x.slotId,state:'ready',shell:{tabId:'tab-'+x.slotId,sessionName:'session-'+x.slotId}};return b.slots[x.slotId];}
  const b=bindings.get(a.connection.endpoint);if(action==='fence')b.state='deleting';if(action==='delete')b.state='deleted';return b;
 }};
 const a={id:'agent-one',provider:'codex',name:'Agent',projectId:p.id,cwd:'/tmp',connection:{endpoint:'local',baseUrl:'http://localhost:9999'}};
 return {p,d,a,calls,bindings,lose:()=>lost=true,offline:v=>offline=v};
}
test('lost create receipt is queried, never creates a second workspace',async()=>{
 const f=fixture();f.lose();await assert.rejects(ensureProjectWorkspace(f.d,f.p,f.a),/lost/);
 assert.equal((await ensureProjectWorkspace(f.d,f.p,f.a)).workspaceId,'ws-local');assert.equal(f.calls.filter(c=>c==='create').length,1);
});
test('two agent generations share endpoint workspace but not slots or contract ownership',async()=>{
 const f=fixture(),b={...f.a,id:'agent-two',cwd:'/var/tmp'};await prepareProjectAgent(f.d,f.a);await prepareProjectAgent(f.d,b);
 assert.equal(f.a.workspaceId,b.workspaceId);assert.notEqual(f.a.managedSlot.id,b.managedSlot.id);assert.notEqual(f.a.tabId,b.tabId);assert.equal(f.a.inputEnvelope.contract,5);
 assert.equal(f.calls.filter(c=>c==='create').length,1);assert.equal(f.bindings.get('local').slots[b.managedSlot.id].cwd,'/var/tmp');
});
test('multi-endpoint deletion retains completed side and unavailable side stays unknown',async()=>{
 const f=fixture();await ensureProjectWorkspace(f.d,f.p,f.a);await ensureProjectWorkspace(f.d,f.p,{...f.a,connection:{endpoint:'remote'}});
 const pmux=f.d.pmux;f.d.pmux=async(a,...args)=>{if(a.connection.endpoint==='remote')throw Error('offline');return pmux(a,...args);};
 await assert.rejects(managedProjectDeletion(f.d,f.p,'delete'),/offline/);assert.equal(f.p.workspaceBindings[0].state,'deleted');assert.equal(f.p.workspaceBindings[1].state,'unknown');
 const count=f.calls.filter(c=>c==='delete').length;f.d.pmux=pmux;await managedProjectDeletion(f.d,f.p,'delete');assert.equal(f.calls.filter(c=>c==='delete').length,count+1);assert(f.p.workspaceBindings.every(b=>b.state==='deleted'));
});
test('different endpoint identity never makes a missing workspace a deletion success',async()=>{
 const f=fixture();await ensureProjectWorkspace(f.d,f.p,f.a);f.p.workspaceBindings[0].connection.endpoint='replacement';
 await assert.rejects(managedProjectDeletion(f.d,f.p,'delete'),/identity changed/);assert.equal(f.calls.filter(c=>c==='delete').length,0);assert.equal(f.p.workspaceBindings[0].state,'unknown');
});

test('managed Claude profile is forwarded to its own generation without legacy fallback',async()=>{
 const f=fixture();f.a.provider='claude';f.a.launchProfile={version:1,provider:'claude',model:'claude-sonnet-4-6',effort:'high'};
 await prepareProjectAgent(f.d,f.a);const slot=f.bindings.get('local').slots[f.a.managedSlot.id];
 assert.equal(slot.provider,'claude');assert.deepEqual(slot.launchProfile,f.a.launchProfile);assert.equal(f.a.inputEnvelope.contract,5);assert.ok(f.a.initialInput);
});

test('an older managed endpoint cannot silently launch Claude through legacy mode',async()=>{
 const f=fixture(),original=f.d.pmux;f.a.provider='claude';f.d.pmux=async(a,kind,action,...rest)=>action==='identity'?{version:1,endpointId:'local',providers:['codex']}:original(a,kind,action,...rest);
 await assert.rejects(prepareProjectAgent(f.d,f.a),/no legacy fallback/);assert.equal(f.calls.length,0);assert.equal(f.a.managedSlot,undefined);
});

for(const endpoint of ['local','remote'])test('contract invariant: rejects another Agent identity before preparation on '+endpoint,async()=>{
 const f=fixture();f.a.connection.endpoint=endpoint;f.a.villageConnection={rulesAgentId:'other-agent'};
 await assert.rejects(prepareProjectAgent(f.d,f.a),/contract.*identity/i);
 assert.equal(f.calls.length,0);assert.equal(f.a.managedSlot,undefined);
});
for(const field of ['agentId','contractHash','generation','id','contract'])test('contract invariant: rejects mismatched prepared slot '+field,async()=>{
 const f=fixture(),pmux=f.d.pmux;f.d.pmux=async(...args)=>{const r=await pmux(...args);return args[2]==='prepare'?{...r,[field]:'wrong'}:r;};
 await assert.rejects(prepareProjectAgent(f.d,f.a),/contract.*receipt/i);
 assert.equal(f.a.inputEnvelope,undefined);assert.equal(f.a.initialInput,undefined);
});

test('village format refusal happens before workspace or slot creation',async()=>{const f=fixture();f.d.connectionRules=()=>({startup5:()=> 'generic text is valid only for PurpleMux, not a village contract'});await assert.rejects(prepareProjectAgent(f.d,f.a),/Village startup/);assert(!f.calls.includes('create'));assert(!f.calls.includes('prepare'));});
