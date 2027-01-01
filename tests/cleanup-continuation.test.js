import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';import {VillageOperations} from '../server/operations.mjs';
import {cleanupPlan,cleanupAgent} from '../server/agent-cleanup.mjs';
import {assessCleanup,cleanupInventoryScript} from '../server/cleanup-assessment.mjs';
import {verifyAbsentProcessesScript,verifyPaneOwnerScript,stopProcessesScript} from '../server/processes.mjs';
async function setup(t){
 const f=await fixture(t),d=f.service,a=f.agents[0],p=await d.putProject({requestId:randomUUID(),name:'cleanup chain'});a.projectId=p.id;a.managedSlot={id:'slot',generation:'generation',bindingEndpoint:'endpoint'};a.launchReceipt={operationId:'launch'};a.ownedProcesses=[{pid:99999999,start:'123',bootId:'boot'}];
 const slot={agentId:a.id,generation:'generation',launchId:'launch',ownedProcesses:a.ownedProcesses,shell:{tabId:'shell',sessionName:'shell-session',pid:99999998,startTicks:'124',bootId:'boot'}};
 a.initialTabId=slot.shell.tabId;
 let stopped=false,cleaned=false,effects=0,receipt;
 const displays=()=>[{tabId:a.tabId,sessionName:a.sessionName},{tabId:'shell',sessionName:'shell-session'}];
 d.pmux=async(_a,cmd,action)=>{
  if(cmd==='tab')return {tabs:stopped?[]:[{tabId:a.tabId,sessionName:a.sessionName}]};
  if(action==='identity')return {endpointId:'endpoint'};if(action==='get')return {workspaceId:a.workspaceId,slots:{slot}};
  if(['record-processes','release-shell'].includes(action))return {};
  if(action==='cleanup-plan')return {version:1,planHash:stopped?'stopped':'live',items:[{id:'pid:99999999:123',status:stopped?'absent':'ready',record:a.ownedProcesses[0],action:stopped?null:'SIGTERM'},...displays().map(display=>({id:'display:'+display.tabId,display,status:cleaned?'absent':stopped?'ready':'blocked',action:stopped&&!cleaned?'remove-display':null,reason:stopped?'stale display':'session remains; display removal does not terminate it'}))]};
  if(action==='cleanup-receipt')return receipt;
  if(action==='cleanup'){effects++;cleaned=stopped;receipt={items:[{id:'display:'+a.tabId,state:stopped?'done':'skipped',reason:stopped?'absent':'session remains'}]};return receipt;}
  throw Error('unexpected '+cmd+' '+action);
 };
 d.execute=async(_a,args)=>{
  if(args[0]==='purplemux'){effects++;stopped=true;return '';}
  if(args[2]===cleanupInventoryScript){const x=JSON.parse(args[3]);return JSON.stringify({processes:x.processes.map(r=>({...r,status:stopped?'absent':'present',currentStart:r.start,currentBoot:'boot',state:'S'})),sessions:x.sessions.map(sessionName=>({sessionName,status:stopped?'absent':'present'}))});}
  if(args[2]===verifyAbsentProcessesScript)return JSON.stringify({absent:stopped,checked:a.ownedProcesses.length});
  if(args[2]===verifyPaneOwnerScript)return JSON.stringify({matches:true});
  if(args[2]===stopProcessesScript)return JSON.stringify({remainingOwned:0,trackedProcesses:1});
  throw Error('unexpected OS script');
 };
 const ops=new VillageOperations({dir:f.options.dir},null,{direct:d}),call=(...args)=>ops.execute(['agents',...args]);
 return {f,d,a,slot,call,get effects(){return effects;}};
}
test('registration retirement -> session remains -> saved receipt -> deleted stop -> replan -> cleanup -> all absent',async t=>{
 const x=await setup(t),{a,d,call}=x;
 const registration=(await call('unregister-plan',a.id)).result;
 assert((await call('unregister',a.id,JSON.stringify({operationId:randomUUID(),revision:registration.revision}))).ok);assert.equal(x.effects,0);
 let plan=await cleanupPlan(d,a.id);assert.equal(plan.assessment.allAbsent,false);assert.equal(plan.next.action,'stop-if-authorized');
 const args={operationId:randomUUID(),planVersion:1,planHash:plan.planHash};
 const remains=await call('cleanup',a.id,JSON.stringify(args));assert.equal(remains.outcome.completed,false);assert.match(remains.outcome.next,/削除後stop/);
 assert.equal((await call('cleanup-receipt',a.id)).result.length,1);
 const stopped=await call('stop',a.id);assert(stopped.ok,JSON.stringify(stopped));assert(a.deletedAt);
 assert.equal((await call('stop-status',a.id)).result.processVerification.remainingOwned,0);
 plan=await cleanupPlan(d,a.id);assert.equal(plan.next.action,'cleanup-if-authorized');
 const result=await call('cleanup',a.id,JSON.stringify({operationId:randomUUID(),planVersion:1,planHash:plan.planHash}));assert(result.ok);assert.equal(result.outcome.completed,false);
 plan=await cleanupPlan(d,a.id);assert.equal(plan.assessment.allAbsent,true);assert.equal(plan.next.action,'done');assert(plan.assessment.inventory.every(i=>i.status==='absent'));
});
for(const mode of ['unknown','shared','generation','empty','zombie','session-without-display'])test('no false all-absent: '+mode,async t=>{
 const x=await setup(t),{a,d,slot}=x;a.deletedAt=new Date().toISOString();
 if(mode==='empty'){a.ownedProcesses=[];a.tabId=null;a.sessionName=null;a.launchReceipt=null;}
 const peer=mode==='empty'?{items:[]}:await d.pmux(a,'project-workspace','cleanup-plan');
 if(mode==='unknown')d.execute=async()=>{throw Error('remote unreachable');};
 if(mode==='generation')d.execute=async()=>JSON.stringify({processes:[{...a.ownedProcesses[0],status:'present',currentStart:'reused'}],sessions:[]});
 if(mode==='zombie')d.execute=async()=>JSON.stringify({processes:[{...a.ownedProcesses[0],status:'present',currentStart:'123',currentBoot:'boot',state:'Z'}],sessions:[]});
 if(mode==='session-without-display')for(const i of peer.items)if(i.display)i.status='absent';
 const v=await assessCleanup(d,a,mode==='empty'?null:slot,peer,peer.items,mode==='shared'?['shared-pid']:[],null);
 assert.equal(v.allAbsent,false);assert.notEqual(v.next.action,'done');
 if(['unknown','shared','generation','empty','zombie'].includes(mode))assert.equal(v.next.action,'resolve-evidence');
});
test('lost stop response uses saved stop-status and fresh plan; no second stop',async t=>{
 const x=await setup(t),{a,d,call}=x;a.deletedAt=new Date().toISOString();
 const execute=d.execute;let closes=0;
 d.execute=async(agent,args)=>{const result=await execute(agent,args);if(args[0]==='purplemux'){closes++;throw Error('stop response lost');}return result;};
 const stopped=await call('stop',a.id);assert.equal(stopped.ok,false);
 assert.match((await call('stop-status',a.id)).result.error,/stop response lost/);
 const p=await cleanupPlan(d,a.id);assert.equal(p.next.action,'cleanup-if-authorized');assert.equal(closes,1);assert.equal(p.assessment.allAbsent,false);
});
test('saved extra session, contradictory display and missing ownership prevent absence claims',async t=>{
 const x=await setup(t),{a,d,slot}=x;
 a.launchReceipt={operationId:'launch',tabId:'old-work',sessionName:'old-work-session',pid:99999997,startTicks:'125',bootId:'boot'};
 d.execute=async(_a,args)=>{const target=JSON.parse(args[3]);return JSON.stringify({processes:target.processes.map(r=>({...r,status:'absent'})),sessions:target.sessions.map(sessionName=>({sessionName,status:sessionName==='old-work-session'?'present':'absent'}))});};
 const peer=await d.pmux(a,'project-workspace','cleanup-plan');for(const i of peer.items)i.status='absent';
 const p=await assessCleanup(d,a,slot,peer,peer.items,[],null);assert.equal(p.allAbsent,false);assert(p.inventory.some(i=>i.id==='old-work-session'&&i.status==='present'));assert.equal(p.next.action,'resolve-evidence');
});
