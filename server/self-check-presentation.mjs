import {diagnosticAuthority} from './self-check-reservation.mjs';
import {conversationJob,runtimeGate} from './conversation-status.mjs';
// A read projection of existing work, authority and observations. Never a new
// incident lifecycle; a diagnostic verdict alone is not a request to the human.
export function selfCheckPresentation(d,registrations,checks,activeRuns){
 const notices=[],investigations=[],data=d.data;
 const link=c=>({conversationId:c.id,agentId:c.agentId});
 const live=a=>a&&!a.deletedAt&&a.agentModel?.intent!=='stop';
 const conversations=new Map((data.conversations||[]).map(c=>[c.id,c]));
 const agents=new Map((data.agents||[]).map(a=>[a.id,a]));
 for(const c of conversations.values()){
  if(!live(agents.get(c.agentId)))continue;
  // Only saved question candidates need the shared purpose projection. Do not
  // build every historical job or reinterpret report text as human authority.
  const ids=new Set((c.purposeDecisions||[]).filter(x=>x.kind==='question').map(x=>x.purposeId));
  for(const id of ids){
   const q=data.requests.find(q=>q.id===id&&q.conversationId===c.id);if(!q||q.integrity)continue;
   const j=conversationJob(data,q);
   if(j.code==='human-question')notices.push({kind:'question',text:j.questionText,context:data.projects?.find(p=>p.id===c.projectId)?.name||'秘書の確認事項',...link(c)});
  }
 }
 for(const [qid,wid] of registrations){
  const q=data.requests.find(q=>q.id===qid),w=q?.requestGraph?.nodes.find(w=>w.id===wid),a=agents.get(w?.assignee);
  // Retired work and retained stopped/test agents are not a current reporting route.
  if(!w||w.state.kind!=='active'||!live(a))continue;
  const c=conversations.get(q.conversationId),secretary=agents.get(c?.agentId),r=d.flow.run(w.currentRunId),s=w.selfResume?.current;
  const valid=diagnosticAuthority(d,q,w,w.selfResume?.diagnostics?.binding);
  const working=valid&&r?.runModel?.state.kind==='running';
  const waiting=valid&&s?.event==='self-check'&&s.status==='scheduled'&&r?.runModel?.state.kind==='ended'&&r.runModel.state.outcome==='normal';
  const queued=valid&&['queued','sent'].includes(r?.runModel?.state.kind);
  const stalled=queued&&checks.some(c=>c.id==='queue'&&c.subject===r.id&&c.state==='abnormal');
  const secretaryReady=live(secretary)&&runtimeGate(secretary).code==='ready';
  const state=!valid?'unconfirmed':!secretaryReady?'report-unconfirmed':working?'working':stalled?'receipt-unconfirmed':waiting?'waiting':queued?'queued':'not-waiting';
  const labels={'receipt-unconfirmed':'診断担当への入力が長く受付待ちです',unconfirmed:'診断の現在の許可・担当の対応付けを確認できません','report-unconfirmed':'秘書への報告経路を確認できません',working:'診断担当が受付済みの作業を実行中',waiting:'診断のイベント待ち',queued:'診断担当への受付待ち','not-waiting':'診断のイベント待ち予約を確認できません'};
  investigations.push({name:a.name,state,text:labels[state],pending:Object.values(w.selfResume?.diagnostics?.episodes||{}).filter(e=>!e.resolvedAt&&!e.deliveryId).length});
 }
 if(investigations.length&&!investigations.some(i=>['working','waiting','queued'].includes(i.state)))notices.push({kind:'reporting',text:'自動の診断報告を確認できません。管理担当への確認が必要です。'});
 // A real saved conversation waiting beyond the existing queue verdict, with
 // no usable secretary, must remain visible even without a diagnostic binding.
 for(const r of activeRuns.values()){
  const c=conversations.get(r.conversationId),a=agents.get(c?.agentId);
  if(!c||!live(a)||r.runModel.state.kind!=='queued'||!checks.some(x=>x.id==='queue'&&x.subject===r.id&&x.state==='abnormal')||runtimeGate(a).code==='ready')continue;
  if(!notices.some(n=>n.kind==='delivery'&&n.conversationId===c.id))notices.push({kind:'delivery',text:a.name+'への入力が受付待ちです。応答できる状態を確認できません。再送せず、会話の状況を確認してください。',...link(c)});
 }
 // These are the existing service/reporting boundaries, not an allowlist of
 // agent incidents. A pending bootstrap observation does not prove failure.
 if(checks.some(c=>['monitor','persistence','notification-journal','notification-backlog'].includes(c.id)&&c.state==='abnormal'&&!c.refreshPending))notices.push({kind:'service',text:'村の保存・観測・通知のいずれかに支障があります。管理担当への確認が必要です。'});
 return {notices,investigations};
}
