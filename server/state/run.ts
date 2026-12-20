import { accept, reject, unreachable } from './common.ts';
import type { Actor, Command, Result } from './common.ts';
export type Outcome = 'normal' | 'failed' | 'interrupted' | 'unconfirmed';
export type RunState = { kind:'queued' } | { kind:'sent'; sessionId:string|null; sentAt:number }
 | { kind:'running'; sessionId:string; turnId:string; inputId:string }
 | { kind:'ended'; outcome:Outcome; reason:string; errorCode?:string }
 | { kind:'unconfirmed';reason:string }
 | { kind:'cancelled' };
export type Fact = Readonly<{ type:string; at:number; operationId?:string; sessionId?:string; turnId?:string; inputId?:string; outcome?:Outcome; errorCode?:string }>;
export type Run = Readonly<{
 stateContract?:6; id:string; requestId:string; parentRunId:string|null; retryOf:string|null; phase:'work'|'report'|'result'|'conversation'; resultOf:string|null; recipientRunId:string|null;
 responseMode?:'ordinary-worker'|'ordinary-coordinator'|'ordinary-secretary'; createdBy?:Actor; supersededBy?:string; state:RunState; facts:readonly Fact[]; decisions:readonly {actor:Actor; reason:string}[];
 retryBudget:Readonly<{count:number; firstFailureAt:number|null}>;
}>;
export type RunEvent =
 | Command<'input-conflict','program',{at:number}>
 | Command<'reconcile-observation','program',{at:number;operationId:string;sessionId:string;turnId:string;inputId:string}>
 | Command<'dispatch','program',{at:number; sessionId:string|null; agentIdle:boolean}>
 | Command<'transport-ack','program',{at:number}>
 | Command<'input','program',{at:number; sessionId:string; turnId:string; inputId:string; text:string; matchedRunId?:string; competing:boolean}>
 | Command<'terminal','program',{at:number; sessionId:string; turnId:string; outcome:'normal'|'failed'|'interrupted'; errorCode?:string}>
 | Command<'lost','program',{at:number; reason:'response-ownership-unconfirmed'|'session-changed'|'turn-ended-without-marker'|'timeout'|'agent-stopped'}>
 | Command<'prelaunch-rejected','program',{at:number;operationId:string}>
 | Command<'dispatch-blocked','program',{at:number; reason:string}>
 | Command<'supersede','human',{successorId:string}> | Command<'restore','human',{successorId:string}>
 | Command<'cancel-result-reservation','program',{resultId:string;reason:'handled'|'superseded'}>
 | Command<'cancel-conversation-job','agent',{requestId:string}>
 | Command<'cancel-decision-reminder','program'>
 | Command<'cancel-inbox-reservation','program'>
 | Command<'cancel-report-reservation','program'>
 | Command<'cancel','human'> | Command<'close-tracking','human',{reason:string}>;
