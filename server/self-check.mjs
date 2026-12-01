import {checkPage} from './self-check-page.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const pathProbe=readFileSync(new URL('./self-check-paths.py',import.meta.url),'utf8');
import {connectionArgs} from './agent-connection.mjs';
import {resolve} from 'node:path';
import {CheckRefresh,budgets} from './self-check-refresh.mjs';
import {CheckEvidence} from './self-check-evidence.mjs';
import {reconcileDiagnosticReservation,isDiagnosticRun,diagnosticAuthority} from './self-check-reservation.mjs';
import {setImmediate as yieldTask} from 'node:timers/promises';
import {hostKey} from './host-events.mjs';

// A verdict is a read model, never an execution outcome or a permission grant.
export function verdict({id,subject,root=subject,at,ttl=90000,value,applicable=true,ok,impact,next,owner='村の管理担当'},now=Date.now()){
 const state=!applicable?'not-applicable':!Number.isFinite(at)||now-at>ttl||value===undefined?'unconfirmed':ok(value)?'healthy':'abnormal';
 const fields=['connected','process','activity','verified','matches','mode','free','rss','loopMs','integrity','missingReferences','handoverInvalid','compatible','cliReadable','reachable','httpStatus','reason','present','count','oldest','blocked','ms'];const facts=value===undefined?{available:false}:value===null||typeof value!=='object'?{value}:Object.fromEntries(fields.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
 return {id,subject,root,facts,observedAt:at??null,expiresAt:Number.isFinite(at)&&Number.isFinite(ttl)?at+ttl:null,state,impact,next,owner};
}
export function capabilityVerdict(observation,feature,now=Date.now()){
 const requirements={initialCodexLaunch:v=>v?.ownedInput===1&&v?.client===1,launchProfile:v=>v?.provider==='claude'&&v?.version===1&&v?.arguments===true&&v?.sessionStart===true,guardedCodexInput:v=>v?.version===1&&v?.readOnlyEmptyCheck===true};
 const result=verdict({id:'capability:'+feature,subject:observation.subject,root:observation.subject,at:observation.at,ttl:300000,value:observation.value,ok:v=>!!requirements[feature]?.(v?.[feature]),impact:'この接続先では要求された操作の対応を確認できません',next:'管理担当がCLIと接続先serverを対応構成へ更新し、再確認してください'},now);result.facts={requiredFeature:feature,...Object.fromEntries(['version','provider','ownedInput','client','arguments','sessionStart','readOnlyEmptyCheck'].filter(k=>Object.hasOwn(observation.value?.[feature]||{},k)).map(k=>[k,observation.value[feature][k]]))};return result;
}
export function requireCapability(observation,feature,now){const result=capabilityVerdict(observation,feature,now);if(result.state!=='healthy')throw Object.assign(Error(result.impact+'。'+result.next),{status:409,check:result});return result;}

// Configuration generation is evidence, not an incident identity. Recovery requires
// two distinct fresh observations, so repeated reads of one cache cannot resolve it.
export function reconcileEpisodes(previous,checks,now){
 const episodes=structuredClone(previous||{}),groups=new Map();
 for(const c of checks){const list=groups.get(c.root)||[];list.push(c);groups.set(c.root,list);}
 for(const [key,rows] of groups){
  const bad=rows.filter(c=>(c.state==='abnormal'||c.state==='unconfirmed')&&!c.refreshPending);let e=episodes[key];
  if(bad.length){
   if(!e&&Object.keys(episodes).length>=128)continue;
   if(!e||e.resolvedAt)e=episodes[key]={key,number:(e?.number||0)+1,openedAt:now};
   e.checks=[...new Set([...(e.checks||[]),...bad.map(c=>c.id+':'+(c.subject||c.root))])].sort();delete e.healthyAt;
  }else if(e&&!e.resolvedAt){
   const covered=rows.filter(c=>c.state==='healthy'&&e.checks.includes(c.id+':'+(c.subject||c.root)));
   if(e.checks.some(id=>!covered.some(c=>id===c.id+':'+(c.subject||c.root))))continue;
   const at=Math.min(...covered.map(c=>c.observedAt));
   if(Number.isFinite(at)&&at>e.openedAt){if(!e.healthyAt)e.healthyAt=at;else if(at-e.healthyAt>=30000)e.resolvedAt=now;}
  }
 }
 return episodes;
}
export function runtimeIdentity(a,trackedSessions,now,connected=a.agentModel?.observation?.connected){
 const current=a.runtime?.agentSessionId,prior=a.observedSessionId,required=!!prior||trackedSessions.length>0;
 const applicable=a.agentModel?.intent!=='stop'&&(!!current||required);
 return verdict({id:'runtime-identity',subject:a.id,root:a.id,at:Date.parse(a.lastCheckedAt),ttl:Infinity,applicable,
  value:!connected||!current?undefined:{matches:(!prior||current===prior)&&trackedSessions.every(id=>id===current)},ok:v=>v.matches,
  impact:'現在のsessionを追跡中の履歴と照合できません',next:'担当が現在runtimeと旧session履歴を別々に確認してください。旧履歴の終端だけで正常化しません'},now);
}
// Inspect a current execution/continuation, not every idle registration.
export function executionVerdict(a,host,hasCurrentWork,now=Date.now()){
 const proof=a.executionObservation,at=Date.parse(a.lastCheckedAt),current=a.runtime?.agentSessionId;
 const applicable=!!a.tabId&&!a.initialInput&&a.agentModel?.intent!=='stop'&&!!(current||a.observedSessionId||hasCurrentWork);
 const row=verdict({id:'execution-boundary',subject:a.id,root:a.id,at:proof?.at,ttl:Infinity,applicable,
  value:host?.ready&&proof?.generation===host.generation&&a.agentModel?.observation?.connected&&proof?.at===at&&proof?.available&&proof.sessionId===current?{matches:!proof.staleBusy,reason:proof.reason}:undefined,
  ok:v=>v.matches,impact:'端末の処理中表示とnative終端証拠が食い違っています',
  next:'基盤担当が同じsession・入力・turnの終端を確認してください。継続は依頼元の通常操作で再照合し、失敗を成功化・自動再送しません'},now);
 if(row.state==='healthy'){row.impact='現在の実行証拠に不一致は観測されていません';row.next='操作の入口で新しい証拠と元許可を再照合します';}
 if(row.state==='unconfirmed')row.impact='現在の実行・継続対象を判定するnative証拠が不足しています';
 if(row.state==='not-applicable'){row.impact='現在の実行・継続対象がないため、この照合は対象外です';row.next='操作の入口では新しい証拠で確認します。Agent全体の正常を保証する判定ではありません';}
 return row;
}
export class SelfCheck {
 constructor(d,{clock=Date.now,interval=30000}={}){Object.assign(this,{d,clock,interval});this.checks=[];this.capabilities=new Map();this.closed=false;this.paused=d.data.selfCheckPaused===true;this.lastCompleted=null;this.lastStarted=null;this.startedAt=clock();this.inflight=new Map();this.registrations=new Map();this.activeRuns=new Map();this.currentWorkByRequest=new Map();this.currentWorkAgents=new Map();this.evidence=new CheckEvidence(d,{clock});this.refresh=new CheckRefresh(this);}
 register(q,w){this.registrations.set(q,w);}
 updateWork(q,id=q?.id){
  for(const agent of this.currentWorkByRequest.get(id)||[]){const n=this.currentWorkAgents.get(agent)-1;if(n)this.currentWorkAgents.set(agent,n);else this.currentWorkAgents.delete(agent);}
  const agents=new Set((q?.requestGraph?.nodes||[]).filter(w=>w.state?.kind==='active'&&w.currentRunId&&w.assignee).map(w=>w.assignee));
  if(agents.size)this.currentWorkByRequest.set(id,agents);else this.currentWorkByRequest.delete(id);
  for(const agent of agents)this.currentWorkAgents.set(agent,(this.currentWorkAgents.get(agent)||0)+1);
 }
 updateRuns(changes){for(const c of changes||[]){if(c.kind==='requests'){this.updateWork(c.body&&JSON.parse(c.body),c.id);continue;}if(c.kind!=='runs')continue;const r=c.body&&JSON.parse(c.body);if(r&&['queued','sent','running'].includes(r.runModel?.state.kind))this.activeRuns.set(c.id,r);else this.activeRuns.delete(c.id);}}
 pause(value){this.paused=value;if(value){this.refresh.close();this.evidence.pause();}this.d.events?.emit('change');}
 refreshJobs(){
  const jobs=[],groups=new Map();
  for(const a of this.d.data.agents){if(a.deletedAt||a.agentModel?.intent==='stop')continue;const host=hostKey(a),reference=this.connectionReference(a),key='config:'+host+':'+reference;if(!groups.has(key))groups.set(key,{key,host,reference,members:[]});groups.get(key).members.push(a);}
  const hosts=new Set();
  for(const group of groups.values()){
   const {key,host:hostId,reference,members}=group,host=this.d.monitor?.hosts.get(hostId),generation=host?.generation;
   if(!hosts.has(hostId)){
    hosts.add(hostId);jobs.push({key:'cap:'+hostId,host:hostId,signature:generation,refresh:budgets.remote.refresh,ready:()=>!!this.d.monitor?.hosts.get(hostId)?.ready,run:async signal=>{
     let value;try{value=JSON.parse(await host.executeRead(['purplemux','tab','capabilities'],{signal}));}catch{}
     if(signal.aborted||this.d.monitor?.hosts.get(hostId)!==host||host.generation!==generation||!host.ready)return false;
     this.capabilities.set(hostId,{subject:hostId,at:this.clock(),value,generation});return !!value;
    }});
   }
   jobs.push({key,host:hostId,signature:generation,refresh:budgets.remote.refresh,ready:()=>!!this.d.monitor?.hosts.get(hostId)?.ready,run:async signal=>{
    const a=members[0],c=this.connection(a);let access,paths;
    try{const result=JSON.parse(await host.executeRead([...connectionArgs(c,a.id),'--connection-check','rules','get','work'],{signal}));access={compatible:result.ok&&result.clientConnectionVersion===1&&result.result?.revision===this.d.rules.specification('work').revision};}catch{}
    if(!signal.aborted)try{paths=JSON.parse(await host.executeRead(['python3','-c',pathProbe,c.cliPath,c.url,a.provider==='claude'?'claude':'codex',host.connection?.connectionType==='local'?(host.localBin||'purplemux'):'purplemux'],{signal}));}catch{}
    if(signal.aborted||this.d.monitor?.hosts.get(hostId)!==host||host.generation!==generation||!host.ready)return false;
    // One proof per connection/provider/generation, projected to current members below.
    for(const [kind,value] of [['access',access],['paths',paths],['network',paths?.network]])this.evidence.record(kind+':'+key,value?{...value,observerGeneration:generation,reference}:undefined);
    return !!access&&!!paths;
   }});
  }
  for(const kind of ['distribution','storage'])jobs.push({key:kind,host:'local-evidence',signature:kind,refresh:budgets[kind].refresh,ready:()=>true,run:async signal=>{if(kind==='storage')await this.evidence.snapshot({signal});else await this.evidence.distribution({signal});return !!this.evidence.values.get(kind)?.value;}});
  return jobs;
 }
 comprehensive(){if(this.closed||this.paused)return Promise.resolve();const jobs=this.refreshJobs();this.refresh.request(jobs);return this.refresh.run(jobs).then(()=>this.collect());}
 connectionReady(){if(!this.closed&&!this.paused)void this.refresh.run(this.refreshJobs());}
 start(){if(this.timer||this.closed)return;for(const r of this.d.data.runs)if(['queued','sent','running'].includes(r.runModel?.state.kind))this.activeRuns.set(r.id,r);for(const q of this.d.data.requests)this.updateWork(q);for(const q of this.d.data.requests)for(const w of q.requestGraph?.nodes||[])if(w.selfResume?.diagnostics)this.register(q.id,w.id);if(this.timer||this.closed)return;this.timer=setInterval(()=>void this.tick(),this.interval);this.timer.unref();void this.tick();}
 close(){this.closed=true;this.refresh.close();this.evidence.close();clearInterval(this.timer);this.timer=null;}
 snapshot(options={}){const page=checkPage(this.checks,this.lastCompleted,options);const bindings=[...this.registrations].flatMap(([qid,wid])=>{const q=this.d.data.requests.find(q=>q.id===qid),w=q?.requestGraph.nodes.find(w=>w.id===wid);if(!w)return [];return [{assignee:w.assignee,state:diagnosticAuthority(this.d,q,w,w.selfResume?.diagnostics?.binding)?w.selfResume?.current?.status:'invalid',workState:w.state.kind,pending:Object.values(w.selfResume?.diagnostics?.episodes||{}).filter(e=>!e.resolvedAt&&!e.deliveryId).length}];});this.investigation=bindings.length?'調査担当: '+bindings.map(b=>(this.d.data.agents.find(a=>a.id===b.assignee)?.name||'担当不在')+' / '+(b.state==='scheduled'?'異常待ち':b.state==='delivered'?'調査・報告待ち（自動再送なし）':'監視予約は終了。担当が再登録してください')+(b.pending?' / 保留 '+b.pending+'件':'')).join('、'):null;return {paused:this.paused,lastCompleted:this.lastCompleted,error:this.error||(!this.paused&&this.lastCompleted&&this.clock()-this.lastCompleted>90000?'検査の更新が止まっています。管理担当が確認してください':null),...page,checking:!!this.pending||!!this.refresh.pending,limitation:'村が停止している間は自己報告できません。',investigation:this.investigation||'調査担当のイベント待ち登録を確認してください'};}
 connection(a){return a.villageConnection||{url:this.d.villageUrl,cliPath:resolve('scripts/village.mjs')};}
 connectionReference(a){return createHash('sha256').update(JSON.stringify([this.connection(a),a.provider])).digest('hex');}
 async capability(a,feature){const subject=hostKey(a);let value;try{value=await this.d.pmux(a,'tab','capabilities');}catch{}const obs={subject,at:this.clock(),value,generation:this.d.monitor?.hosts.get(subject)?.generation};this.capabilities.set(subject,obs);return requireCapability(obs,feature,this.clock());}
 tick(){if(this.closed||this.paused)return Promise.resolve();if(this.pending)return this.pending;this.pending=this.collect().then(()=>{void this.refresh.run(this.refreshJobs());}).catch(error=>{this.error='検査を完了できません。管理担当が保存・接続状態を確認してください。';this.internalError=error;}).finally(()=>{this.pending=null;});return this.pending;}
 initialWaiting(a,now){
  if(!a||a.error||Number.isFinite(Date.parse(a.lastCheckedAt))||a.executionObservation||a.agentModel?.observation?.process==='absent')return false;
  if(now-this.startedAt<90000)return true;
  const created=Date.parse(a.createdAt),monitor=this.d.monitor;
  // Existing queued observation, not an extra grace timer or evidence of health.
  return Number.isFinite(created)&&created<=now&&now-created<90000&&!!a.initialInput&&!!monitor?.hosts.get(hostKey(a))?.ready&&monitor.agents?.has(a.id)&&!!(monitor.dirty?.has(a.id)||monitor.running?.has(a.id));
 }
 async collect(){
  this.lastStarted=this.clock();await this.evidence.local();const now=this.clock(),rows=[];let count=0,slice=performance.now();const yieldBudget=async()=>{if(++count%8===0||performance.now()-slice>4){await yieldTask();slice=performance.now();}};const agents=new Map();for(const a of this.d.data.agents){agents.set(a.id,a);await yieldBudget();}const add=x=>rows.push(verdict(x,now));
  const trackedSessions=new Map();for(const r of this.activeRuns.values()){await yieldBudget();const sid=r.sessionId||r.agentSessionId||r.baselineRuntime?.sessionId;if(sid){const list=trackedSessions.get(r.agentId)||[];list.push(sid);trackedSessions.set(r.agentId,list);}}
  // Collection reads existing observations. The same tick separately schedules only due bounded refreshes.
  for(const [key,h] of this.d.monitor?.hosts||[]){add({id:'connection',subject:key,at:h.lastReceived,value:h.ready,ok:v=>v===true,impact:'接続先を観測できません',next:'接続担当が経路・認証を確認してください'});}
  for(const a of this.d.data.agents){
   if(a.deletedAt)continue;await yieldBudget();if(this.closed||this.paused)return;
   const root=hostKey(a),at=Date.parse(a.lastCheckedAt),o=a.agentModel?.observation;
   add({id:'runtime',subject:a.id,root,at,ttl:Infinity,value:this.d.monitor?.hosts.get(root)?.ready&&o?.connected&&(!a.executionObservation||a.executionObservation.generation===this.d.monitor?.hosts.get(root)?.generation)?o:undefined,applicable:!!a.tabId&&a.agentModel?.intent!=='stop',ok:v=>v.process==='alive',impact:'Agentの実体を確認できません',next:'担当が保存された所有情報と実接続先を照合してください'});
   add({id:'contract',subject:a.id,root:a.id,at:now,applicable:a.agentModel?.intent!=='stop',value:a.inputEnvelope?{mode:a.inputEnvelope.mode,matches:a.inputEnvelope.hash===createHash('sha256').update(this.d.startupInstructions(a)).digest('hex')}:undefined,ok:v=>v.mode==='startup-v2'&&v.matches,impact:'起動契約の確認が必要です',next:'配置担当が保存契約とCLI参照を確認してください。起動済み契約は書き換えません'});
   if(a.agentModel?.observation?.process==='absent')add({id:'deletion-evidence',subject:a.id,root:a.id,at,value:a.processVerification?{verified:a.processVerification.remainingOwned===0}:undefined,ok:v=>v.verified,impact:'停止済みAgentの削除に必要な証拠が不足しています',next:'管理担当が通常の削除前照合で所有tabとprocessを確認してください'});
   const identity=runtimeIdentity(a,trackedSessions.get(a.id)||[],now,this.d.monitor?.hosts.get(root)?.ready&&o?.connected);
   // Runtime is deliberately not persisted. Show cold-start uncertainty, but
   // allow the shared monitor one bounded observation window before dispatch.
   if(identity.state==='unconfirmed'&&this.initialWaiting(a,now))identity.refreshPending=true;
   rows.push(identity);
   // Reuse the monitor's native proof; no separate SSH poll or history scan.
   rows.push(executionVerdict(a,this.d.monitor?.hosts.get(root),this.currentWorkAgents.has(a.id)||trackedSessions.has(a.id),now));
   if(a.runtimeUpgrade)add({id:'replacement',subject:a.id,root:a.id,at:now,value:a.runtimeUpgrade.state!=='unknown',ok:Boolean,impact:'交換候補の準備結果が不明です',next:'管理担当が保存候補を確認してください。再作成しません'});
  }
  for(const r of this.activeRuns.values()){
   await yieldBudget();
   if(this.closed||this.paused)return;const a=agents.get(r.agentId),m=r.runModel,diagnostic=isDiagnosticRun(this.d,r);
   if(m.supersededBy){const successor=this.d.flow.run(m.supersededBy);add({id:'tracking-successor',subject:r.id,root:diagnostic?'self-check':r.agentId,at:now,value:!!successor&&successor.agentId===r.agentId&&successor.id!==r.id,ok:Boolean,impact:'未終了trackingの後継参照を確認できません',next:'仕事担当が同turnの履歴を照合してください。自動終端化は行いません'});}
   add({id:'tracking',subject:r.id,root:diagnostic?'self-check':a?hostKey(a):r.agentId,at:now,value:!a?false:!a.agentModel?.observation?.connected||a.agentModel.observation.process==='unknown'?undefined:a.agentModel.observation.process!=='absent',ok:Boolean,impact:'未終了の記録とAgentの実体が一致しません',next:'仕事担当が旧sessionの履歴と同turn後継関係を確認してください。成功への変更・再送はしません'});
   if(m.state.kind==='queued')add({id:'queue',subject:r.id,root:diagnostic?'self-check':r.agentId,at:now,value:now-Date.parse(r.createdAt||r.at),ok:v=>Number.isFinite(v)&&v<300000,impact:'処理待ちが続いています',next:'仕事担当が未送信の理由を確認してください'});
  }
  // Re-observe only unresolved durable transitions by indexed SQLite reads.
  // A second tick rereading the same host cache is not a recovery observation.
  const pendingFacts=new Map();for(const [qid,wid] of this.registrations){const q=this.d.flow.root(qid),w=this.d.flow.work(q,wid);for(const e of Object.values(w.selfResume?.diagnostics?.episodes||{}))if(!e.resolvedAt)for(const key of e.checks||[])if(pendingFacts.size<128)pendingFacts.set(key,e.key);}
  for(const [key,root] of pendingFacts){
   const colon=key.indexOf(':'),id=key.slice(0,colon),subject=key.slice(colon+1);
   if(!['queue','tracking','tracking-successor','replacement','runtime-identity'].includes(id))continue;
   await yieldBudget();if(this.closed||this.paused)return;
   const kind=['replacement','runtime-identity'].includes(id)?'agents':'runs';
   const raw=this.d.store.db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,subject),r=raw&&JSON.parse(raw.body);
   let value;
   if(r&&kind==='runs'&&!['queued','sent','running'].includes(r.runModel?.state.kind))value=true;
   else if(r&&id==='queue'&&r.runModel?.state.kind!=='queued')value=true;
   else if(r&&id==='replacement'&&r.runtimeUpgrade?.state==='adopted')value=true;
   if(value===true){const previous=rows.find(c=>c.id===id&&c.subject===subject)||this.checks.find(c=>c.id===id&&c.subject===subject);const i=rows.findIndex(c=>c.id===id&&c.subject===subject);if(i>=0)rows.splice(i,1);add({...previous,id,subject,root,at:now,value,ok:Boolean});}
  }
  for(const a of this.d.data.agents){
   if(a.deletedAt||a.agentModel?.intent==='stop')continue;await yieldBudget();
   const root=hostKey(a),host=this.d.monitor?.hosts.get(root),reference=this.connectionReference(a);
   for(const kind of ['access','paths','network']){
    const evidence=this.evidence.values.get(kind+':config:'+root+':'+reference),proof=evidence?.value;
    const value=host?.ready&&proof?.observerGeneration===host.generation&&proof?.reference===reference?proof:undefined;
    add({id:kind,subject:a.id,root,at:evidence?.at,ttl:budgets.remote.ttl,value,ok:v=>kind==='access'?v.compatible:kind==='network'?v.reachable:v.cliReadable&&v.node?.versionAvailable&&v.purplemux?.available&&(a.provider==='claude'?v.claude?.versionAvailable:v.codex?.versionAvailable),impact:kind==='network'?'認証なしHTTPの到達を確認できません（認証付きCLIとは別の確認です）':kind==='paths'?'AgentのCLI実行経路を確認できません':'接続先の認証付きCLI読取を確認できません',next:'接続担当がこのAgentの配置・経路・認証を確認してください'});
   }
  }
  for(const [id,{at,value}] of new Map([['storage',{}],['distribution',{}],...this.evidence.values])){
   if(/^(access|paths|network):/.test(id))continue;
   add({id,subject:'village',root:id,at,ttl:budgets[id]?.ttl||(id==='conversation-latency'?86400000:90000),value,ok:v=>id==='conversation-latency'?v.ms<3000:id==='resources'?v.free>64*1024*1024&&v.loopMs<200:id==='storage'?v.integrity&&v.missingReferences===0&&v.handoverInvalid===0:v.present,impact:({resources:'資源に余裕がありません',storage:'保存整合性の確認が必要です',distribution:'配布物を確認できません'})[id]||'観測を確認できません',next:'運用担当が記録を確認してください。診断から修復は行いません'});
  }
  for(const key of new Set(this.d.data.agents.filter(a=>!a.deletedAt&&a.agentModel?.intent!=='stop').map(hostKey))){const obs=this.capabilities.get(key)||{subject:key,at:null};const connected=this.d.monitor?.hosts.get(key)?.ready&&obs.generation===this.d.monitor?.hosts.get(key)?.generation;for(const feature of new Set(this.d.data.agents.filter(a=>!a.deletedAt&&a.agentModel?.intent!=='stop'&&hostKey(a)===key).map(a=>a.provider==='claude'?'launchProfile':'initialCodexLaunch'))){rows.push(capabilityVerdict({...obs,value:connected?obs.value:undefined},feature,now));}}
  add({id:'persistence',subject:'village',at:now,value:!this.d.persistence.failure,ok:Boolean,impact:'保存結果を確認できません',next:'保存担当が証拠と安全なsnapshotを確認してください'});
  add({id:'monitor',subject:'monitor',at:now,value:this.d.monitor? !this.d.monitor.error:undefined,ok:Boolean,impact:'観測処理が失敗しています',next:'管理担当が検査ログを確認してください'});
  const n=this.d.notifier||{};add({id:'notification-journal',subject:'notifications',at:now,value:n.journalAvailable,ok:v=>v!==false,impact:'通知記録を確認できません',next:'通知担当が記録の読取と滞留を確認してください。再送はしません'});
  const backlog=n.diagnosticStatus?.();add({id:'notification-backlog',subject:'notifications',at:now,value:backlog,ok:v=>v.count===0||Number.isFinite(v.oldest)&&now-v.oldest<120000,impact:'通知の処理結果が未確定のまま滞留しています',next:'通知担当が保存記録を照会してください。再送しません'});
  const stream=this.d.changeStream;add({id:'sse-backpressure',subject:'village',at:now,value:stream?{blocked:[...stream.clients].some(r=>r.writableLength>65536)}:undefined,ok:v=>!v.blocked,impact:'画面への更新配信を確認してください',next:'UI担当が接続と遅延を確認してください。端末側の受信は別確認が必要です'});
  if(!this.evidence.values.has('conversation-latency'))add({id:'conversation-latency',subject:'village',at:null,value:undefined,applicable:false,ok:()=>true,impact:'会話読取の観測はまだありません',next:'通常の会話取得で計測します'});
  if(this.closed||this.paused)return;
  for(const c of rows)c.target=agents.get(c.subject)?.name||(c.subject==='village'?'村':c.subject==='notifications'?'通知':c.subject==='monitor'?'観測接続':c.root==='local'||c.subject==='local'?'村と同じホスト':c.root?.startsWith('ssh:')||c.subject?.startsWith('ssh:')?'遠隔接続':agents.get(c.root)?.name||'仕事の記録');
  // Shared monitor bootstrap is not a failed observation. Bound the wait from
  // service start, never from reconnect; keep all rows visible as unconfirmed.
  for(const c of rows){
   if(c.state!=='unconfirmed')continue;
   if(c.id==='connection'){
    const host=this.d.monitor?.hosts.get(c.subject);
    if(host&&!Number.isFinite(host.lastReceived)&&now-this.startedAt<90000)c.refreshPending=true;
   }else if(c.id==='runtime'||c.id==='tracking'||c.id==='execution-boundary'){
    const a=agents.get(c.id!=='tracking'?c.subject:this.activeRuns.get(c.subject)?.agentId);
    if(this.initialWaiting(a,now))c.refreshPending=true;
   }
  }
  // Initial discovery/short refresh backlog is visible, but is not an incident storm.
  for(const c of rows)if(c.state==='unconfirmed'){
   const a=agents.get(c.subject),key=['access','paths','network'].includes(c.id)&&a?'config:'+hostKey(a)+':'+this.connectionReference(a):c.id.startsWith('capability:')?'cap:'+c.subject:budgets[c.id]?c.id:null;
   if(key)c.refreshPending=this.refresh.waiting(key,now)||(!this.refresh.attempts.has(key)&&Number.isFinite(c.expiresAt)&&now-c.expiresAt<60000);
  }
  this.checks=rows;this.lastCompleted=now;this.error=null;
  for(const [qid,wid] of this.registrations){if(this.closed||this.paused)return;const q=this.d.flow.root(qid),w=this.d.flow.work(q,wid);await reconcileDiagnosticReservation(this.d,q,w,rows,now);}
  this.d.events?.emit('change');
 }
}
