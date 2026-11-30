import {RuntimeReader} from './runtime-reader.mjs';
import {hostKey} from './host-events.mjs';
// Historical evidence is explicitly tagged and cannot be passed off as current
// tab identity. Reading never closes tracking, changes run outcomes, or resends.
export async function readTrackedHistory(d,a,run){
 if(run.agentId!==a.id||!run.sessionId)throw Error('履歴sessionの所属が確認できません');
 const host=d.monitor?.hosts.get(hostKey(a));if(!host?.ready)return {kind:'historical-session',runId:run.id,sessionId:run.sessionId,available:false,reason:'connection-unconfirmed'};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);timer.unref();
 let snapshot;try{d.runtimeReader ||= new RuntimeReader(d.dir);snapshot=await d.runtimeReader.read(a,{agentSessionId:run.sessionId},(_agent,args)=>host.executeRead(args,{signal:controller.signal}));}finally{clearTimeout(timer);}
 return {kind:'historical-session',runId:run.id,sessionId:run.sessionId,observedAt:new Date().toISOString(),available:snapshot.available===true,snapshot};
}
