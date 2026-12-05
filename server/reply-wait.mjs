import {agentControls} from './agent-lifecycle.mjs';
import {latest,handled} from './state/requests.ts';
import {runState} from './run-lifecycle.mjs';
const unavailable=a=>!a||a.deletedAt||a.agentModel&&(['unknown','terminated','stopping'].includes(agentControls(a).state)||agentControls(a).connectionState==='unknown');
// Read-only, work-scoped projection. Never use Agent-wide waiting for delivery.
export function replyWait(data,q,w){
 if(q.integrity||w.replyContract!==5)return {pending:false,automatic:false,children:[]};
 const children=q.requestGraph.nodes.filter(c=>c.parentId===w.id&&!c.replacementId).flatMap(c=>{
  if(c.planned&&c.state.kind==='withdrawn')return [];
  const r=data.runs.find(r=>r.id===c.currentRunId),s=latest(c);
  if(s&&handled(w,s)&&!c.inbox?.some(i=>!i.handledBy&&!i.retiredBy)&&!c.conversationWait&&c.selfResume?.current?.status!=='scheduled')return [];
  if(!r&&c.state.kind==='withdrawn')return [];
  const state=r&&runState(r),blocked=!r||['awaiting_input','terminated','failed','interrupted'].includes(state)||!!c.conversationWait||c.planned||(!s&&unavailable(data.agents.find(a=>a.id===c.assignee)));
  return [{workId:c.id,runId:r?.id,resultId:s?.id,version:s?.version,blocked,reason:blocked?'attention':s?'result-pending':'reply-pending'}];
 });
 return {pending:children.length>0,automatic:children.length>0&&children.every(c=>!c.blocked)&&!unavailable(data.agents.find(a=>a.id===w.assignee)),children};
}
export function ordinaryReplyDeliverable(data,q,w,r){
 // Failures are evidence, not ordinary progress, and must remain deliverable.
 if(w.replyContract!==5||r?.responseMode!=='ordinary-coordinator'||runState(r)!=='completed')return true;
 return w.currentRunId===r.id&&!w.invalidatedRuns.includes(r.id)&&!replyWait(data,q,w).pending;
}
export function agentReplyWait(data,agent){
 const work=[];
 for(const q of data.requests||[])for(const w of q.requestGraph?.nodes||[]){
  if(w.state.kind!=='active')continue;
  const owner=w.assignee===agent.id||q.conversationId&&w.parentId===null&&data.conversations?.some(c=>c.id===q.conversationId&&c.agentId===agent.id);
  if(owner){const wait=replyWait(data,q,w);if(wait.pending)work.push({workId:w.id,...wait});}
 }
 return {pending:work.length>0,automatic:work.length>0&&work.every(w=>w.automatic),work};
}
