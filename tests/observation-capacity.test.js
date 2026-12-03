import test from 'node:test';
import assert from 'node:assert/strict';
import {EventMonitor} from '../server/event-monitor.mjs';
import {observationMaxAge} from '../server/agent-lifecycle.mjs';

// Virtual time: actual eligibility reader + existing drain/coalescing, with a
// two-command host represented by two observation slots (cost is total service).
async function simulate({legacy=false,count=10,cost=6000,cycles=4,offline=false,fail=false,phase=30000}={}){
 let now=1000000,peak=0,reads=0;const waiting=[],active=[],agents=Array.from({length:count},(_,i)=>({id:String(i),tabId:'t'+i,connection:{connectionType:'local'},lastCheckedAt:new Date(now).toISOString(),agentModel:{intent:null}}));
 const host={ready:!offline,close(){}};const d={data:{agents,runs:[]},locked:(_,fn)=>fn(),progress:async()=>{},observe:a=>new Promise(resolve=>{waiting.push({a,resolve});pump();})};
 const pump=()=>{while(active.length<2&&waiting.length){active.push({...waiting.shift(),at:now+cost});peak=Math.max(peak,active.length);}};
 const m=new EventMonitor(d);m.hosts.set('local',host);
 // Remove only the real 100ms burst debounce; admission and drain are production.
 m.invalidate=id=>{if(m.closed)return;m.dirty.add(id);if(m.running.has(id))return;m.running.add(id);void m.drain(id);};
 if(legacy)m.refreshExpired=t=>{const due=agents.filter(a=>host.ready&&!m.running.has(a.id)&&t-Date.parse(a.lastCheckedAt)>=240000).sort((a,b)=>Date.parse(a.lastCheckedAt)-Date.parse(b.lastCheckedAt));for(const a of due.slice(0,2))m.invalidate(a.id);};
 const start=now,end=now+cycles*300000;let nextTick=start+phase,maxAge=0,expired=0;const completions=[];
 while(now<end){
  now=Math.min(nextTick,active[0]?.at??Infinity,end);
  maxAge=Math.max(maxAge,...agents.map(a=>now-Date.parse(a.lastCheckedAt)));
  if(agents.some(a=>now-Date.parse(a.lastCheckedAt)>observationMaxAge))expired++;
  while(active.length&&active[0].at<=now){const x=active.shift();x.a.lastCheckedAt=new Date(now).toISOString();x.a.failed=fail&&x.a.id==='0';reads++;completions.push({id:x.a.id,at:now-start});x.resolve({changed:false});pump();}
  await new Promise(r=>setImmediate(r));
  if(nextTick===now){m.refreshExpired(now);nextTick+=30000;}
 }
 const result={count,cost,cycles,reads,maxAge,expired,peak,completions,pending:m.running.size};m.close();return result;
}
test('10 simultaneous agents: old admission cap repeatedly exceeds TTL; all-due fits unchanged transport budget',async()=>{
 const old=await simulate({legacy:true}),fixed=await simulate({phase:29000});assert(old.maxAge>=360000);assert(old.expired>1);assert.equal(fixed.expired,0);assert(fixed.maxAge<=300000);assert.equal(fixed.peak,2);assert(fixed.reads>=40);console.log(JSON.stringify({old:{maxAge:old.maxAge,expired:old.expired,reads:old.reads},fixed:{maxAge:fixed.maxAge,expired:fixed.expired,reads:fixed.reads}}));
});
test('19 agents with two-second reads, failures and several renewal cycles do not starve',async()=>{
 const fixed=await simulate({count:19,cost:2000,cycles:5,fail:true});assert.equal(fixed.expired,0);assert.equal(fixed.peak,2);
 for(let id=0;id<19;id++)assert(fixed.completions.filter(x=>x.id===String(id)).length>=5);
});
test('slow transport and offline hosts remain honestly expired, never promoted by scheduling',async()=>{
 const slow=await simulate({cost:30000,cycles:2}),offline=await simulate({offline:true,cycles:2});assert(slow.expired>0);assert.equal(slow.peak,2);assert.equal(offline.reads,0);assert(offline.expired>0);
});
