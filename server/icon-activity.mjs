import {runtimeGate} from './conversation-status.mjs';
import {purposeLeaf} from './conversation-purpose.mjs';
// Read-only projection over projectState(), before any transport trims evidence.
// An open record or an ended response alone never establishes continuation.
export function ongoingWork(data,agent){
 const runs=new Map(data.runs.map(r=>[r.id,r]));
 // Controls already come from projectState; do not rederive from redacted DTOs.
 const available=id=>{const a=data.agents.find(a=>a.id===id);return !!a&&runtimeGate({...a,agentModel:undefined}).code==='ready';};
 const live=r=>!!r&&!r.queueCancelledAt&&!r.runModel?.supersededBy&&available(r.agentId)&&['queued','running'].includes(r.runModel?.state.kind);
 const normal=r=>r?.runModel?.state.kind==='ended'&&r.runModel.state.outcome==='normal'&&!r.runModel.supersededBy;
 if(!available(agent.id))return false;
 if(data.runs.some(r=>r.agentId===agent.id&&live(r)))return true;
 for(const q of data.requests||[]){
  if(q.integrity||['completed','cancelled','withdrawn'].includes(q.status))continue;
  if(q.conversationId&&purposeLeaf(data,q).id!==q.id)continue;
  const nodes=q.requestGraph?.nodes||[];
  const continuing=(w,seen=new Set())=>{
   if(seen.has(w.id)||w.planned||w.replacementId||w.state.kind!=='active'||!available(w.assignee))return false;
   seen=new Set(seen).add(w.id);
   const r=runs.get(w.currentRunId);
   if(live(r))return true;
   // Failed/unconfirmed runs and review holds do not promise an automatic retry.
   if(!normal(r)||w.state.review?.length)return false;
   const reason=q.waiting?.[w.id];
   if(['self-resume','input-pending','result-delivery'].includes(reason))return true;
   return reason==='dependencies'&&nodes.some(c=>c.parentId===w.id&&continuing(c,seen));
  };
  const secretary=q.conversationId&&data.conversations?.some(c=>c.id===q.conversationId&&c.agentId===agent.id);
  if(nodes.some(w=>(w.assignee===agent.id||secretary&&!w.parentId)&&continuing(w)))return true;
 }
 return false;
}
