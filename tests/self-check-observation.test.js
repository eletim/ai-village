import {applyExecutionObservation} from '../server/agent-lifecycle.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SelfCheck} from '../server/self-check.mjs';
const hash=createHash('sha256').update('contract').digest('hex');
function fixture(t,count=1){
 let now=Date.now();const agents=Array.from({length:count},(_,i)=>({id:'a'+i,name:'Agent '+i,provider:'claude',connection:{connectionType:'local'},tabId:'t'+i,lastCheckedAt:new Date(now).toISOString(),inputEnvelope:{mode:'startup-v2',hash},agentModel:{intent:null,observation:{connected:true,process:'alive'}}}));
 const host={ready:true,lastReceived:now};const d={dir:'/tmp',data:{agents,runs:[],requests:[]},startupInstructions:()=> 'contract',persistence:{},notifier:{journalAvailable:true,diagnosticStatus:()=>({count:0,oldest:null})},monitor:{hosts:new Map([['local',host]])},changeStream:{clients:[]},flow:{run:()=>undefined}};
 const check=new SelfCheck(d,{clock:()=>now});t.after(()=>check.close());check.evidence.local=async()=>{};
 check.capabilities.set('local',{subject:'local',at:now,value:{launchProfile:{provider:'claude',version:1,arguments:true,sessionStart:true}}});
 for(const a of agents)for(const [kind,value] of [['access',{compatible:true}],['network',{reachable:true}],['paths',{cliReadable:true,node:{versionAvailable:true},claude:{versionAvailable:true},purplemux:{available:true}}]])check.evidence.record(kind+':config:local:'+check.connectionReference(a),{...value,reference:check.connectionReference(a),observerGeneration:host.generation});
 return {check,d,host,now:()=>now,advance(ms){now+=ms;host.lastReceived=now;}};
}
test('idle runtime remains observable but static proof expires on a live stream',async t=>{
 const f=fixture(t);await f.check.collect();f.advance(600000);await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='runtime').state,'healthy');assert.equal(f.check.checks.find(c=>c.id==='paths').state,'unconfirmed');assert.equal(f.check.checks.find(c=>c.id.startsWith('capability:')).state,'unconfirmed');assert.equal(f.check.checks.filter(c=>c.id.startsWith('capability:')).length,1);assert.equal(f.check.checks.find(c=>c.id.startsWith('capability:')).id,'capability:launchProfile');
 f.host.ready=false;await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='runtime').state,'unconfirmed');assert.equal(f.check.checks.find(c=>c.id.startsWith('capability:')).state,'unconfirmed');
});
test('unexpected process disappearance is abnormal, not successful stop',async t=>{
 const f=fixture(t);f.d.data.agents[0].agentModel.observation.process='absent';f.check.activeRuns.set('r',{id:'r',agentId:'a0',runModel:{state:{kind:'running'}}});await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='runtime').state,'abnormal');assert.equal(f.check.checks.find(c=>c.id==='tracking').state,'abnormal');
});
test('large observation collection yields to other event-loop work and no database writes',async t=>{
 const f=fixture(t,4000);let turns=0,open=true;const pulse=()=>{if(open){turns++;setImmediate(pulse);}};pulse();const at=performance.now();await f.check.collect();open=false;assert(turns>10);assert.equal(f.check.error,null);assert.equal(f.check.checks.filter(c=>c.id==='runtime').length,4000);t.diagnostic(JSON.stringify({agents:4000,totalMs:performance.now()-at,eventLoopTurns:turns}));
});
test('pause during collection neither publishes nor claims new evidence',async t=>{
 const f=fixture(t);let release;f.check.evidence.local=()=>new Promise(r=>{release=r;});const pending=f.check.collect();f.check.pause(true);release();await pending;assert.equal(f.check.lastCompleted,null);assert.equal(f.check.checks.length,0);
});
test('ended queued work is re-observed from durable rows and converges after two new reads',async t=>{
 const {reconcileEpisodes}=await import('../server/self-check.mjs');const f=fixture(t),at=f.now();let reads=0;
 // This fixture isolates queue recovery; supply the monitor's independent native proof.
 applyExecutionObservation(f.d.data.agents[0],{available:true,sessionId:'session-a0',turns:[],inputs:[]},{alive:true,cliState:'idle',agentSessionId:'session-a0'},{host:f.host});
 let episodes=reconcileEpisodes({},[{id:'queue',subject:'r',root:'a0',state:'abnormal',observedAt:at}],at);
 const w={selfResume:{diagnostics:{episodes}}},q={requestGraph:{nodes:[w]}};f.d.flow.root=()=>q;f.d.flow.work=()=>w;f.d.units={run:(_id,fn)=>fn()};f.d.locked=(_id,fn)=>fn();f.d.persist=fn=>fn();f.d.store={db:{prepare:()=>({get:()=>{reads++;return {body:JSON.stringify({runModel:{state:{kind:'ended',outcome:'normal'}}})};}})}};f.check.register('q','w');
 f.advance(1);await f.check.collect();episodes=reconcileEpisodes(episodes,f.check.checks,at+1);assert(!episodes.a0.resolvedAt);w.selfResume.diagnostics.episodes=episodes;
 f.advance(30001);await f.check.collect();episodes=reconcileEpisodes(episodes,f.check.checks,at+30002);assert(episodes.a0.resolvedAt);assert.equal(reads,2);
});

