import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SelfCheck,reconcileEpisodes,runtimeIdentity} from '../server/self-check.mjs';
import {CheckRefresh,budgets} from '../server/self-check-refresh.mjs';
function fixture(t){
 let now=1000000,broken=false;const a={id:'a',name:'担当',provider:'codex',connection:{connectionType:'local'},tabId:'t',lastCheckedAt:new Date(now).toISOString(),runtime:{agentSessionId:'current'},observedSessionId:'current',agentModel:{observation:{connected:true,process:'alive'}}};
 const calls=[],host={ready:true,generation:'g1',lastReceived:now,executeRead:async args=>{calls.push(args[0]);if(args[0]==='purplemux')return JSON.stringify({initialCodexLaunch:{ownedInput:broken?0:1,client:1}});if(args[0]==='env'){if(broken)throw Error('auth');return JSON.stringify({ok:true,clientConnectionVersion:1,result:{revision:'rules'}});}return JSON.stringify({cliReadable:!broken,node:{versionAvailable:true},codex:{versionAvailable:true},purplemux:{available:true},network:{reachable:!broken}});}};
 const d={dir:'/tmp',villageUrl:'http://village.invalid',data:{agents:[a],runs:[],requests:[]},rules:{specification:()=>({revision:'rules'})},startupInstructions:()=>'',monitor:{hosts:new Map([['local',host]])},persistence:{},notifier:{journalAvailable:true,diagnosticStatus:()=>({count:0})},changeStream:{clients:[]},flow:{run:()=>undefined}};
 const check=new SelfCheck(d,{clock:()=>now});t.after(()=>check.close());check.evidence.local=async()=>{};let storage=0,distribution=0;
 check.evidence.snapshot=async()=>{storage++;check.evidence.record('storage',{integrity:true,missingReferences:0,handoverInvalid:0});};check.evidence.distribution=async()=>{distribution++;check.evidence.record('distribution',{present:true});};
 return {check,a,d,host,calls,now:()=>now,break(value){broken=value;},advance(ms){now+=ms;host.lastReceived=now;},counts:()=>({storage,distribution}),async cycle(){await check.tick();await check.refresh.pending;await check.collect();}};
}
test('live connection: expiry refresh detects damage, repair requires two new observations, reads launch no probes',async t=>{
 const f=fixture(t);await f.cycle();await f.cycle();assert.equal(f.check.checks.find(c=>c.id==='paths').state,'healthy');
 const count=f.calls.length;for(let i=0;i<4;i++){f.check.snapshot();await f.cycle();}assert.equal(f.calls.length,count);
 f.break(true);f.advance(budgets.remote.refresh);await f.cycle();await f.cycle();assert.equal(f.check.checks.find(c=>c.id==='paths').state,'abnormal');assert.equal(f.check.checks.find(c=>c.id==='access').state,'unconfirmed');assert.equal(f.check.checks.find(c=>c.id==='network').state,'abnormal');assert.equal(f.check.checks.find(c=>c.id==='capability:initialCodexLaunch').state,'abnormal');
 const subset=()=>f.check.checks.filter(c=>['paths','network','access','capability:initialCodexLaunch'].includes(c.id));let episodes=reconcileEpisodes({},subset(),f.now());assert(episodes.local);
 f.break(false);f.advance(budgets.remote.refresh);await f.cycle();await f.cycle();episodes=reconcileEpisodes(episodes,subset(),f.now());assert(!episodes.local.resolvedAt);
 f.advance(30001);await f.cycle();episodes=reconcileEpisodes(episodes,subset(),f.now());assert(!episodes.local.resolvedAt,'same proof is not a new observation');
 f.advance(budgets.remote.refresh);await f.cycle();await f.cycle();episodes=reconcileEpisodes(episodes,subset(),f.now());assert(episodes.local.resolvedAt);
 f.advance(budgets.remote.ttl+1);await f.check.collect();assert.equal(f.check.checks.find(c=>c.id==='paths').state,'unconfirmed');assert.equal(f.check.checks.find(c=>c.id==='capability:initialCodexLaunch').state,'unconfirmed');
 const before=f.counts();f.advance(budgets.storage.refresh);for(let i=0;i<4;i++)await f.cycle();assert(f.counts().storage>before.storage);assert(f.counts().distribution>before.distribution);
});
test('initial refresh waiting is visible but does not claim incidents; prolonged failure is not hidden',async t=>{
 const f=fixture(t);await f.check.collect();const rows=()=>f.check.checks.filter(c=>['access','paths','network'].includes(c.id));assert(rows().every(c=>c.state==='unconfirmed'&&c.refreshPending));assert.deepEqual(reconcileEpisodes({},rows(),f.now()),{});
 f.check.refresh.firstSeen.set(f.check.refreshJobs().find(j=>j.key.startsWith('config:')).key,f.now());f.advance(300001);await f.check.collect();assert(Object.keys(reconcileEpisodes({},rows(),f.now())).length>0);
});
test('bounded rounds rotate past slow hosts and refresh local evidence without restart or GET',async()=>{
 let now=0;const owner={clock:()=>now},refresh=new CheckRefresh(owner,{budgetMs:5}),attempts=[];
 const jobs=Array.from({length:9},(_,i)=>({key:'job'+i,host:'host'+i,signature:1,refresh:240000,ready:()=>true,run:signal=>{attempts.push(i);return i<2?new Promise(resolve=>signal.addEventListener('abort',()=>resolve(false),{once:true})):Promise.resolve(true);}}));
 const keep=setTimeout(()=>{},1000);try{for(let i=0;i<5;i++){await refresh.run(jobs);now+=30000;}assert.deepEqual([...new Set(attempts)].sort(),[0,1,2,3,4,5,6,7,8]);assert(attempts.length<=10);}finally{clearTimeout(keep);refresh.close();}
});
test('ready/config changed during pending refresh discards old evidence and is revisited fairly',async t=>{
 const f=fixture(t);let release;const original=f.host.executeRead;f.host.executeRead=args=>args[0]==='purplemux'?new Promise(r=>{release=r;}):original(args);
 const pending=f.check.refresh.run(f.check.refreshJobs());f.host.generation='g2';f.check.connectionReady();release(JSON.stringify({initialCodexLaunch:{ownedInput:0,client:1}}));await pending;assert.equal(f.check.capabilities.has('local'),false);
 f.host.executeRead=original;for(let i=0;i<3;i++)await f.cycle();assert.equal(f.check.capabilities.get('local').generation,'g2');assert.equal(f.check.checks.find(c=>c.id==='capability:initialCodexLaunch').state,'healthy');
 let pathRelease;f.a.villageConnection={url:'http://old.invalid',cliPath:'/old'};const old=f.check.refreshJobs().find(j=>j.key.startsWith('config:'));f.host.executeRead=args=>args[0]==='env'?new Promise(r=>{pathRelease=r;}):original(args);
 const p=f.check.refresh.run([old]);f.a.villageConnection={url:'http://new.invalid',cliPath:'/new'};f.check.connectionReady();pathRelease(JSON.stringify({ok:true,clientConnectionVersion:1,result:{revision:'rules'}}));await p;assert.notEqual(f.check.evidence.values.get('access:config:local:'+f.check.connectionReference(f.a))?.value?.reference,f.check.connectionReference(f.a));
 f.host.executeRead=original;for(let i=0;i<3;i++)await f.cycle();assert.equal(f.check.evidence.values.get('access:config:local:'+f.check.connectionReference(f.a)).value.reference,f.check.connectionReference(f.a));
});
test('missing current ID with old active tracking is unconfirmed; unused initial shell is not applicable',()=>{
 const a={id:'a',lastCheckedAt:new Date().toISOString(),runtime:{},agentModel:{observation:{connected:true,process:'alive'}}};assert.equal(runtimeIdentity(a,[],Date.now()).state,'not-applicable');assert.equal(runtimeIdentity(a,['old'],Date.now()).state,'unconfirmed');
 a.observedSessionId='old';assert.equal(runtimeIdentity(a,[],Date.now()).state,'unconfirmed');a.runtime.agentSessionId='different';assert.equal(runtimeIdentity(a,['old'],Date.now()).state,'abnormal');
});
test('expected unobserved checks remain unknown and disconnected identity is never healthy',async t=>{
 const f=fixture(t);f.host.ready=false;await f.check.collect();
 for(const id of ['storage','distribution','capability:initialCodexLaunch','runtime-identity'])assert.equal(f.check.checks.find(c=>c.id===id)?.state,'unconfirmed',id);
});

