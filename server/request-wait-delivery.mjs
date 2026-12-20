import {transitionDelivery} from './state/auxiliary.ts';
import {applyGraph} from './unified-requests.mjs';
const normal=r=>r?.runModel?.state.kind==='ended'&&r.runModel.state.outcome==='normal'&&!r.runModel.supersededBy&&r.runModel.facts.some(f=>f.type==='input')&&r.runModel.facts.some(f=>f.type==='terminal'&&f.outcome==='normal');
const outcome=r=>!r?'pending':r.runModel.state.kind==='unconfirmed'||r.runModel.state.outcome==='unconfirmed'?'unconfirmed':r.runModel.state.kind==='ended'?r.runModel.state.outcome==='normal'?'delivered':'failed':'queued';
export function waitMessage(material){return '担当からの待ち通知です。成果完了・子結果処理済み・追加許可ではありません。同じ待ちの通知へ反射的に通知を返さず、必要な対応がある場合だけ通常followupしてください。自由文の待ち対象は宛先ではありません。外部相手への連絡は依頼元が許可範囲を確認して判断してください。\n'+material.waits.map(w=>'理由: '+w.reason+' / 対象: '+w.target+' / 再開契機: '+w.resumeOn+' / 確認時刻: '+new Date(w.checkAt).toISOString()).join('\n')+'\n\n担当の正常応答:\n'+material.output;}
// The wait intent is saved with the wait. Only native normal reply releases it;
// no result/submission is invented and no arbitrary target is interpreted.
export function settleWaitDelivery(flow,q){
 let changed=false;
 for(const w of q.requestGraph.nodes){
  if(w.replyContract!==6)continue;
  const waits=(w.waits||[]).filter(x=>x.notification),r=flow.run(w.currentRunId);
  const pending=waits.filter(x=>x.resolvedAt===undefined&&x.notification.status==='pending');
  if(pending.length&&['waiting','review'].includes(w.state.kind)&&normal(r)){
   const id='waiting:'+w.id+':'+r.id,material={workId:w.id,runId:r.id,waits:pending.map(({notification,...rest})=>rest),output:r.output||''};
   if(w.parentId){
    const parent=flow.work(q,w.parentId);
    if(!['active','waiting','review'].includes(parent.state.kind)){for(const x of pending)x.notification={...x.notification,status:'failed',reason:'parent-scope-closed'};changed=true;continue;}
    if(!parent.inbox.some(i=>i.id===id))applyGraph(flow.d.data,q,{type:'supplement',actor:'program',requestId:parent.id,input:{id,kind:'supplement',text:waitMessage(material),createdAt:new Date().toISOString(),attempts:[]}});
   }else if(q.conversationId){flow.d.conversations.deliver(flow.d.conversations.record(q.conversationId),q,id,'waiting',material);}
   else {
    // The human request feed is the formal recipient; no Agent address is inferred.
    const reports=w.metadata.reporting.reports;
    if(!reports.some(e=>e.id===id))reports.push({id,kind:'waiting',material,at:new Date().toISOString(),notification:transitionDelivery(undefined,{type:'prepare',id})});
   }
   // applyGraph replaces nodes; resolve current copies before recording receipt.
   for(const x of flow.work(q,w.id).waits.filter(x=>pending.some(p=>p.id===x.id)))x.notification={...x.notification,deliveryId:id,status:'queued'};
   changed=true;
  }
  for(const x of flow.work(q,w.id).waits||[]){
   const n=x.notification;if(!n?.deliveryId)continue;
   let status,reason;
   if(w.parentId){const i=flow.work(q,w.parentId).inbox.find(i=>i.id===n.deliveryId);const target=flow.run(i?.attempts.at(-1));status=i?.handledBy?'delivered':target?outcome(target):'queued';reason=target?.runModel.state.reason;}
   else if(q.conversationId){const e=flow.d.conversations.record(q.conversationId).deliveries.find(e=>e.id===n.deliveryId),target=e&&flow.run(e.runId);status=outcome(target);reason=target?.runModel.state.reason;}
   else {const event=flow.work(q,w.id).metadata.reporting.reports.find(e=>e.id===n.deliveryId);status=event?.notification?.status==='sent'?'delivered':event?.notification?.status||'pending';reason=event?.notification?.reason;}
   if(n.status!==status||n.reason!==reason){x.notification={...n,status,reason};changed=true;}
  }
 }
 return changed;
}

// Direct human-origin work uses the existing human notification transport. Disabled
// or unknown transport stays visible; saving a report never claims human receipt.
export async function notifyHumanWaits(flow,requests){
 for(const q of requests.filter(q=>!q.integrity&&!q.conversationId))for(const w of q.requestGraph.nodes.filter(w=>!w.parentId))for(const e of w.metadata.reporting?.reports||[]){
  if(e.kind!=='waiting'||!['pending','attempting'].includes(e.notification?.status))continue;
  await flow.d.locked('notify:'+e.id,async()=>{
   const claimed=await flow.d.persist(async()=>{
    if(e.notification.status==='attempting'){e.notification=transitionDelivery(e.notification,{type:'unknown',reason:'restart-during-wait-notification'});await flow.d.save();return false;}
    if(e.notification.status!=='pending')return false;
    e.notification=transitionDelivery(e.notification,{type:'claim',at:new Date().toISOString()});await flow.d.save();return true;
   });if(!claimed)return;
   try{const result=await flow.d.notifier.enqueue({id:e.id,role:'assistant',kind:'request',projectId:q.projectId,agentId:w.assignee,eventAt:Date.parse(e.at),content:waitMessage(e.material)});await flow.d.persist(async()=>{e.notification=transitionDelivery(e.notification,{type:'result',result});await flow.d.save();});}
   catch{await flow.d.persist(async()=>{e.notification=transitionDelivery(e.notification,{type:'unknown',reason:'wait-notification-outcome-unknown'});await flow.d.save();});}
  });
 }
}