export const runAuthorities = {'input-conflict':['program'],'reconcile-observation':['program'],dispatch:['program'],'transport-ack':['program'],input:['program'],terminal:['program'],lost:['program'],'prelaunch-rejected':['program'],'dispatch-blocked':['program'],supersede:['human'],restore:['human'],cancel:['human'],'cancel-conversation-job':['agent'],'cancel-decision-reminder':['program'],'cancel-inbox-reservation':['program'],'cancel-report-reservation':['program'],'cancel-result-reservation':['program'],'close-tracking':['human']} as const;
export type RunKind = {phase:'conversation'} | {phase:'work'} | {phase:'report'} | {phase:'result'; resultOf:string; recipientRunId:string};
export const creationAuthorities = {conversation:['human','program'],work:['human','agent'],report:['program'],result:['program']} as const;
export function newRun(id:string, requestId:string, actor:Actor, parentRunId:string|null=null, kind:RunKind={phase:'work'}, compatibility:{allowAgentRoot?:boolean}={}): Result<Run> {
 if (!id || !requestId) return reject('missing-id');
 if (!(creationAuthorities[kind.phase] as readonly string[]).includes(actor) || (actor==='agent'&&!parentRunId&&!compatibility.allowAgentRoot)) return reject('actor-forbidden');
 if(kind.phase==='result'&&(!kind.resultOf||!kind.recipientRunId))return reject('missing-result-reference');
 return accept({createdBy:actor,id,requestId,parentRunId,retryOf:null,phase:kind.phase,resultOf:kind.phase==='result'?kind.resultOf:null,recipientRunId:kind.phase==='result'?kind.recipientRunId:null,state:{kind:'queued'},facts:[],decisions:[],retryBudget:{count:0,firstFailureAt:null}});
}
export const isTerminal = (r:Run):boolean => r.state.kind==='ended'||r.state.kind==='cancelled';
// A scheduler continuation is neither a human request nor a retry of unknown effects.
export function resumeRun(previous:Run,id:string):Result<Run> {
 if(!id||previous.state.kind!=='ended'||previous.state.outcome!=='normal'||previous.supersededBy)return reject('resume-requires-normal-end');
 return accept({...previous,id,createdBy:'program',phase:'work',retryOf:previous.id,resultOf:null,recipientRunId:null,state:{kind:'queued'},facts:[],decisions:[{actor:'program',reason:'inbox-resume'}],retryBudget:{count:0,firstFailureAt:null}});
}
export function transitionRun(r:Run,e:RunEvent):Result<Run> {
 if (!(runAuthorities[e.type] as readonly string[]).includes(e.actor)) return reject('actor-forbidden');
 if(r.stateContract===6&&r.state.kind==='unconfirmed'){
  const input=[...r.facts].reverse().find(f=>f.type==='input');
  if(e.type==='reconcile-observation'){
   if(!input||!e.operationId||input.sessionId!==e.sessionId||input.turnId!==e.turnId||input.inputId!==e.inputId)return reject('correction-requires-owned-input');
   return accept({...r,state:{kind:'running',sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId},facts:[...r.facts,{type:e.type,at:e.at,operationId:e.operationId,sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId}]});
  }
  if(e.type==='input'){
   const dispatch=[...r.facts].reverse().find(f=>f.type==='dispatch');
   if(input||!dispatch||e.competing||e.matchedRunId!==r.id||!e.sessionId||!e.turnId||!e.inputId||dispatch.sessionId&&dispatch.sessionId!==e.sessionId)return reject('correction-requires-matched-input');
   return accept({...r,state:{kind:'running',sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId},facts:[...r.facts,{type:'input',at:e.at,sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId}]});
  }
  if(e.type==='terminal'){
   if(!input||r.facts.some(f=>f.type==='input-conflict')||input.sessionId!==e.sessionId||input.turnId!==e.turnId)return reject('correction-requires-owned-terminal');
   return accept({...r,state:{kind:'ended',outcome:e.outcome,reason:'native-terminal'},facts:[...r.facts,{type:'terminal',at:e.at,sessionId:e.sessionId,turnId:e.turnId,outcome:e.outcome}]});
  }
  return reject('unconfirmed-requires-evidence');
 }
 if(e.type==='reconcile-observation'){
  const input=[...r.facts].reverse().find(f=>f.type==='input');
  if(r.stateContract===6||r.state.kind!=='ended'||r.state.outcome!=='unconfirmed'||r.state.reason!=='session-changed'||r.facts.at(-1)?.type!=='lost'||!input||input.sessionId!==e.sessionId||input.turnId!==e.turnId||input.inputId!==e.inputId||!e.operationId||r.phase!=='work')return reject('not-reconcilable-observation');
  return accept({...r,state:{kind:'running',sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId},facts:[...r.facts,{type:e.type,at:e.at,operationId:e.operationId,sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId}]});
 }
 if (isTerminal(r)) return reject('run-terminal');
 const record=(state:RunState):Result<Run>=>accept({...r,state,facts:[...r.facts,{type:e.type,at:'at' in e?e.at:0,...('sessionId' in e&&e.sessionId?{sessionId:e.sessionId}:{}),...('turnId' in e?{turnId:e.turnId}:{}),...('inputId' in e?{inputId:e.inputId}:{}),...('operationId' in e?{operationId:e.operationId}:{}),...('outcome' in e?{outcome:e.outcome}:{}),...('errorCode' in e?{errorCode:e.errorCode}:{})}]});
 switch(e.type) {
  case 'dispatch': return r.state.kind==='queued'&&e.agentIdle&&Number.isFinite(e.at)
   ? record({kind:'sent',sessionId:e.sessionId,sentAt:e.at}) : reject('dispatch-requires-idle-and-queued');
  case 'transport-ack': return r.state.kind==='sent'?record(r.state):reject('not-sent');
  case 'input': {
   if(r.state.kind!=='sent')return reject('input-requires-sent');
   // The native boundary supplies matchedRunId only after full-input verification.
   // The text path remains for legacy marker events.
   if(e.competing||!e.sessionId||!e.turnId||!e.inputId||(e.matchedRunId!==undefined?e.matchedRunId!==r.id:!e.text.split(/[^A-Za-z0-9-]+/).includes('ai-village-run-'+r.id)))return reject('unmatched-or-competing-input');
   if(r.state.sessionId&&r.state.sessionId!==e.sessionId)return reject('session-mismatch');
   return record({kind:'running',sessionId:e.sessionId,turnId:e.turnId,inputId:e.inputId});
  }
  case 'input-conflict': return r.state.kind==='running'?record(r.state):reject('input-not-received');
  case 'terminal': {
   if(r.facts.some(f=>f.type==='input-conflict'))return reject('response-ownership-unconfirmed');
   if(r.state.kind!=='running'||r.state.sessionId!==e.sessionId||r.state.turnId!==e.turnId)return reject('unowned-terminal');
   const value=record({kind:'ended',outcome:e.outcome,reason:'native-terminal',...(e.errorCode?{errorCode:e.errorCode}:{})});
   if(value.ok&&e.outcome==='failed')return accept({...value.value,retryBudget:{...r.retryBudget,firstFailureAt:r.retryBudget.firstFailureAt??e.at}});
   return value;
  }
  case 'lost': return r.state.kind==='sent'||r.state.kind==='running'
   ? record(r.stateContract===6?{kind:'unconfirmed',reason:e.reason}:{kind:'ended',outcome:'unconfirmed',reason:e.reason}) : reject('not-dispatched');
  case 'prelaunch-rejected': return r.state.kind==='sent'&&e.operationId===r.id&&!r.facts.some(f=>f.type==='input')?record({kind:'ended',outcome:'failed',reason:'prelaunch-rejected'}):reject('not-unaccepted-launch');
  case 'dispatch-blocked': return r.state.kind==='queued'?record({kind:'ended',outcome:r.stateContract===6?'failed':e.reason==='dispatch-boundary-changed'?'interrupted':'unconfirmed',reason:e.reason}):reject('already-dispatched');
  case 'supersede': return r.state.kind==='running'&&!r.supersededBy&&e.successorId?accept({...r,supersededBy:e.successorId}):reject('not-running-owner');
  case 'restore': {
   if(r.state.kind!=='running'||r.supersededBy!==e.successorId)return reject('not-superseded-owner');
   const {supersededBy,...rest}=r;return accept(rest);
  }
  case 'cancel-result-reservation': return r.state.kind==='queued'&&r.phase==='result'&&r.resultOf===e.resultId&&['handled','superseded'].includes(e.reason)?accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'program',reason:'result-'+e.reason+'-before-dispatch'}]}):reject('not-cancellable-result-reservation');
  case 'cancel-conversation-job': return r.state.kind==='queued'&&r.phase==='work'&&r.requestId===e.requestId?accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'agent',reason:'conversation-job-withdrawn'}]}):reject('not-cancellable-conversation-job');
  case 'cancel-decision-reminder': return r.state.kind==='queued'&&r.phase==='conversation'&&r.createdBy==='program'&&r.facts.length===0&&r.requestId.startsWith('conversation-delivery:decision-recovery:')?accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'program',reason:'decision-reminder-context-changed-before-dispatch'}]}):reject('not-cancellable-decision-reminder');
  case 'cancel-inbox-reservation': return r.state.kind==='queued'&&r.phase==='work'&&r.createdBy==='program'&&!!r.retryOf?accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'program',reason:'inbox-inputs-retired-before-dispatch'}]}):reject('not-cancellable-inbox-reservation');
  case 'cancel-report-reservation': return r.state.kind==='queued'&&r.phase==='report'?accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'program',reason:'report-superseded-before-dispatch'}]}):reject('not-cancellable-report');
  case 'cancel': return r.state.kind==='queued' ? accept({...r,state:{kind:'cancelled'},decisions:[...r.decisions,{actor:'human',reason:'cancel-before-send'}]}) : reject('already-dispatched');
  case 'close-tracking': return r.state.kind==='sent'||r.state.kind==='running'
   ? accept({...r,state:r.stateContract===6?{kind:'unconfirmed',reason:'human-closed-tracking'}:{kind:'ended',outcome:'unconfirmed',reason:'human-closed-tracking'},decisions:[...r.decisions,{actor:'human',reason:e.reason}]}) : reject('use-cancel-before-send');
  default:return unreachable(e);
 }
}
export type RetryEvent = Command<'retry','human'|'agent',{id:string; at:number}>
 | Command<'retry','program',{id:string; at:number; boundaryConfirmed:boolean; agentIdle:boolean; leafRoot:boolean}>;