test('cold restart identity stays visible and unclaimed until first observation or bounded grace expires',async t=>{
 const f=fixture(t);delete f.a.runtime;delete f.a.lastCheckedAt;await f.check.collect();
 const row=()=>f.check.checks.find(c=>c.id==='runtime-identity');assert.equal(row().state,'unconfirmed');assert.equal(row().refreshPending,true);assert.deepEqual(reconcileEpisodes({},[row()],f.now()),{});
 f.advance(90001);await f.check.collect();assert(Object.keys(reconcileEpisodes({},[row()],f.now())).length===1);
 f.a.lastCheckedAt=new Date(f.now()).toISOString();f.a.runtime={agentSessionId:'current'};await f.check.collect();assert.equal(row().state,'healthy');
 delete f.a.runtime;await f.check.collect();assert.equal(row().state,'unconfirmed');assert.notEqual(row().refreshPending,true);
});

test('new member inherits only same generation/config proof at its original time, with no new probe',async t=>{
 const f=fixture(t);await f.cycle();await f.cycle();f.advance(10000);
 const first=f.check.checks.find(c=>c.id==='paths');const count=f.calls.length;
 f.d.data.agents.push({...structuredClone(f.a),id:'new',name:'new'});await f.check.collect();
 const row=()=>f.check.checks.find(c=>c.id==='paths'&&c.subject==='new');
 assert.equal(row().state,'healthy');assert.equal(row().observedAt,first.observedAt);assert.equal(f.calls.length,count);
 f.host.generation='g2';await f.check.collect();assert.equal(row().state,'unconfirmed');assert.notEqual(row().refreshPending,true);
 f.host.generation='g1';f.advance(300001);await f.check.collect();assert.equal(row().state,'unconfirmed');assert.notEqual(row().refreshPending,true);
});
test('a completed failed probe is visible immediately, not hidden by initial waiting',async t=>{
 const f=fixture(t);f.break(true);await f.cycle();await f.cycle();
 const access=f.check.checks.find(c=>c.id==='access');assert.equal(access.state,'unconfirmed');assert.equal(access.refreshPending,false);assert(reconcileEpisodes({},[access],f.now()).local);
});
test('new owned shell waits only while the existing first observation is queued, never masks failure or old generation',async t=>{
 const f=fixture(t);f.advance(1000000);const a=f.a;delete a.lastCheckedAt;delete a.runtime;delete a.observedSessionId;
 a.createdAt=new Date(f.now()).toISOString();a.initialInput={shellTabId:a.tabId,sessionName:'shell'};
 Object.assign(f.d.monitor,{agents:new Map([[a.id,'identity']]),dirty:new Set([a.id]),running:new Set()});
 const row=()=>f.check.checks.find(c=>c.id==='runtime');await f.check.collect();assert.equal(row().state,'unconfirmed');assert.equal(row().refreshPending,true);
 a.error='probe failed';await f.check.collect();assert.notEqual(row().refreshPending,true);delete a.error;
 f.d.monitor.dirty.clear();await f.check.collect();assert.notEqual(row().refreshPending,true);
 f.d.monitor.running.add(a.id);a.executionObservation={generation:'old',at:f.now()-1};await f.check.collect();assert.notEqual(row().refreshPending,true);delete a.executionObservation;
 f.advance(90001);await f.check.collect();assert.notEqual(row().refreshPending,true);
});
