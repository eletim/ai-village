import {previewMessages} from './secretary-preview.mjs';
import {matchesRunInput} from './input-envelope.mjs';
import {readFile} from 'node:fs/promises';
export const runtimeScript=(await readFile(new URL('./runtime_index.py',import.meta.url),'utf8'))+'\n'+(await readFile(new URL('./runtime-events.py',import.meta.url),'utf8'));
// Slice by native event position, never by text equality. Terminal finalOutput
// is authoritative and remains on the last run even when its words repeat.
export function outputBetween(turn,start,end=Infinity){
 if(turn.messageOffsets!==true||!Number.isFinite(start))return '';
 const messages=turn.messages.filter(m=>m.offset>start&&m.offset<end);
 if(messages.length)return messages.map(m=>m.text).join('\n\n');
 return end===Infinity&&turn.completionOffset>start&&typeof turn.finalOutput==='string'?turn.finalOutput:'';
}
function ownedTurn(run,turn,input,snapshot){
 const result={...turn,turnId:turn.id,sessionId:snapshot.sessionId,livePreview:{runId:run.id,sessionId:snapshot.sessionId,turnId:turn.id,messages:previewMessages(turn,input?.offset)}};
 if(run.steerTarget){
  if(!input||!Number.isFinite(input.offset))return {state:'unknown',reason:'steering-input-boundary-missing'};
  if((run.conversationId||run.steeringProvider==='claude')&&['completed','failed','interrupted'].includes(turn.state)&&(!Number.isFinite(turn.completionOffset)||turn.completionOffset<=input.offset))return {state:'unknown',reason:'steering-completion-before-input'};
  result.output=outputBetween(turn,input.offset);
 }
 return result;
}
const positions=i=>[{id:i.id,offset:i.offset},...(i.aliases||[])];
export const inputMatches=(i,p)=>positions(i).some(a=>a.id===p.id&&(p.offset===undefined||a.offset===p.offset));
const byId=(i,id)=>positions(i).some(a=>a.id===id);
export function resolveInputPosition(inputs,id,turnId){
 const found=inputs.filter(i=>turnId===undefined||i.turnId===turnId).flatMap(i=>positions(i).filter(p=>p.id===id).map(p=>({...i,...p})));
 return found.length===1?found[0]:undefined;
}
// Receipt proves one input was delivered, not that later output belongs to it.
function receiptOnly(run,snapshot,input,reason){
 const turn=snapshot.turns.find(t=>t.id===input.turnId);
 if(!turn)return {state:'unknown',reason:'turn-not-observed'};
 return {state:'unknown',reason,receipt:{sessionId:snapshot.sessionId,turnId:input.turnId,inputId:input.id},
  responseBoundary:['completed','failed','interrupted'].includes(turn.state)&&Number.isFinite(turn.completionOffset)&&turn.completionOffset>input.offset};
}
// Associate a captured input event to a native turn, never to assistant prose.
export function correlate(run,snapshot){
 if(!snapshot.available||snapshot.incompleteTail||snapshot.more)return {state:'unknown',reason:'runtime-unavailable'};
 if(run.baselineRuntime?.fileIdentity&&snapshot.fileIdentity!==run.baselineRuntime.fileIdentity)return {state:'unknown',reason:'runtime-file-replaced'};
 if(snapshot.cursor< (run.baselineRuntime?.cursor||0))return {state:'unknown',reason:'runtime-truncated'};
 if(run.sessionId&&snapshot.sessionId!==run.sessionId)return {state:'unknown',reason:'session-changed'};
 if(run.priorInputs?.some(p=>snapshot.inputs.filter(i=>inputMatches(i,p)).length!==1))return {state:'unknown',reason:'steering-prior-input-missing'};
 if(!run.inputMarker&&!run.inputCorrelation)return {state:'unknown',reason:'run-marker-missing'};
 if(run.turnId){
  if(run.inputCorrelation&&(!run.inputId||snapshot.inputs.filter(i=>matchesRunInput(run,i)).length!==1))return {state:'unknown',reason:'owned-input-ambiguous-or-missing'};
  if(run.inputId&&!snapshot.inputs.some(i=>byId(i,run.inputId)&&i.turnId===run.turnId&&matchesRunInput(run,i)))return {state:'unknown',reason:'owned-input-mismatch'};
  if(run.inputId&&snapshot.inputs.some(i=>i.turnId===run.turnId&&!byId(i,run.inputId)&&!run.priorInputs?.some(p=>inputMatches(i,p))))return receiptOnly(run,snapshot,resolveInputPosition(snapshot.inputs,run.inputId,run.turnId),'additional-input-in-owned-turn');
  if(run.runModel?.facts.some(f=>f.type==='input-conflict'))return receiptOnly(run,snapshot,resolveInputPosition(snapshot.inputs,run.inputId,run.turnId),'additional-input-in-owned-turn');
  const turn=snapshot.turns.find(t=>t.id===run.turnId);
  return turn?ownedTurn(run,turn,resolveInputPosition(snapshot.inputs,run.inputId,run.turnId),snapshot):{state:'unknown',reason:'turn-missing'};
 }
 if(!run.runModel?.facts.some(f=>f.type==='transport-ack')&&!run.dispatchAttemptedAt)return {state:'unknown',reason:'dispatch-not-confirmed'};
 const baseline=run.baselineRuntime;
 if(!baseline)return {state:'unknown',reason:'legacy-run-without-runtime-checkpoint'};
 if(baseline.sessionId&&baseline.sessionId!==snapshot.sessionId)return {state:'unknown',reason:'session-changed'};
 const inputs=snapshot.inputs.filter(i=>positions(i).every(p=>p.offset>(baseline.cursor||0)));
 const candidates=inputs.filter(i=>matchesRunInput(run,i));
 const turnIds=[...new Set(candidates.map(i=>i.turnId))];
 // Unbound competing input, including duplicate identical text, stays unknown.
 if(turnIds.length!==1||candidates.length!==1)return {state:'unknown',reason:inputs.length?'competing-or-unmatched-input':'input-not-observed'};
 if(run.steerTarget&&candidates.some(i=>i.explicitTurn!==true))return {state:'unknown',reason:'steering-turn-attribution-missing'};
 if(run.steerTarget){
  if(snapshot.sessionId!==run.steerTarget.sessionId)return {state:'unknown',reason:'steering-target-changed'};
  if(turnIds[0]!==run.steerTarget.turnId){
   const index=snapshot.turns.findIndex(t=>t.id===run.steerTarget.turnId),prior=snapshot.turns[index];
   // Turns a background-task notice started (runtime-events.py) are not a competing next turn.
   const nextClaude=run.steeringProvider==='claude'&&candidates[0].source==='claude-user'&&index>=0&&snapshot.turns.slice(index+1).find(t=>t.trigger!=='task-notification')?.id===turnIds[0]&&prior.state==='completed'&&Number.isFinite(prior.completionOffset)&&candidates[0].offset>prior.completionOffset;
   // Codex can consume the same queued send in the immediately following turn when the target ends during transport.
   const nextCodex=run.steeringProvider==='codex'&&candidates[0].source==='response'&&index>=0&&snapshot.turns[index+1]?.id===turnIds[0]&&prior.state==='completed'&&Number.isFinite(prior.completionOffset)&&candidates[0].offset>prior.completionOffset;
   if(!nextClaude&&!nextCodex)return {state:'unknown',reason:'steering-target-changed'};
  }
 }
 if(inputs.some(i=>i.turnId!==turnIds[0]||!matchesRunInput(run,i)))return receiptOnly(run,snapshot,candidates[0],'competing-or-unmatched-input');
 const turn=snapshot.turns.find(t=>t.id===turnIds[0]);
 if(!turn)return {state:'unknown',reason:'turn-not-observed'};
 return {...ownedTurn(run,turn,candidates[0],snapshot),inputId:candidates[0].id};
}

