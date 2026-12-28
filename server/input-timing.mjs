import {appendAudit} from './audit-log.mjs';
const fail=message=>{throw Object.assign(Error(message),{status:400});};
// Diagnostic observations only. Never mutate runs, dispatch, or persist input text.
export class InputTiming {
 constructor(d,{write=entry=>appendAudit(d.dir,'input-timing.jsonl',entry),clock=Date.now}={}){this.d=d;this.write=write;this.clock=clock;this.seen=new Set();}
 async record(r,event,fields={}){
  if(!r?.conversationId||r.conversationSource?.kind!=='human')return;
  const key=r.id+':'+event;if(this.seen.has(key))return;this.seen.add(key);if(this.seen.size>3000)this.seen.delete(this.seen.values().next().value);
  await this.write({at:new Date(this.clock()).toISOString(),runId:r.id,agentId:r.agentId,event,...fields});
 }
 response(res,r,started){res.once('finish',()=>{void this.record(r,'http-response-finished',{status:res.statusCode,serverElapsedMs:Math.round(performance.now()-started)}).catch(()=>console.error('Input timing observation could not be saved'));});}
 async browser(x){
  if(!x||Object.keys(x).some(k=>!['requestId','agentId','event','elapsedMs'].includes(k))||typeof x.requestId!=='string'||typeof x.agentId!=='string'||!['http-response-observed','input-render-frame'].includes(x.event)||!Number.isFinite(x.elapsedMs)||x.elapsedMs<0||x.elapsedMs>3600000)fail('Invalid input timing observation');
  const r=this.d.data.runs.find(r=>r.requestId===x.requestId&&r.agentId===x.agentId&&r.conversationId&&r.conversationSource?.kind==='human');
  if(!r)fail('Saved human conversation input required');
  await this.record(r,x.event,{browserElapsedMs:Math.round(x.elapsedMs)});return {recorded:true};
 }
}
