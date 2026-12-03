import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './inbox-fixture.js';
import {EventMonitor} from '../server/event-monitor.mjs';
import {HostEvents} from '../server/host-events.mjs';
import {currentExecution} from '../server/agent-lifecycle.mjs';

// Actual drain -> lock -> observe -> status/inspect/native -> persist/save.
// Only external command responses and latency are virtual; no model or live host.
async function pipeline(t,{count=10,commandMs=2000,phase=29000,delay=false,fail=false,disconnect=false,previous=false}={}){
 const f=await fixture(t),s=f.service;t.after(()=>s.close());
 const base=structuredClone(f.agents[0]);s.data.agents=[];
 for(let i=0;i<count;i++){const a={...structuredClone(base),id:'a'+i,workspaceId:'ws-a'+i,tabId:'t'+i,sessionName:'pane'+i};delete a.executionObservation;s.data.agents.push(a);f.runtimes.set(a.id,{available:true,sessionId:'session-'+a.id,fileIdentity:'file-'+a.id,cursor:0,inputs:[],turns:[]});}
 await s.save();let now=1000000;const start=now,jobs=[];t.mock.timers.enable({apis:['Date'],now});
 const sleep=ms=>new Promise(resolve=>jobs.push({at:now+ms,resolve}));
 const host=new HostEvents({connectionType:'local'});host.ready=true;host.generation='one';host.observationGeneration='one';let peak=0,commands=0,saves=0;
 host.send=message=>{const {id,type,args,agentId}=message;if(!id)return;commands++;peak=Math.max(peak,host.pending.size);
  const a=s.data.agents.find(a=>agentId===a.id||args?.includes(a.workspaceId)||args?.includes('session-'+a.id));
  assert(a,'command must be attributable');
  const duration=commandMs+(commands%3)*500+(delay&&a.id==='a0'?7000:0);
  jobs.push({at:now+duration,resolve:()=>{const p=host.pending.get(id);if(!p)return;host.pending.delete(id);clearTimeout(p.timer);
   if(fail&&a.id==='a0')p.reject(Error('isolated transport failure'));
   else p.resolve(JSON.stringify(type==='watch-process'?{paneAlive:true,agentAlive:true}:args[0]==='purplemux'?{alive:true,cliState:'idle',agentSessionId:'session-'+a.id}:f.runtimes.get(a.id)));
   host.flush();}});
 };
 const m=new EventMonitor(s);s.monitor=m;m.hosts.set('local',host);s.progress=async()=>{};
 m.invalidate=id=>{if(m.closed)return;m.dirty.add(id);if(m.running.has(id))return;m.running.add(id);void m.drain(id);};
 const save=s.save.bind(s);s.save=async(...args)=>{saves++;await sleep(3000);return save(...args);};
 // Existing Agent lock contention is independent of the two-command transport.

 for(const a of s.data.agents)a.lastCheckedAt=new Date(now).toISOString();
 let maxAge=0,expired=0,nextTick=start+phase,down=false,up=false;const updates=new Map();
 for(let step=0;step<1050;step++){
  now=start+step*1000;t.mock.timers.setTime(now);
  if(step===180)void s.locked('a0',()=>sleep(45000));
  if(disconnect&&!down&&step>=400){down=true;host.ready=false;for(const p of host.pending.values()){clearTimeout(p.timer);p.reject(Error('disconnect'));}host.pending.clear();for(const p of host.waiting)p.reject(Error('disconnect'));host.waiting=[];}
  if(disconnect&&!up&&step>=460){up=true;host.ready=true;host.generation='two';host.observationGeneration='two';for(const a of s.data.agents)m.invalidate(a.id);}
  for(const j of jobs.filter(j=>j.at<=now)){jobs.splice(jobs.indexOf(j),1);j.resolve();}
  if(now>=nextTick){m.refreshExpired(now-(previous?60000:0));nextTick+=30000;}
  // Let actual fs/SQLite promises settle without advancing virtual time.
  await new Promise(r=>setTimeout(r,2));
  for(const a of s.data.agents){const age=now-Date.parse(a.lastCheckedAt);maxAge=Math.max(maxAge,age);if(age>300000){expired++;assert.equal(currentExecution(a,{host}),null);}const values=updates.get(a.id)||new Set();values.add(a.lastCheckedAt);updates.set(a.id,values);if(!host.ready)assert.equal(currentExecution(a,{host}),null);}
 }
 // Finish already admitted reads at frozen time, including pending persist.
 for(let i=0;i<100&&m.running.size;i++){for(const j of jobs.splice(0))j.resolve();await new Promise(r=>setTimeout(r,2));}
 const result={count,commandMs,delay,fail,disconnect,previous,maxAge,expired,peak,commands,saves,updates:Math.min(...[...updates.values()].map(x=>x.size-1))};
 assert.equal(f.sent.length,0);assert(peak<=2);assert(saves>0);assert(commands>count*3);assert(!m.error,m.error);m.close();t.mock.timers.reset();console.log(JSON.stringify(result));return result;
}
test('full ten-Agent multi-command observation retains margin across tick phases and renewal cycles',async t=>{
 const r=await pipeline(t);assert(r.maxAge<=270000);assert.equal(r.expired,0);assert(r.updates>=4);
});
test('twenty Agents with one slow/failing peer retain bounded capacity and progress',async t=>{
 const r=await pipeline(t,{count:20,commandMs:1000,delay:true,fail:true,phase:1000});assert(r.maxAge<280000);assert.equal(r.expired,0);assert(r.updates>=3);
});
test('host disconnect is unknown; reconnect resumes existing reads without send',async t=>{
 const r=await pipeline(t,{disconnect:true});assert(r.updates>=3);
});

test('prior 60-second lead has less margin on the same production pipeline',async t=>{const r=await pipeline(t,{previous:true});assert(r.maxAge>=280000);});
test('overload is observed as expired rather than hidden by the earlier refresh',async t=>{const r=await pipeline(t,{commandMs:10000});assert(r.expired>0);});