// Interpret current transport/native evidence once. Closure, activity and input
// readiness have different meanings; none grants authority or completes a work.
export function executionBoundary(snapshot,status,{freshClaude=false,setupRequired=false,previousSession=null}={}){
 const available=!!snapshot?.available&&!snapshot.incompleteTail&&!snapshot.more&&!!status?.alive&&snapshot.sessionId===status.agentSessionId;
 const latest=snapshot?.turns?.at(-1),inputs=snapshot?.inputs||[],turns=snapshot?.turns||[];
 const pending=!!status?.permissionRequest||setupRequired||['needs-input','waiting-for-input','waiting-for-permission'].includes(status?.cliState);
 const newerInput=!!latest&&Number.isFinite(latest.completionOffset)&&inputs.some(i=>!Number.isFinite(i.offset)||i.offset>latest.completionOffset);
 const running=turns.some(t=>t.state==='running');
 const terminal=available&&!!status.agentSessionId&&!!latest&&['completed','failed','interrupted'].includes(latest.state)&&Number.isFinite(latest.completionOffset)&&!newerInput&&!running&&
  !turns.some(t=>t!==latest&&t.offset>latest.completionOffset);
 const process=status?.alive&&pending?'alive':!status?.alive||status.cliState==='inactive'?'absent':!status.cliState||status.cliState==='unknown'?'unknown':'alive';
 const sessionConflict=!!(snapshot?.sessionId&&status?.agentSessionId&&snapshot.sessionId!==status.agentSessionId);
 const missing=sessionConflict||(!available&&!freshClaude)||!!snapshot?.incompleteTail||!!snapshot?.more||!!(previousSession&&!snapshot?.sessionId)||newerInput;
 const activity=pending?'input-needed':process!=='alive'||missing?'unknown':running?'running':terminal||['idle','ready-for-review'].includes(status.cliState)?'idle':status.cliState==='busy'?'running':'unknown';
 const staleBusy=terminal&&!pending&&status.cliState==='busy';
 const ready=available&&process==='alive'&&!pending&&!running&&!newerInput&&(['idle','ready-for-review'].includes(status.cliState)||staleBusy);
 const steerable=available&&process==='alive'&&activity==='running'&&status.cliState==='busy'&&!pending;
 const observationReason=sessionConflict?'session-mismatch':snapshot?.incompleteTail?'native-incomplete-tail':snapshot?.more?'native-page-incomplete':!snapshot?.available?(snapshot?.reason||'native-unavailable'):!status?.agentSessionId?'session-unavailable':pending?'permission-required':null;
 return {available,terminal,ready,steerable,staleBusy,process,activity,observationReason,reason:staleBusy?'stale-busy-after-native-terminal':!available?'native-boundary-unconfirmed':pending?'permission-required':'native-observed'};
}
// Read-only compatibility for existing callers; no independent interpretation.
export const terminalBoundary=(snapshot,status)=>executionBoundary(snapshot,status).terminal;
