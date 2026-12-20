import {transitionReportDelivery} from './state/auxiliary.ts';
import {rootNode,applyGraph} from './unified-requests.mjs';
import {latest} from './state/requests.ts';
import {runState} from './run-lifecycle.mjs';
// Result delivery is a boundary policy. All workers submit the same way;
// report generation never replaces the work result or its current execution.
export async function settleHumanDelivery(flow,q){
 const w=rootNode(q),s=latest(w);
 if(w.recipient?.kind!=='human'||!(w.state.kind==='submitted'||w.replyContract===6&&w.state.kind==='completed'&&w.resultDelivery?.status==='pending')||!s)return;
 // Contract 6 already saved the final native result atomically. The legacy
 // synthetic report run must not reopen or re-execute a completed scope.
 if(q.reportMode&&w.replyContract!==6){
  if(!q.report){
   if(!flow.d.data.agents.some(a=>a.id===w.assignee))return;
   q.report=transitionReportDelivery(q.report,{type:'prepare',sourceRunId:s.runId,at:new Date().toISOString()});
   const r=flow.enqueue(q,w,flow.reportPrompt(q),'final-report:'+s.id,'report',{phase:'report',attachments:[],travelContexts:[]});q.report=transitionReportDelivery(q.report,{type:'assign',runId:r.id});
  }
  const report=flow.run(w.reportRunId);
  if(!report||runState(report)!=='completed')return;
 }
 applyGraph(flow.d.data,q,{type:'deliver-human',actor:'program',requestId:w.id,resultId:s.id});
}
