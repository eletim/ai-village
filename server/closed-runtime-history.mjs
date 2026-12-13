import {createHash} from 'node:crypto';
import {requestStatus} from './request-lifecycle.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function closedRuntimeHistory(data,a){
 if(a.provider!=='claude'||a.connection?.connectionType!=='local'||a.managedSlot)throw Error('限定移行は旧ローカルClaudeだけに対応します');
 const runs=data.runs.filter(r=>r.agentId===a.id);
 if(runs.some(r=>r.runModel?.state.kind!=='ended'||r.unknownSince&&!r.unknownResolvedAt||r.runModel?.facts?.some(f=>f.type==='dispatch')&&!r.runModel.facts.some(f=>['transport-ack','input'].includes(f.type))))throw Error('追跡中・受付不明の実行は移行できません');
 const requests=data.requests.filter(q=>q.requestGraph?.nodes.some(w=>w.assignee===a.id)||runs.some(r=>r.humanRequestId===q.id));
 if(requests.some(q=>requestStatus(q)!=='completed'||q.requestGraph.nodes.some(w=>w.assignee===a.id&&(!['completed','withdrawn'].includes(w.state.kind)||['scheduled','delivered'].includes(w.selfResume?.current?.status)))))throw Error('旧依頼全体と担当作業の終了が必要です');
 if(runs.some(r=>!requests.some(q=>q.id===r.humanRequestId)))throw Error('旧実行の依頼が見つかりません');
 return {version:1,oldRuns:runs.map(r=>({id:r.id,digest:hash(r),outcome:r.runModel.state.outcome})),oldRequestIds:requests.map(q=>q.id)};
}
export function preservedFreshSession(a,runs,status,snapshot,contractHash){
 const m=a.runtimeMigrations?.at(-1),p=m?.preservedHistory,n=m?.newRuntime;
 if(!p||p.version!==1||m.agentId!==a.id||a.provider!=='claude'||a.inputEnvelope?.mode!=='startup-v2'||a.inputEnvelope.hash!==contractHash)return false;
 if(['workspaceId','tabId','sessionName'].some(k=>a[k]!==n[k])||status.agentSessionId!==n.inputEnvelope?.sessionId||!status.agentSessionId||JSON.stringify(status.lastEvent)!==JSON.stringify(n.runtime?.lastEvent))return false;
 if(!status.alive||status.cliState!=='idle'||status.lastEvent?.name!=='session-start'||status.lastUserMessage||status.permissionRequest||a.setupRequired||snapshot.sessionId!==status.agentSessionId||!snapshot.unrecorded||snapshot.incompleteTail||snapshot.inputs.length||snapshot.turns.length)return false;
 return p.oldRuns.every(v=>{const r=runs.find(r=>r.id===v.id);return r?.agentId===a.id&&hash(r)===v.digest;})&&runs.filter(r=>r.agentId===a.id&&!p.oldRuns.some(v=>v.id===r.id)).every(r=>r.runModel?.state.kind==='queued'&&!r.dispatchAttemptedAt&&!r.runModel?.facts?.some(f=>f.type==='dispatch'));
}

export function preservedHistoryIntact(data,a){
 const m=a.runtimeMigrations?.at(-1),p=m?.preservedHistory;if(!p)return true;
 const n=m.newRuntime;
 return p.version===1&&m.agentId===a.id&&['workspaceId','tabId','sessionName'].every(k=>a[k]===n[k])&&a.runtime?.agentSessionId===n.inputEnvelope?.sessionId&&p.oldRuns.every(v=>{const r=data.runs.find(r=>r.id===v.id);return r?.agentId===a.id&&hash(r)===v.digest;});
}
