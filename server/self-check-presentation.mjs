import {diagnosticAuthority} from './self-check-reservation.mjs';
import {runtimeGate} from './conversation-status.mjs';
// Diagnostic route details remain an API read projection. Human footer notices
// have no consumer after footer removal and are no longer collected.
export function selfCheckPresentation(d,registrations,checks){
 const investigations=[],data=d.data;
 const live=a=>a&&!a.deletedAt&&a.agentModel?.intent!=='stop';
 const conversations=new Map((data.conversations||[]).map(c=>[c.id,c]));
 const agents=new Map((data.agents||[]).map(a=>[a.id,a]));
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
 // Retain the retired public field shape without collecting footer notices.
 return {notices:[],investigations};
}