/** Returns a NEW run; the old outcome/facts are never overwritten. */
export function retryRun(r:Run,e:RetryEvent,compatibility:{legacyAgentRunId?:string}={}):Result<Run> {
 if(e.actor!=='human'&&e.actor!=='program'&&!(e.actor==='agent'&&compatibility.legacyAgentRunId))return reject('actor-forbidden');
 if(r.state.kind!=='ended'||r.state.outcome==='normal'||!e.id||e.id===r.id)return reject('not-retryable');
 if(e.actor==='program') {
  const first=r.retryBudget.firstFailureAt;
  if(r.state.outcome!=='failed'||r.state.errorCode!=='server_overloaded'||r.phase!=='work'||r.parentRunId!==null||!e.leafRoot||!e.boundaryConfirmed||!e.agentIdle)return reject('auto-retry-not-safe');
  if(first===null||!Number.isFinite(e.at)||e.at<first||e.at-first>=600000||r.retryBudget.count>=2)return reject('retry-budget-exhausted');
 }
 return accept({...r,createdBy:e.actor,id:e.id,retryOf:r.id,state:{kind:'queued'},facts:[],decisions:[{actor:e.actor,reason:'retry'}],retryBudget:e.actor==='program'?{...r.retryBudget,count:r.retryBudget.count+1}:{count:0,firstFailureAt:null}});
}

