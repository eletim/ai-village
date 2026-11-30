import {diagnosticInputsIntact,diagnosticPurposeValid} from './self-check-reservation.mjs';
// Read existing report receipts and immutable event inputs. No notification ledger:
// Conversations.deliver persists report:<id> with its secretary run atomically.
export function diagnosticReports(d,q,w){
 if(q.integrity||w.state.kind!=='active'||!diagnosticPurposeValid(d,q,w))return [];
 const seen=new Set(),out=[];
 for(const report of w.metadata.reporting?.reports||[]){
  if(report.kind!=='progress')continue;
  const run=d.flow.run(report.actorRunId);
  if(!run||run.humanRequestId!==q.id||run.workId!==w.id||w.runAgents[run.id]!==w.assignee||!diagnosticInputsIntact(d,run,{allowOwnReservationRetirement:true}))continue;
  const receipt=q.requestGraph.operations.some(o=>{
   try{const p=JSON.parse(o.payload);return p.type==='report'&&p.actor==='agent'&&p.workId===w.id&&p.actorRunId===run.id&&p.kind==='progress'&&p.text===report.text&&JSON.stringify(o.receipt)===JSON.stringify(report);}catch{return false;}
  });
  if(!receipt)continue;
  const inputs=(run.inboxBatch||[]).map(id=>w.inbox.find(i=>i.id===id)).filter(i=>i?.diagnostic?.episodes?.length&&i.source?.actor==='program'&&i.attempts.includes(run.id));
  for(const input of inputs){
   if(seen.has(input.id))continue;
   seen.add(input.id);
   out.push({...report,diagnostic:{inputId:input.id,episodes:input.diagnostic.episodes}});
  }
 }
 return out;
}