test('connection replacement and changed CLI reference invalidate previous evidence without probing on GET',async t=>{
 const f=fixture(t);await f.check.collect();f.host.generation='new-observer';await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='access').state,'unconfirmed');
 f.host.generation=undefined;f.d.data.agents[0].villageConnection={url:'http://localhost:4567',cliPath:'/new-cli'};await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='paths').state,'unconfirmed');
 let probes=0;f.host.executeRead=()=>{probes++;throw Error('no');};for(let i=0;i<3;i++)f.check.snapshot();assert.equal(probes,0);
});
test('comprehensive checks distinct configurations on one host and keeps HTTP evidence after auth failure',async t=>{
 const f=fixture(t,2);f.d.rules={specification:()=>({revision:'r'})};f.d.data.agents[0].villageConnection={url:'http://localhost:1000',cliPath:'/one'};f.d.data.agents[1].villageConnection={url:'http://localhost:2000',cliPath:'/two'};
 const calls=[];f.host.executeRead=async args=>{calls.push(args);if(args[0]==='purplemux')return JSON.stringify({launchProfile:{provider:'claude',version:1,arguments:true,sessionStart:true}});if(args[0]==='env')throw Error('authentication failed');return JSON.stringify({cliReadable:true,node:{versionAvailable:true},claude:{versionAvailable:true},purplemux:{available:true},network:{reachable:true,httpStatus:401}});};
 f.check.evidence.distribution=async()=>{};f.check.evidence.snapshot=async()=>{};for(let i=0;i<6;i++)await f.check.refresh.run(f.check.refreshJobs());await f.check.collect();assert.equal(calls.filter(a=>a[0]==='env').length,2);assert.equal(calls.filter(a=>a[0]==='python3').length,2);assert(f.check.checks.filter(c=>c.id==='access').every(c=>c.state==='unconfirmed'));assert(f.check.checks.filter(c=>c.id==='network').every(c=>c.state==='healthy'));
});

test('provider change invalidates proof and mixed providers do not share CLI evidence',async t=>{
 const f=fixture(t,2);f.d.data.agents[1].provider='codex';f.d.rules={specification:()=>({revision:'r'})};const providers=[];
 f.host.executeRead=async args=>{if(args[0]==='purplemux')return JSON.stringify({initialCodexLaunch:{ownedInput:1,client:1},launchProfile:{provider:'claude',version:1,arguments:true,sessionStart:true}});if(args[0]==='env')return JSON.stringify({ok:true,clientConnectionVersion:1,result:{revision:'r'}});const provider=args.at(-2);providers.push(provider);return JSON.stringify({cliReadable:true,node:{versionAvailable:true},[provider]:{versionAvailable:true},purplemux:{available:true},network:{reachable:true,httpStatus:200}});};
 f.check.evidence.distribution=async()=>{};f.check.evidence.snapshot=async()=>{};for(let i=0;i<6;i++)await f.check.refresh.run(f.check.refreshJobs());await f.check.collect();assert.deepEqual(providers,['claude','codex']);assert(f.check.checks.filter(c=>c.id==='paths').every(c=>c.state==='healthy'));
 f.d.data.agents[0].provider='codex';await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='paths'&&c.subject==='a0').state,'healthy','same current host/provider/config uses its shared proof');
 f.d.data.agents[0].villageConnection={url:'http://other.invalid',cliPath:'/other'};await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='paths'&&c.subject==='a0').state,'unconfirmed');
});
test('cold shared-monitor connection/runtime/tracking stay visible without incident until first observation or finite deadline',async t=>{
 const {reconcileEpisodes}=await import('../server/self-check.mjs');const f=fixture(t),a=f.d.data.agents[0];delete a.lastCheckedAt;a.agentModel.observation={connected:false,process:'unknown'};f.host.ready=false;delete f.host.lastReceived;
 f.check.activeRuns.set('r',{id:'r',agentId:a.id,runModel:{state:{kind:'running'}}});
 const selected=()=>f.check.checks.filter(c=>['connection','runtime','tracking'].includes(c.id));
 await f.check.collect();assert.equal(selected().length,3);assert(selected().every(c=>c.state==='unconfirmed'&&c.refreshPending));assert.deepEqual(reconcileEpisodes({},selected(),f.now()),{});
 f.advance(90001);delete f.host.lastReceived;await f.check.collect();assert(selected().every(c=>c.state==='unconfirmed'&&!c.refreshPending));assert(reconcileEpisodes({},selected(),f.now()).local);
});
test('observed disappearance and later disconnect never regain startup grace',async t=>{
 const f=fixture(t),a=f.d.data.agents[0];f.check.activeRuns.set('r',{id:'r',agentId:a.id,runModel:{state:{kind:'running'}}});
 f.host.ready=false;a.agentModel.observation.connected=false;await f.check.collect();assert(f.check.checks.filter(c=>['connection','runtime','tracking'].includes(c.id)).every(c=>!c.refreshPending));
 f.host.ready=true;a.agentModel.observation={connected:true,process:'absent'};await f.check.collect();assert(f.check.checks.filter(c=>['runtime','tracking'].includes(c.id)).every(c=>c.state==='abnormal'&&!c.refreshPending));
});
