import test from 'node:test';import assert from 'node:assert/strict';
import {cancellableRegistration,verifyUnstartedCancellation} from '../server/unstarted-cancellation.mjs';
const fixture=()=>{const a={id:'a',requestId:'r',cwd:'/nonexistent-fixture',createdAt:'2026-12-01T00:00:00Z',creationInput:{},connection:{connectionType:'local'},error:'launch unknown'};const d={data:{runs:[],requests:[],conversations:[]},pmux:async()=>({workspaces:[]}),execute:async()=>JSON.stringify({absent:true,processesChecked:1,layoutsChecked:1})};return {a,d};};
test('verified cancellation retains failure and never sets idle/stopped or changes history',async()=>{const {a,d}=fixture(),before=JSON.stringify([a,d.data]);const p=await verifyUnstartedCancellation(d,a);assert.equal(p.kind,'unstarted-registration-cancelled');assert.equal(JSON.stringify([a,d.data]),before);});
for(const k of ['workspaceId','tabId','sessionName','initialInput','launchReceipt','runtimeUpgrade','ownedProcesses','terminatedAt'])test('refuse registration with '+k,()=>{const {a,d}=fixture();a[k]='present';assert.throws(()=>cancellableRegistration(d.data,a));});
for(const kind of ['run','work','conversation','workspace','process','changed-list'])test('reject uncertain absence: '+kind,async()=>{
 const {a,d}=fixture();
 if(kind==='run')d.data.runs=[{agentId:a.id}];if(kind==='work')d.data.requests=[{requestGraph:{nodes:[{assignee:a.id}]}}];if(kind==='conversation')d.data.conversations=[{agentId:a.id}];
 if(kind==='workspace')d.pmux=async()=>({workspaces:[{name:'a'}]});if(kind==='process')d.execute=async()=>JSON.stringify({absent:false});
 if(kind==='changed-list'){let i=0;d.pmux=async()=>({workspaces:[{id:'ws-'+i++}]});}
 await assert.rejects(verifyUnstartedCancellation(d,a));
});

test('real read-only process probe rejects a live process in the candidate cwd',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {spawn,execFile}=await import('node:child_process');const {promisify}=await import('node:util');const {unstartedAbsenceScript}=await import('../server/unstarted-cancellation.mjs');
 const cwd=await mkdtemp(join(tmpdir(),'unused-registration-')),child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd,stdio:'ignore'});t.after(async()=>{child.kill();await rm(cwd,{recursive:true,force:true});});
 const x={id:'probe-unique-unused-id',cwd,createdAt:new Date().toISOString()};await assert.rejects(promisify(execFile)('python3',['-c',unstartedAbsenceScript,JSON.stringify(x)]),/関連する可能性/);
});
