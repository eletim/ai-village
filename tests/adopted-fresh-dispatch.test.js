import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID,createHash} from 'node:crypto';
import {setup,managedSetup} from './helpers/stopped-generation.mjs';
import {verifyInstructionsScript} from '../server/input-envelope.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
// Same-Agent adoption replaces donor mutation. Each test checks the retained queue/history and external calls.
test('same-Agent adoption, first launch and native input keep the original queued run exactly once',async t=>{
 const f=await setup(t),{s,a,x,queued,calls}=f;await s.adoptRuntime(a.id,x);
 const launches=[],native={available:true,sessionId:'fresh-native',fileIdentity:'file',cursor:0,inputs:[],turns:[]};let evidence;
 const pmux=s.pmux;s.pmux=async(agent,...args)=>{
  if(args[1]==='initial-launch'){const input=JSON.parse(args[2]);launches.push(input);evidence={...input,bodyHash:hash(input.body),state:'started',processMatches:true,receipt:{workspaceId:a.workspaceId,tabId:input.tabId,sessionName:'fresh-pane'},stages:{}};return evidence;}
  if(args[1]==='initial-status')return evidence;
  if(args[1]==='status')return {alive:true,cliState:native.inputs.length?'busy':'idle',agentSessionId:native.sessionId};
  return pmux(agent,...args);
 };
 s.runtime=async()=>structuredClone(native);s.observationPmux=s.pmux;s.verifyInstructions=async()=>true;
 await s.attemptRun(queued);await s.observe(a);assert.equal(launches.length,1);assert.equal(queued.id,launches[0].runId);
 const turnId=randomUUID();native.cursor=10;native.inputs.push({id:'native-input',turnId,hash:hash(launches[0].body),text:launches[0].body,offset:10,explicitTurn:true,source:'response'});native.turns.push({id:turnId,state:'running',output:''});
 await s.observe(a);await s.attemptRun(queued);assert.equal(queued.runModel.state.kind,'running');assert.equal(queued.runModel.facts.filter(f=>f.type==='input').length,1);assert.equal(launches.length,1);assert.equal(calls.filter(c=>c[1]==='create').length,1);
});
for(const when of ['intent','external-result','adoption'])test('save failure at '+when+' never repeats candidate allocation',async t=>{
 const {s,a,x,calls}=await setup(t),save=s.store.write.bind(s.store),old=a.workspaceId;let injected=false;
 s.store.write=async(...args)=>{if(!injected&&(when==='intent'&&a.runtimeUpgrade?.state==='creating'||when==='external-result'&&a.runtimeUpgrade?.candidate?.workspaceId||when==='adoption'&&a.runtimeMigrations?.length)){injected=true;throw Error('fixture-disk');}return save(...args);};
 await assert.rejects(s.adoptRuntime(a.id,x),/fixture-disk/);assert.equal(a.workspaceId,old);assert.equal(a.runtimeMigrations,undefined);
 const created=calls.filter(c=>c[1]==='create').length;s.store.write=save;const result=await s.adoptRuntime(a.id,x);
 if(when==='intent'){assert.equal(created,0);assert.equal(result.agentId,a.id);}
 else{assert.ok(result.candidate);assert.equal(calls.filter(c=>c[1]==='create').length,created);}
});
for(const alteration of ['history','candidate','stop'])test('atomic adoption refuses late '+alteration+' mutation without rewriting history',async t=>{
 const {s,a,x,queued}=await managedSetup(t),old=a.workspaceId;
 const persist=s.persist.bind(s);s.persist=fn=>{if(fn.toString().includes('const keys=')){
  if(alteration==='history')queued.instruction='later input';
  if(alteration==='candidate')a.runtimeUpgrade.candidate.inputEnvelope.hash='changed';
  if(alteration==='stop')a.processVerification.remainingOwned=1;
 }return persist(fn);};
 const result=await s.adoptRuntime(a.id,x);assert.equal(result.state,'unknown');assert.equal(a.workspaceId,old);assert.equal(a.runtimeMigrations,undefined);assert.equal(queued.runModel.state.kind,'queued');
});
test('restart replays saved adoption receipt, while uncertain candidate never creates again',async t=>{
 const {s,a,x,restart,calls}=await setup(t),receipt=await s.adoptRuntime(a.id,x),re=await restart();
 assert.deepEqual(await re.adoptRuntime(a.id,x),receipt);assert.equal(calls.filter(c=>c[1]==='create').length,1);
 await assert.rejects(re.adoptRuntime(a.id,{...x,handover:'changed'}),/再利用/);
});
