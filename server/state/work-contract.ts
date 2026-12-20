import type {Node,Graph,Evidence,Submission} from './requests.ts';
import type {Run} from './run.ts';
import {accept,reject} from './common.ts';
export type WaitRecord={id:string;reason:string;target:string;resumeOn:string;checkAt:number;createdAt:number;source:'agent'|'child'|'question'|'reservation';checkedAt?:number;resolvedAt?:number;resolution?:string;notification?:{id:string;status:string;deliveryId?:string;reason?:string}};
export type ScopeState={kind:'active';review:string[]}|{kind:'waiting';waitIds:string[]}|{kind:'review';review:string[]}|{kind:'completed';by:'program';reason:string}|{kind:'withdrawn';reason:string};
export type ResultDelivery={resultId:string;runId:string;status:'pending'|'queued'|'delivered'|'failed'|'unconfirmed';reason?:string};
export const scopeOpen=(n:{state:{kind:string}})=>['active','waiting','review'].includes(n.state.kind);
export const unresolvedRun=(r:Run)=>r.state.kind==='unconfirmed'||r.state.kind==='ended'&&r.state.outcome==='unconfirmed';
const normal=(r:Run|undefined)=>r?.state.kind==='ended'&&r.state.outcome==='normal'&&!r.supersededBy&&r.facts.some(f=>f.type==='input')&&r.facts.some(f=>f.type==='terminal'&&f.outcome==='normal');
const pending=(n:Node)=>n.inbox?.some(i=>!i.handledBy&&!i.retiredBy);
export function registerWait(n:Node,w:WaitRecord){
 if(n.replyContract!==6||!scopeOpen(n))return reject('new-open-contract-required');
 if(!w.id||!w.reason?.trim()||!w.target?.trim()||!w.resumeOn?.trim()||!Number.isFinite(w.checkAt)||!Number.isFinite(w.createdAt)||w.checkAt<=w.createdAt||w.resolvedAt!==undefined)return reject('wait-requires-reason-target-trigger-future-check');
 if(n.waits?.some(x=>x.id===w.id))return reject('wait-id-already-used');
 return accept({...n,waits:[...(n.waits||[]),{...w,notification:{id:'wait:'+n.id+':'+w.id,status:'pending'}}]});
}
export function resolveWait(n:Node,id:string,at:number,reason:string){
 if(n.replyContract!==6||!scopeOpen(n))return reject('new-open-contract-required');
 const w=n.waits?.find(w=>w.id===id&&!w.resolvedAt);
 if(!w||!reason?.trim()||!Number.isFinite(at)||at<w.createdAt)return reject('wait-resolution-evidence-required');
 return accept({...n,waits:n.waits!.map(x=>x.id===id?{...x,resolvedAt:at,resolution:reason}:x)});
}
/** Reuses the canonical request node. Result intent and completion are returned together. */
export function reconcileScope(n:Node,g:Graph,evidence:Evidence,at:number):Node{
 // Cancelling scope does not stop or discard its execution. Record only proved
 // terminal results here so the parent can handle them without reviving scope.
 if(n.replyContract===6&&n.state.kind==='withdrawn'){
  const r=evidence.find(e=>e.ownerId===n.id&&e.run.id===n.currentRunId)?.run;
  if(r&&(r.state.kind==='cancelled'||r.state.kind==='ended'&&r.state.outcome!=='unconfirmed')&&!n.submissions.some(s=>s.runId===r.id))return {...n,submissions:[...n.submissions,{id:r.id,runId:r.id,requestId:n.id,version:Math.max(0,...n.submissions.map(s=>s.version))+1,outcome:r.state.kind==='cancelled'?'cancelled':r.state.outcome}]};
 }
 if(n.replyContract!==6||!scopeOpen(n))return n;
 const owned=evidence.filter(e=>e.ownerId===n.id).map(e=>e.run),r=owned.find(r=>r.id===n.currentRunId);
 const allWaits=[...(n.waits||[])];
 const expected=new Map<string,{reason:string;target:string;resumeOn:string;source:WaitRecord['source'];checkAt?:number}>();
 for(const c of g.nodes.filter(c=>c.parentId===n.id&&!(c.planned&&c.state.kind==='withdrawn'))){
  const result=c.submissions.find(s=>s.runId===c.currentRunId&&!s.observationRetraction);
  if(!result||!['completed','withdrawn'].includes(c.state.kind)||!n.inbox?.some(i=>i.result?.resultId===result.id&&i.result.version===result.version&&i.handledBy&&!i.retiredBy))expected.set('child:'+c.id,{reason:'子仕事の結果処理待ち',target:c.id,resumeOn:'child-result-response',source:'child'});
 }
 if(n.conversationWait&&!n.inbox?.some(i=>i.id===n.conversationWait!.answerInputId&&i.handledBy))expected.set('question:'+n.conversationWait.reportId,{reason:'質問への回答待ち',target:n.conversationWait.reportId,resumeOn:'question-answer',source:'question'});
 const reservation=n.selfResume?.current;if(reservation?.status==='scheduled')expected.set('reservation:'+reservation.id,{reason:'登録済み再開予約',target:reservation.id,resumeOn:'reservation-input',source:'reservation',checkAt:Date.parse(reservation.at)});
 for(const [id,w] of expected)if(!allWaits.some(x=>x.id===id))allWaits.push({id,...w,createdAt:at,checkAt:w.checkAt??at+86400000,notification:{id:'wait:'+n.id+':'+id,status:'pending'}});
 for(let i=0;i<allWaits.length;i++)if(allWaits[i].source!=='agent'&&!expected.has(allWaits[i].id)&&allWaits[i].resolvedAt===undefined)allWaits[i]={...allWaits[i],resolvedAt:at,resolution:'基盤の対応事実を照合'};
 n={...n,waits:allWaits};
 const waits=allWaits.filter(w=>w.resolvedAt===undefined);
 if(r?.state.kind==='ended'&&r.state.outcome!=='normal'&&!n.submissions.some(s=>s.runId===r.id))n={...n,submissions:[...n.submissions,{id:r.id,runId:r.id,requestId:n.id,version:Math.max(0,...n.submissions.map(s=>s.version))+1,outcome:r.state.outcome}]};
 const unknown=owned.filter(unresolvedRun);
 const children=g.nodes.filter(c=>c.parentId===n.id&&!(c.planned&&c.state.kind==='withdrawn'));
 const unresolvedChildren=children.filter(c=>{
  const s=c.submissions.find(s=>s.runId===c.currentRunId&&!s.observationRetraction);
  return !['completed','withdrawn'].includes(c.state.kind)||!s||s.outcome==='unconfirmed'||!n.inbox?.some(i=>i.result?.resultId===s.id&&i.result.version===s.version&&i.handledBy&&!i.retiredBy);
 });
 const reasons=[...new Set([...(n.state.kind==='review'||n.state.kind==='active'?n.state.review:[]).filter(x=>!x.startsWith('wait-due:')&&!x.startsWith('run-unconfirmed:')&&!x.startsWith('run-failed:')), ...unknown.map(r=>'run-unconfirmed:'+r.id),...waits.filter(w=>w.checkedAt!==undefined||at>=w.checkAt).map(w=>'wait-due:'+w.id),...(r?.state.kind==='ended'&&r.state.outcome!=='normal'?['run-failed:'+r.id]:[])])];
 // Only a new, never-attempted input may wake a wait for its explicit handling.
 // An unhandled input already attempted by a failed run is not a continuation.
 // Failure requires the existing formal continuation boundary to create a new run;
 // unresolved execution evidence and other review reasons always remain blocking.
 const freshInput=n.inbox?.some(i=>!i.handledBy&&!i.retiredBy&&!i.attempts.length);
 if(freshInput&&reasons.every(x=>x.startsWith('wait-due:')))return {...n,state:{kind:'active',review:[]}};
 if(reasons.length)return {...n,state:{kind:'review',review:reasons}};
 if(r&&['queued','sent','running'].includes(r.state.kind)||pending(n))return {...n,state:{kind:'active',review:[]}};
 if(waits.length||unresolvedChildren.length)return {...n,state:{kind:'waiting',waitIds:[...new Set([...waits.map(w=>w.id),...unresolvedChildren.map(c=>'child:'+c.id)])]}};
 if(normal(r)&&n.state.kind==='active'){
  // A completed work cannot be revived; all later input must use a new work.
  const result:Submission=n.submissions.find(s=>s.runId===r!.id)||{id:r!.id,runId:r!.id,requestId:n.id,version:Math.max(0,...n.submissions.map(s=>s.version))+1,outcome:'normal'};
  return {...n,state:{kind:'completed',by:'program',reason:'normal-and-clear'},submissions:n.submissions.some(s=>s.id===result.id)?n.submissions:[...n.submissions,result],resultDelivery:{resultId:result.id,runId:result.runId,status:'pending'}};
 }
 return {...n,state:{kind:'active',review:[]}};
}

export function cancelScope(n:Node,reason:string){
 if(n.replyContract!==6||!scopeOpen(n)||!reason.trim())return reject('open-work-and-reason-required');
 return accept({...n,state:{kind:'withdrawn' as const,reason},decisions:[...n.decisions,{actor:'human' as const,reason}]});
}