/** A human supplements an observed running turn, including a report turn. */
export function supplementRun(r:Run,id:string,actor:Actor):Result<Run>{
 if(actor!=='human')return reject('actor-forbidden');
 if(r.state.kind!=='running'||!id||id===r.id)return reject('not-running');
 const {supersededBy,...base}=r;
 return accept({...base,id,createdBy:'human',retryOf:r.id,state:{kind:'queued'},facts:[],decisions:[{actor:'human',reason:'supplement'}]});
}

/** Receipt and terminal must prove the same native turn; no inference from unknown/lost. */
export function confirmedInterruption(r:Run):boolean {
 const input=[...r.facts].reverse().find(f=>f.type==='input'),terminal=[...r.facts].reverse().find(f=>f.type==='terminal');
 return r.state.kind==='ended'&&r.state.outcome==='interrupted'&&r.state.reason==='native-terminal'&&r.phase==='work'&&!r.supersededBy&&!!input&&!!terminal&&terminal.outcome==='interrupted'&&!!input.sessionId&&!!input.turnId&&input.sessionId===terminal.sessionId&&input.turnId===terminal.turnId&&terminal.at>=input.at;
}
/** Classify only persisted execution facts. Remaining artifact processes are not executors. */
export function continuationBasis(r:Run,phase:'work'|'report'='work'):'before-dispatch'|'native-terminal'|null {
 if(r.phase!==phase||r.supersededBy||r.state.kind!=='ended')return null;
 const input=[...r.facts].reverse().find(f=>f.type==='input');
 const terminal=[...r.facts].reverse().find(f=>f.type==='terminal');
 if(r.state.reason==='prelaunch-rejected'&&r.facts.at(-1)?.type==='prelaunch-rejected'&&!input)return 'before-dispatch';
 if(r.facts.at(-1)?.type==='dispatch-blocked'&&!r.facts.some(f=>['dispatch','input','terminal'].includes(f.type)))return 'before-dispatch';
 if(r.state.reason==='native-terminal'&&['normal','failed','interrupted'].includes(r.state.outcome)&&input&&terminal&&terminal.outcome===r.state.outcome&&input.sessionId&&input.turnId&&terminal.sessionId===input.sessionId&&terminal.turnId===input.turnId&&terminal.at>=input.at)return 'native-terminal';
 return null;
}
/** Explicit purpose continuation. The caller also verifies current runtime ownership. */
export function continuePurposeRun(r:Run,id:string,actor:Actor='agent'):Result<Run> {
 if(!['human','agent'].includes(actor)||!continuationBasis(r)||!id||id===r.id)return reject('continuation-execution-unresolved');
 return accept({...r,id,createdBy:actor,retryOf:r.id,state:{kind:'queued'},facts:[],decisions:[{actor,reason:'purpose-continuation'}],retryBudget:{count:0,firstFailureAt:null}});
}
