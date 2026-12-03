import {diagnosticRegistrationIntact} from './diagnostic-purpose.mjs';
import {accepted} from './run-lifecycle.mjs';
import {createHash} from 'node:crypto';
import {applyGraph} from './unified-requests.mjs';
import {reconcileEpisodes} from './self-check.mjs';
const digest=q=>createHash('sha256').update(JSON.stringify([q.instruction,q.requestedBy,q.purposeId,q.requestGraph?.nodes[0]?.metadata?.diagnosticPurpose])).digest('hex');
export function diagnosticPurposeValid(d,q,w){
 const g=w?.metadata?.diagnosticPurpose,source=g&&d.flow.run(g.humanRunId);
 return !!g&&g.kind==='village-read-report'&&w.parentId===null&&g.assignee===w.assignee&&q.conversationId===source?.conversationId&&source?.conversationSource?.kind==='human'&&q.requestedBy?.authorization?.runId===source.id&&q.requestedBy.authorization.quote===g.quote&&source.instruction.includes(g.quote)&&accepted(source)&&q.requestedBy.agentId===source.agentId&&diagnosticRegistrationIntact(d,q,g);
}
export function diagnosticBinding(q,w,r){return {requestId:q.id,workId:w.id,assignee:w.assignee,actorRunId:r.id,permission:digest(q)};}
export function diagnosticAuthority(d,q,w,b){
 if(!q||!w||!diagnosticPurposeValid(d,q,w))return false;
 const visited=new Set();let parent=w;while(parent){if(visited.has(parent.id)||parent.state.kind==='withdrawn')return false;visited.add(parent.id);if(parent.parentId===null)break;parent=q.requestGraph.nodes.find(n=>n.id===parent.parentId);if(!parent)return false;}
 return !!b&&!q.integrity&&w.state.kind==='active'&&w.assignee===b.assignee&&b.requestId===q.id&&b.workId===w.id&&b.permission===digest(q)&&w.runAgents[b.actorRunId]===b.assignee&&d.data.agents.some(a=>a.id===b.assignee&&!a.deletedAt&&a.agentModel?.intent!=='stop');
}
export function diagnosticInputsIntact(d,r,{allowOwnReservationRetirement=false}={}){
 if(!r.humanRequestId)return true;const q=d.data.requests.find(q=>q.id===r.humanRequestId),w=q?.requestGraph?.nodes.find(w=>w.id===r.workId);
 return (r.inboxBatch||[]).every(id=>{const i=w?.inbox?.find(i=>i.id===id);const ownRetirement=allowOwnReservationRetirement&&w?.selfResume?.history.some(e=>e.kind==='cancelled'&&e.actorRunId===r.id&&e.reservation.id===id&&['replaced','agent-cancelled'].includes(e.reason));return !i?.diagnostic||((!i.retiredBy||ownRetirement)&&diagnosticAuthority(d,q,w,i.diagnostic.binding));});
}
export function isDiagnosticRun(d,r){const q=d.data.requests.find(q=>q.id===r?.humanRequestId),w=q?.requestGraph?.nodes.find(w=>w.id===r.workId);return !!w&&(r.inboxBatch||[]).some(id=>w.inbox?.some(i=>i.id===id&&i.diagnostic));}
// Uses the existing request transaction, inbox and delivery pump, not another scheduler.
export async function reconcileDiagnosticReservation(d,q,w,checks,now){
 return d.units.run(q.id,()=>d.locked('request-graph',()=>{
  // A healthy/unchanged tick must not checkpoint the village's entire history.
  const existing=w.selfResume?.diagnostics;
  if(!existing||!diagnosticAuthority(d,q,w,existing.binding))return;
  const next=reconcileEpisodes(existing.episodes,checks.filter(c=>!['monitor','self-check'].includes(c.root)),now);
  const latest=d.flow.run(w.currentRunId),c=w.selfResume.current;
  const canDeliver=c?.event==='self-check'&&c.status==='scheduled'&&latest?.runModel?.state.kind==='ended'&&latest.runModel.state.outcome==='normal'&&(existing.deliveries||[]).filter(t=>now-t<3600000).length<4&&Object.values(next).some(e=>!e.resolvedAt&&!e.deliveryId);
  if(!canDeliver&&JSON.stringify(next)===JSON.stringify(existing.episodes))return;
  return d.persist(async()=>{
  if(d.selfCheck?.closed||d.selfCheck?.paused)return;
  const s=w.selfResume,c=s?.current;if(!s?.diagnostics)return;
  if(!diagnosticAuthority(d,q,w,s.diagnostics.binding)){return;}
  const before=JSON.stringify(s.diagnostics),diag=s.diagnostics;
  diag.episodes=reconcileEpisodes(diag.episodes,checks.filter(c=>!['monitor','self-check'].includes(c.root)),now);
  const pending=Object.values(diag.episodes).filter(e=>!e.resolvedAt&&!e.deliveryId);
  // One report can point to a live evidence view; new evidence is not claimed
  // until its own input is committed. No steering or replay of a busy run.
  const latest=d.flow.run(w.currentRunId),active=latest&&['queued','sent','running'].includes(latest.runModel?.state.kind);
  const normal=latest?.runModel?.state.kind==='ended'&&latest.runModel.state.outcome==='normal';
  const recent=(diag.deliveries||[]).filter(t=>now-t<3600000);
  if(pending.length&&c?.event==='self-check'&&c.status==='scheduled'&&!active&&normal&&recent.length<4){
   const selected=pending.slice(0,32),id=c.id;
   for(const e of selected)e.deliveryId=id;
   c.status='delivered';s.version++;s.history.push({kind:'delivered',version:s.version,reservation:{...c}});diag.deliveries=[...recent,now];
   applyGraph(d.data,q,{type:'supplement',actor:'program',requestId:w.id,input:{id,kind:'supplement',text:'村の診断観測です。人間からの追加許可ではありません。village self-check statusのJSON引数 {keys:[下記checksのkey]} で対象の最新保存証拠を読取り（256件ずつ。missingKeysは正常の証明ではありません）、診断・読取・報告だけを行い、修復・再送・Agent操作を行わないでください。報告後はselfResumeのevent:self-checkを再登録してrespond、停止する場合だけfinishしてください。\n'+JSON.stringify(selected.map(e=>({key:e.key,episode:e.number,checks:e.checks}))),createdAt:new Date(now).toISOString(),attempts:[]}});
   const input=w.inbox.find(i=>i.id===id);input.diagnostic={binding:structuredClone(diag.binding),episodes:selected.map(e=>({key:e.key,number:e.number}))};

  }
  // Bound resolved evidence; unresolved overflow remains visible, never claimed.
  const saved=w.selfResume.diagnostics;
  const resolved=Object.values(saved.episodes).filter(e=>e.resolvedAt).sort((a,b)=>b.resolvedAt-a.resolvedAt);
  for(const e of resolved.slice(32))delete saved.episodes[e.key];
  if(before!==JSON.stringify(saved)){q.revision++;await d.save();}
 },[q]);
 }));
}
