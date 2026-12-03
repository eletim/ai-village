// Bounded read refreshes driven by SelfCheck's existing tick; no timer of its own.
export const budgets={remote:{ttl:300000,refresh:240000},distribution:{ttl:3600000,refresh:1800000},storage:{ttl:86400000,refresh:21600000}};
export class CheckRefresh {
 constructor(owner,{budgetMs=30000}={}){this.owner=owner;this.budgetMs=budgetMs;this.attempts=new Map();this.forced=new Set();this.firstSeen=new Map();this.cursor=0;}
 request(jobs){for(const j of jobs)this.forced.add(j.key);}
 due(j,now){const a=this.attempts.get(j.key);return this.forced.has(j.key)||!a||a.signature!==j.signature||now-a.at>=(a.ok?j.refresh:60000);}
 waiting(key,now){return !this.attempts.has(key)&&now-(this.firstSeen.get(key)??now)<300000;}
 run(jobs){
  const s=this.owner;if(s.closed||s.paused)return Promise.resolve();
  for(const j of jobs)if(!this.firstSeen.has(j.key))this.firstSeen.set(j.key,s.clock());
  if(this.pending)return this.pending;
  const selected=[],hosts=new Set(),length=jobs.length;
  for(let n=0;n<length&&selected.length<2;n++){
   const i=(this.cursor+n)%length,j=jobs[i];
   if(!hosts.has(j.host)&&this.due(j,s.clock())&&j.ready()){selected.push(j);hosts.add(j.host);}
  }
  if(!selected.length)return Promise.resolve();
  this.cursor=(jobs.indexOf(selected.at(-1))+1)%length;
  const abort=new AbortController();this.abort=abort;const timer=setTimeout(()=>abort.abort(),this.budgetMs);timer.unref();
  for(const j of selected)this.forced.delete(j.key);
  this.pending=Promise.all(selected.map(async j=>{
   let ok=false;try{ok=await j.run(abort.signal);}catch{}
   // A new generation/configuration arriving while awaiting I/O is still due.
   this.attempts.set(j.key,{at:s.clock(),signature:j.signature,ok:!!ok});
  })).finally(()=>{clearTimeout(timer);this.pending=null;});return this.pending;
 }
 close(){this.abort?.abort();}
}
