// Presentation only: execution and unfinished work are independent facts.
// Keep warning/lifecycle states on their existing palette.
const unfinishedJobs=new Set(['evaluating','human-question','working','pending','queued','blocked','attention','question','returning','delivery-failed','receipt-pending','unknown','quarantined']);
export function hasOngoingWork(agent,requests=[]){
 const assigned=requests.some(q=>!['completed','cancelled','withdrawn'].includes(q.status)&&
  (q.requestGraph?.nodes||[]).some(w=>w.assignee===agent.id&&!w.planned&&['active','submitted'].includes(w.state?.kind)));
 const conversation=(agent.conversationWork?.jobs||[]).some(j=>unfinishedJobs.has(j.code));
 return assigned||conversation||agent.replyWait?.automatic===true;
}
export function iconActivity(agent,state,requests=[]){
 if(['busy','running'].includes(state))return 'running';
 if(!['idle','completed','reply_wait'].includes(state))return '';
 return agent.ongoingWork===true||hasOngoingWork(agent,requests)?'ongoing':'idle';
}
