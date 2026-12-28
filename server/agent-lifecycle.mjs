import {failedAuthenticationTurn} from './authentication-observation.mjs';
import {confirmedStopIntent} from '../src/stopped-runtime.js';
import {createHash} from 'node:crypto';
import {executionBoundary} from './runtime-events.mjs';
import {agentView} from './state/projection.ts';
import {deriveAgent,transitionAgent} from './state/agent.ts';
export const agentControls=a=>{
 const view=agentView(observedAgent(a)),proof=currentExecution(a),turn=failedAuthenticationTurn(proof?.source);
 const observed=a.authenticationObservation,known=a.provider==='claude'&&view.state==='idle'&&!!turn;
 const recovered=known&&observed?.sessionId===proof.sessionId&&observed.turnId===turn.id&&observed.available&&observed.loggedIn&&Date.now()-observed.at<observationMaxAge;
 return {...view,startupProgress:!!(proof?.startupProgress&&Date.now()<proof.startupExpiresAt),startupRunId:proof?.startupProgress&&Date.now()<proof.startupExpiresAt?proof.startupRunId:null,...(known?{authenticationRequired:!recovered,authenticationRecovered:!!recovered}:{}),...(known&&!recovered?{canSend:false,canQueue:false,canSteer:false,sendReason:'Claudeのログイン待ちです。現役PurpleMuxタブで /login を完了してください。'}:{})};
};
export function bindAgent(a){for(const k of ['state','lifecycle','activityState','connectionState','canSend','canQueue','canSteer','sendReason','reportPending'])delete a[k];a.agentModel ||= {id:a.id,intent:null,observation:null};return a;}
export function agentChange(a,event){
 if(!a.agentModel)bindAgent(a);
 const result=transitionAgent(a.agentModel,event);if(!result.ok)throw Error('Agent transition rejected: '+result.reason);
 a.agentModel=result.value;return a;
}
/** Only transport/native facts. No request status, report flags or output prose. */
export function runtimeObservation({process,activity}){
 return {connected:true,process,activity,canSteer:false,inputPending:false};
}
// The existing transient carrier binds one interpretation to its actual read.
// Source references are non-enumerable: no payload/history copy or durable schema.
const identity=a=>JSON.stringify([a.workspaceId,a.tabId,a.sessionName]);
export const observationMaxAge=300000;
const stopIdentity=a=>createHash('sha256').update(JSON.stringify([identity(a),a.connection,a.ownedProcesses,a.runtimeUpgrade?.operationId,a.launchReceipt])).digest('hex');
// A stop is a different observation boundary from a native stream read. Bind
// its current ownership recheck to this runtime; never rehabilitate old receipts.
export function recordStopObservation(a,verification,at=new Date().toISOString()){
 a.processVerification={...verification,stopObservation:{identity:stopIdentity(a),at}};
 a.terminatedAt=at;
 agentChange(a,{type:'observe',actor:'program',observation:{connected:true,process:'absent',activity:'unknown',canSteer:false}});
}
export function currentStopObservation(a){
 const p=a.processVerification?.stopObservation,o=a.agentModel?.observation;
 return !!p&&confirmedStopIntent(a)&&o?.connected&&o.process==='absent'&&a.processVerification.remainingOwned===0&&a.ownedProcesses?.length>0&&p.identity===stopIdentity(a)&&p.at===a.terminatedAt&&Number.isFinite(Date.parse(p.at))&&(!a.executionObservation||a.executionObservation.at<=Date.parse(p.at));
}
export function assertObservationHost(host,generation,current,observationGeneration=host?.observationGeneration){
 if(host&&(current!==host||host.generation!==generation||host.observationGeneration!==observationGeneration||host.closed||!host.ready))throw Error('Observation generation changed');
}
export function applyExecutionObservation(a,snapshot,status,{host,...options}={}){
 const proof={...executionBoundary(snapshot,status,options),at:Date.now(),sessionId:status.agentSessionId,generation:host?.generation,observationGeneration:host?.observationGeneration};
 Object.defineProperties(proof,{source:{value:snapshot},status:{value:status},host:{value:host},identity:{value:identity(a)}});
 a.lastCheckedAt=new Date(proof.at).toISOString();a.runtime=status;a.executionObservation=proof;
 const observation=runtimeObservation(proof);
 if(a.agentModel?.intent==='stop'&&observation.process==='absent'&&a.processVerification?.remainingOwned!==0)observation.process='unknown';
 agentChange(a,{type:'observe',actor:'program',observation});
 return proof;
}
export function currentExecution(a,{host=a.executionObservation?.host,snapshot,status,now=Date.now()}={}){
 const p=a.executionObservation;
 if(!p||now-p.at>observationMaxAge||now<p.at||p.at!==Date.parse(a.lastCheckedAt)||!a.agentModel?.observation?.connected||p.sessionId!==a.runtime?.agentSessionId)return null;
 if(!p.source||p.status!==a.runtime||p.identity!==identity(a))return null;
 if(host&&(host.closed||!host.ready||host.generation!==p.generation||host.observationGeneration!==p.observationGeneration||p.host&&p.host!==host))return null;
 if(snapshot!==undefined&&(snapshot!==p.source||status!==p.status))return null;
 return p;
}
export function observedAgent(a){
 if(currentStopObservation(a)||!a.executionObservation||currentExecution(a))return a.agentModel;
 return {...a.agentModel,observation:{connected:false,process:'unknown',activity:'unknown',canSteer:false,inputPending:a.agentModel?.observation?.inputPending}};
}
export function steeringOwner(a,runs){
 const o=observedAgent(a)?.observation,p=currentExecution(a);
 const owned=runs.filter(r=>r.agentId===a.id&&['sent','running'].includes(r.runModel?.state.kind)&&!r.runModel.supersededBy),owner=owned.length===1?owned[0]:null;
 return deriveAgent(observedAgent(a)).kind==='running'&&['codex','claude'].includes(a.provider)&&(a.provider!=='claude'||owner?.phase!=='report')&&o?.connected&&o.process==='alive'&&o.activity==='running'&&p?.steerable&&owner?.runModel.state.kind==='running'&&!owner.error&&owner.sessionId===p.sessionId?owner:null;
}
export function projectControls(a,runs){
 if(!a.agentModel)bindAgent(a);
 const observation=a.agentModel.observation;if(!observation)return;
 const owned=runs.filter(r=>r.agentId===a.id&&['sent','running'].includes(r.runModel?.state.kind)&&!r.runModel.supersededBy);
 const canSteer=steeringOwner(a,runs);
 delete a.steerTarget;if(canSteer)a.steerTarget={runId:canSteer.id,sessionId:canSteer.sessionId,turnId:canSteer.turnId};
 agentChange(a,{type:'observe',actor:'program',observation:{...observation,canSteer:!!canSteer,inputPending:owned.length>0}});
}
