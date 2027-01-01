import {registrationGuidance,registrationError} from './registration-guidance.mjs';
import {resetPlan,prepareReset,advanceReset,resumeReset,resetHeld} from './runtime-reset.mjs';
import {verifyVillageStartup} from './startup-format.mjs';
import {requireWorkplace} from './workplace.mjs';
import {verifiedStartup,STARTUP_DISPLAY_WINDOW_MS} from './startup-progress.mjs';
import {contractIdentity,assertContractIdentity,assertSlotContract} from './contract-identity.mjs';
import {prepareProjectMigration,endedProjectHistory} from './project-migration.mjs';
import {discoverTerminalHosts,terminalLink} from './terminal-links.mjs';
import {observeAuthentication} from './authentication-observation.mjs';
import {startupReview} from './startup-review.mjs';
import {closedRuntimeHistory} from './closed-runtime-history.mjs';
import {projectManaged,ensureProjectWorkspace,prepareProjectAgent,releaseProjectShell,syncProjectNames,syncAgentName,recordProjectProcesses} from './project-workspaces.mjs';
import {verifyPaneOwnerScript,verifyUnusedShellScript} from './processes.mjs';
import {transferWorkPlan,transferWork,endMonitorPlan,endMonitor} from './work-management.mjs';
import {recordStopObservation} from './agent-lifecycle.mjs';
import {reconcileRuntimeStop} from './reconcile-runtime-stop.mjs';
import {publicAgentState} from './agent-presentation.mjs';
import {hostKey} from './host-events.mjs';
import {needsStopIntent} from './agent-stop-check.mjs';
import {diagnosticInputsIntact} from './self-check-reservation.mjs';
import {SelfCheck,requireCapability} from './self-check.mjs';
import {inputScopesIntact} from './conversation-input-scope.mjs';
import {initialInputObservation,applyInitialObservation,reserveInitialInput} from './initial-input.mjs';
import {settleSupersededConversation} from './conversation-turn-observation.mjs';
import {closedExecutionRecords,continuationBoundary,continuationScopeIntact} from './purpose-continuation.mjs';
import {initialRelayObservation,bindInitialRelayRuntime} from './relay-initial-launch.mjs';
import {previewMessages} from './secretary-preview.mjs';
import {retireDecisionReminder} from './conversation-decision-recovery.mjs';
import {secretaryHandoverPlan,handoverSecretary} from './secretary-handover.mjs';
import {retirementIntact,retirementRunAllowed,latestRetirement} from './legacy-retirement.mjs';
import {noCurrentRuntimeSends} from './adopted-fresh-runtime.mjs';
import {launchProfile as parseLaunchProfile,launchReceiptMatches,launchProfileReady} from './launch-profile.mjs';
import {stoppedRuntimeEvidence} from '../src/stopped-runtime.js';
import {currentRuntimeWorkplaceAllowed} from '../src/runtime-connection-identity.js';
import {SecretaryCommands} from './secretary-commands.mjs';
import {Conversations} from './conversations.mjs';
import {migrateCommonRequests} from './common-request-migration.mjs';
import {PartitionStore} from './partition-store.mjs';
import {RequestUnits} from './request-units.mjs';
import {EventEmitter} from 'node:events';
import {EventMonitor} from './event-monitor.mjs';
import {migrateProjectOrder} from './project-order-migration.mjs';
import {orderedProjects,orderedProjectAgents} from '../src/board-state.js';
import {migrateUnifiedStore} from './unified-request-migration.mjs';
import {quarantineRequests,quarantinedRun} from './request-integrity.mjs';
import {PersistenceBoundary,checkpoint} from './persistence-boundary.mjs';
import {migrateMarkerStore} from './marker-migration.mjs';
import {remoteVillageConnection,connectionCommand,checkRemoteConnection} from './agent-connection.mjs';
import {AgentRules} from './agent-rules.mjs';
import {migrateCanonicalStore} from './canonical-migration.mjs';
import {requestStatus,requestNotificationTarget} from './request-lifecycle.mjs';
import {agentControls,bindAgent,agentChange,assertObservationHost,applyExecutionObservation,currentExecution,steeringOwner,projectControls} from './agent-lifecycle.mjs';
import {migrateAgentStore} from './agent-migration.mjs';
import {changeRun,observeRun,tracking,modelOf,runState,unconfirmed} from './run-lifecycle.mjs';
import {migrateRequestStore} from './request-migration.mjs';
import {migrateRunStore} from './run-migration.mjs';
import {inputCorrelation,installInstructionsScript,verifyInstructionsScript,startupContract,installContract} from './input-envelope.mjs';
import {sessionModel} from './session-model.mjs';
import {ProjectGuides} from './project-guides.mjs';
import {humanProjection} from './report-view.mjs';
import {validWorkshopPattern} from '../src/workshop-pattern.js';
import {deleteAgent} from './agent-deletion.mjs';
import {deletionPlan,deleteProject} from './project-deletion.mjs';
import {stageAttachment} from './attachment-transfer.mjs';
import {RequestFlow} from './requests.mjs';
import {notificationEntries,reviewRevision,migrateNotificationReviews} from './notification-review.mjs';
import {agentIdentity,agentPlaceName} from '../src/agent-identity.js';
import {RuntimeReader} from './runtime-reader.mjs';
import {inputMatches,resolveInputPosition,correlate,outputBetween} from './runtime-events.mjs';
import { run } from './execution.mjs';
import { captureProcessesScript, stopProcessesScript, verifyAbsentProcessesScript } from './processes.mjs';
import { createServer } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import {appendAudit,maintainAudit} from './audit-log.mjs';
import { resolve } from 'node:path';

const fail = (message, status=409) => { throw Object.assign(new Error(message), {status}); };
const now = () => new Date().toISOString();
const ready = s => ['idle','ready-for-review'].includes(s.cliState);
const active = tracking;
const blocking = active;
// A run whose native correlation stays unresolved must not block an agent forever.
// canSend still requires a freshly observed idle CLI, so releasing the stale block
// here never races a turn that native polling still reports as busy.
const STUCK_RUN_TIMEOUT_MS = 10*60*1000;


// Human and future secretary callers share this service. No model-generated
// instruction, approval, or report is required. One server owns a state directory.
export class DirectAgents {
  constructor({dir, remote, notifier={status:()=>({enabled:false}),enqueue:async()=>({status:"disabled"})}, attachments, transferAttachment=stageAttachment, localRun=run, localBin=process.env.VILLAGE_PMUX_BIN || 'purplemux', pollMs=2000, hostFactory, villageUrl='http://127.0.0.1:5173',remoteVillageUrl=process.env.VILLAGE_PUBLIC_ORIGIN,remoteAuthRequired=!!process.env.VILLAGE_PUBLIC_ORIGIN}) {
    Object.assign(this,{dir,remote,notifier,attachments,transferAttachment,localRun,localBin,pollMs,hostFactory,villageUrl,remoteVillageUrl,remoteAuthRequired});
    this.data={version:1,workshops:[],projects:[],agents:[],runs:[]};
    this.projectGuides=new ProjectGuides(undefined,this);
    this.flow=new RequestFlow(this);this.conversations=new Conversations(this);this.secretaryCommands=new SecretaryCommands(this);this.events=new EventEmitter();
    this.persistence=new PersistenceBoundary();
    // Read committed Project settings at the final transport boundary. The gate
    // starts transport synchronously; its network completion does not hold the writer barrier.
    this.notifier.deliveryGate=(message,start)=>this.persistence.run(()=>{
      const projectId=message.projectId||this.data.agents.find(a=>a.id===message.agentId)?.projectId;
      const p=this.data.projects.find(p=>p.id===projectId);
      const reason=p?.externalNotifications===false?'project-external-notifications-disabled':p?.externalNotificationsAfter&&!(Number(message.eventAt)>Date.parse(p.externalNotificationsAfter))?'project-notification-before-enable':null;
      return reason?{reason,projectId}:{pending:start()};
    });
    this.queue=Promise.resolve(); this.locks=new Map(); this.monitors=new Map();
    this.units=new RequestUnits(this);
    this.store=new PartitionStore({dir:this.dir,capture:()=>this.data,selection:()=>this.units.selection(),affected:c=>this.units.affected(c)});
  }
  async init({watch=true}={}) {
    await mkdir(this.dir,{recursive:true});
    this.dir=await realpath(this.dir);
    if(watch){
      // Linux abstract sockets are released by the kernel even after SIGKILL.
      // A second backend must not concurrently claim the same saved mutations.
      this.owner=createServer();
      await new Promise((ok,no)=>{this.owner.once('error',no);this.owner.listen('\0ai-village-direct-'+createHash('sha256').update(resolve(this.dir)).digest('hex'),ok);});
    }
    const stored=this.store.open();
    try { this.data=stored||JSON.parse(await readFile(resolve(this.dir,'direct.json'),'utf8')); }
    catch(e) { if(e.code!=='ENOENT')throw e; }
    quarantineRequests(this.data);
    this.data=await migrateRunStore(this.dir,this.data);
    if(!this.data.unifiedRequestVersion)this.data=await migrateRequestStore(this.dir,this.data);
    this.data=await migrateAgentStore(this.dir,this.data);
    if(!this.data.unifiedRequestVersion)this.data=await migrateCanonicalStore(this.dir,this.data);
    if(!this.data.unifiedRequestVersion)this.data=await migrateMarkerStore(this.dir,this.data);
    this.data=await migrateUnifiedStore(this.dir,this.data);
    this.data=migrateCommonRequests(this.data);
    this.data.projects ||= [];
    migrateProjectOrder(this.data.projects);
    for(const p of this.data.projects)if(p.deletion?.status==='running'){p.deletion.status='partial';p.deletion.interruptedAt=now();}
    for(const w of this.data.workshops)w.connectionType ||= 'ssh';
    for(const a of this.data.agents) {
      a.connection.connectionType ||= 'ssh';
      a.inputEnvelope ||= {mode:'legacy'};
      if(a.inputEnvelope.mode==='startup-v2'&&a.inputEnvelope.hash!==createHash('sha256').update(this.startupInstructions(a)).digest('hex'))a.inputEnvelope={...a.inputEnvelope,mode:'migration-required',reason:a.inputEnvelope.reason||'startup-contract-upgrade-required'};
      a.modelInfo={available:false};
      bindAgent(a);delete a.steerTarget;
      // A removed tab identity cannot be reused; otherwise live observations expire on restart.
      if(!(a.agentModel.intent==='stop'&&a.processVerification?.remainingOwned===0&&a.terminatedAt))a.agentModel={...a.agentModel,observation:null};

    }
    for(const p of this.data.projects)if(!p.deletedAt)await this.projectGuides.initialize(p);
    this.data.conversations ||= [];
    this.terminalHosts=await discoverTerminalHosts();
    this.flow.init();this.conversations.init();
    migrateNotificationReviews(this.data,humanProjection(this.data));
    await this.save();
    if(watch){for(const name of ['local-audit.jsonl','ssh-audit.jsonl'])void maintainAudit(this.dir,name).catch(()=>{});this.flow.reporting.start();this.monitor=new EventMonitor(this,this.hostFactory?{hostFactory:this.hostFactory}:{});this.monitor.start();this.selfCheck=new SelfCheck(this);this.selfCheck.start();void this.progress().catch(()=>{});}
  }
  close(){this.selfCheck?.close();this.monitor?.close();this.flow.reporting.close();clearInterval(this.timer);this.owner?.close();this.store.close();}
  presentation(){
    if(!this.presentationCache){const view=humanProjection(this.data);this.presentationCache={...view,projects:view.projects.filter(p=>!p.deletedAt),capabilities:{secretaryConversations:true,presence:true,requestSplitting:true,requestInbox:true,steering:true,travelContexts:true,attachments:!!this.attachments},reviews:this.reviewStates(view)};}
    // Completion emphasis follows the existing revision-bound read receipt.
    // Semantic notification eligibility is shared with delivery; no runtime-idle gate.
    const live=new Map(this.data.agents.map(a=>[a.id,a]));
    return {...this.presentationCache,terminalLinkSettings:{mode:this.data.terminalLinkSettings?.mode||'ip'},agents:this.presentationCache.agents.map(a=>({...a,answerComplete:a.answerComplete===true&&this.presentationCache.reviews[a.id]?.unreviewed===true,...publicAgentState(live.get(a.id)),...terminalLink(a,this.data.terminalLinkSettings?.mode||'ip',this.terminalHosts)})),notification:this.notifier.status()};
  }
  async setTerminalLinks({mode}){
    if(!['ip','magicdns'].includes(mode))fail('リンク方式はipまたはmagicdnsです',400);
    const hosts=await discoverTerminalHosts();
    return this.persist(async()=>{this.terminalHosts=hosts;this.data.terminalLinkSettings={mode};await this.save();return {mode,hosts};});
  }
  snapshot(){return structuredClone(this.presentation());}
  reviewStates(view=humanProjection(this.data)){
    const keys=new Map(this.data.agents.map(a=>[a.id,[]]));
    for(const entry of notificationEntries(this.data))keys.get(entry.agentId)?.push(entry.key);
    const finalRequests=(this.data.requests||[]).filter(requestNotificationTarget);
    const legacy=new Set(this.data.reviewedCompletions||[]);
    return Object.fromEntries([...keys].map(([id,entries])=>{
      const revision=reviewRevision(entries);
      const reviewed=this.data.agentReviews?.[id]===revision||(!this.data.agentReviews?.[id]&&entries.every(k=>legacy.has(k)));
      const attention=finalRequests.filter(q=>q.finalAgentId===id&&!q.reviewedAt).map(q=>q.id);
      return [id,{revision,hasCompleted:entries.length>0,unreviewed:entries.length>0&&!reviewed,attention:attention.length>0,attentionRequestIds:attention}];
    }));
  }
  // Human UI viewing signal (visible, focused, Agent selected). Memory only: it never
  // changes records and is unknown after restart, which means "not watching".
  // Each page (client) reports with an increasing seq; a late, older report is ignored, and one
  // page leaving does not clear another page that is still viewing.
  markPresence(id,{viewing=true,client='page',seq=0}={}){
    this.agent(id);
    if(typeof viewing!=='boolean')fail('viewingはtrue/falseです',400);
    if(typeof client!=='string'||!/^[\w-]{1,64}$/.test(client)||!Number.isSafeInteger(seq)||seq<0)fail('clientとseqが不正です',400);
    const pages=(this.presence ||= new Map()).get(id)||new Map(),last=pages.get(client);
    if(last&&seq<last.seq)return {ok:true,viewing:!!last.at,stale:true};
    pages.set(client,{seq,at:viewing?Date.now():null});
    // Bound memory: forget pages that have not reported for 10 minutes.
    for(const [key,value] of pages)if(key!==client&&Date.now()-(value.updatedAt||0)>600000)pages.delete(key);
    pages.get(client).updatedAt=Date.now();this.presence.set(id,pages);return {ok:true,viewing};
  }
  // Latest viewing report among this Agent's pages (undefined when none is viewing).
  presentAt(id){let at;for(const p of this.presence?.get(id)?.values()||[])if(p.at&&!(at>=p.at))at=p.at;return at;}
  async viewAgent(id,{revision}){return this.locked(id,()=>this.persist(async()=>{
    this.agent(id);
    if(typeof revision!=='string'||! /^[a-f0-9]{64}$/.test(revision))fail('表示したAgentのrevisionが必要です',400);
    const current=this.reviewStates()[id];
    if(revision!==current.revision)fail('新しい応答があります。表示を更新してください');
    if(!current.unreviewed&&!current.attention)return current;
    this.data.agentReviews ||= {};
    const requests=(this.data.requests||[]).filter(q=>current.attentionRequestIds.includes(q.id));
    for(const q of requests)q.reviewedAt=now();
    this.data.agentReviews[id]=revision;
    await this.save();
    return {...current,unreviewed:false,attention:false,attentionRequestIds:[]};
  }));}
  discovery(){return {agents:this.data.agents.filter(a=>!a.deletedAt&&!a.runtimeRetiredTo).map(a=>({...agentIdentity(a),leaderForProjects:this.data.projects.filter(p=>p.leaderAgentId===a.id&&!p.deletedAt).map(p=>p.id),projectId:a.projectId||null,projectName:this.data.projects.find(p=>p.id===a.projectId)?.name||null,metadataRevision:a.metadataRevision||0,displayOrder:a.displayOrder??null})),projects:structuredClone(this.data.projects.filter(p=>!p.deletedAt)),workshops:structuredClone(this.data.workshops),management:{workshopConnection:'PUT /api/direct/workshops/:id {villageConnection:{url?,cliPath,authFile?}|null}; SSH next-session connection only; never include credentials; existing runtimes unchanged',workshopPattern:'PUT /api/direct/workshops/:id {iconPattern:[none|line|diamond x8]}; null resets to stable default; omitted fields preserved',help:'node scripts/village.mjs help',agentUpdate:'PUT /api/direct/agents/:id {revision,name?,projectId?,displayOrder?:integer|null}',projects:'POST /api/direct/projects {requestId,name}; PUT /api/direct/projects/:id {revision,name?,externalNotifications?:boolean (external delivery only; no replay),suspended?:boolean,displayOrder?:integer|null (display only)}',projectDelete:'GET /api/direct/projects/:id/delete-plan; POST /api/direct/projects/:id/delete {operationId,revision,members}; deletes all member Agents, retry same operation on partial result',namePolicy:'管理ProjectはWorkspace/担当タブ名へ同期。旧方式は村表示名のみ。ID・セッションは維持。',requests:{help:'node scripts/village.mjs help',list:'GET /api/direct/requests',get:'POST /api/direct/requests/get {humanRequestId}',operations:'delegate / results / finish: POST /api/direct/requests/:operation',policy:'人間の依頼ごとに通知権1枚。正式delegateで親子を登録し、委任なしはnative正常終了、委任ありは子結果を確認後のfinishとnative正常終了で全体完了。生PurpleMux送信・旧runを自動関連付けしない。'}}};}
  project(id){return this.data.projects.find(p=>p.id===id)||fail('Projectがありません',404);}
  projectDeletePlan(id){return deletionPlan(this,id);}
  deleteProject(id,input){return deleteProject(this,id,input);}
  writableProject(id){const p=this.project(id);if(p.deletion||p.deletedAt)fail('Projectは削除処理中または削除済みです');return p;}
  secretaryHandoverPlan(id,targetId){return secretaryHandoverPlan(this,id,targetId);}
  transferWorkPlan(id,target){return transferWorkPlan(this,id,target);}
  transferWork(id,x){return transferWork(this,id,x);}
  endMonitorPlan(id){return endMonitorPlan(this,id);}
  endMonitor(id,x){return endMonitor(this,id,x);}
  handoverSecretary(id,x){return handoverSecretary(this,id,x);}
  deleteAgent(id,input){return deleteAgent(this,id,input);}
  agentDeleting(a){return !!(a.deletion||a.deletedAt||this.data.projects.find(p=>p.id===a.projectId)?.deletion);}
  writableAgent(a){if(a.secretaryHandover)fail('引継ぎ済みの旧秘書です');if(a.runtimeRetiredTo)fail('旧ランタイム保管用Agentです。新規依頼は移行先を使用してください');if(this.agentDeleting(a))fail('所属Projectは削除処理中または削除済みです');return a;}
  validName(name){if(typeof name!=='string'||!name.trim()||name.length>120)fail('名前を1〜120文字で指定してください',400);return name.trim();}
  async putProject(input,id){return this.locked('projects',async()=>{
    const p=await this.putProjectRecord(input,id);
    if(projectManaged(p)){
      if(!id){
        try{const w=this.data.workshops.find(w=>w.connectionType==='local'&&w.workplaces?.length);
          if(!w)throw Error('Project workspace requires a configured local workshop');
          await ensureProjectWorkspace(this,this.project(p.id),{connection:w,cwd:w.workplaces[0]});
        }catch(e){await this.persist(async()=>{this.project(p.id).workspaceError=e.message;await this.save();});}
      }else if('name' in input)await syncProjectNames(this,this.project(p.id));
    }
    return structuredClone(this.project(p.id));
  });}
  async putProjectRecord(input,id){return this.persist(async()=>{
    if('pinned' in input)fail('先頭固定は廃止されました。表示順を指定してください',400);
    if(id){
      const p=this.writableProject(id);
      if (!('name' in input)&&!('suspended' in input)&&!('displayOrder' in input)&&!('leaderAgentId' in input)&&!('externalNotifications' in input))fail('名前、suspendedまたはdisplayOrderを指定してください',400);
      if('externalNotifications' in input&&typeof input.externalNotifications!=='boolean')fail('externalNotificationsはbooleanです',400);
      if ('suspended' in input&&typeof input.suspended!=='boolean')fail('suspendedはbooleanです',400);
      if('displayOrder' in input&&input.displayOrder!==null&&!Number.isSafeInteger(input.displayOrder))fail('displayOrderは安全な整数またはnullです',400);
      if('leaderAgentId' in input&&input.leaderAgentId!==null){const leader=this.writableAgent(this.agent(input.leaderAgentId));if(leader.projectId!==id||leader.location!=='workshop')fail('同じProjectの工房Agentをリーダーに指定してください');}
      const name='name' in input?this.validName(input.name):p.name;
      if(!Number.isInteger(input.revision)||input.revision!==p.revision)fail('Projectが更新されています。再読込してください');
      if(this.data.projects.some(p=>!p.deletedAt&&p.id!==id&&p.name===name))fail('同名のProjectがあります');
      const enabledAfter=input.externalNotifications===true&&p.externalNotifications===false?{externalNotificationsAfter:now()}:{};
      Object.assign(p,{name,...enabledAfter,...('externalNotifications' in input?{externalNotifications:input.externalNotifications}:{}),...('leaderAgentId' in input?{leaderAgentId:input.leaderAgentId}:{}),...('displayOrder' in input?{displayOrder:input.displayOrder}:{}),...('suspended' in input?{suspended:input.suspended}:{}),revision:p.revision+1,updatedAt:now()});
      await this.save();return {...p};
    }
    if(input.workspaceMode!==undefined&&!['project','legacy'].includes(input.workspaceMode))fail('workspaceModeはprojectまたはlegacyです',400);
    const name=this.validName(input.name);
    if(typeof input.requestId!=='string'||! /^[\w-]{8,100}$/.test(input.requestId))fail('requestIdが必要です',400);
    const old=this.data.projects.find(p=>p.requestId===input.requestId);
    if(old){if(old.initialName!==name||input.workspaceMode&&input.workspaceMode!==(old.workspaceMode||'legacy'))fail('requestIdの再利用です');return {...old};}
    if(this.data.projects.some(p=>!p.deletedAt&&p.name===name))fail('同名のProjectがあります');
    const p={id:randomUUID(),requestId:input.requestId,initialName:name,name,revision:0,createdAt:now(),...(input.workspaceMode==='project'?{workspaceMode:'project'}:{})};
    await this.projectGuides.initialize(p);
    this.data.projects.push(p);await this.save();return {...p};
  });}
  async reorder(input){return this.locked('projects',()=>this.persist(async()=>{
    const {kind,id,targetId,position,revision,targetRevision,projectId}=input;
    if(!['projects','agents'].includes(kind)||!['before','after'].includes(position)||typeof id!=='string'||typeof targetId!=='string'||id===targetId)fail('並び替えの対象と位置が不正です',400);
    const members=kind==='projects'?this.data.projects.filter(p=>!p.deletedAt):this.data.agents.filter(a=>!a.deletedAt&&a.projectId===projectId);
    if(kind==='agents')this.writableProject(projectId);
    const source=members.find(x=>x.id===id),target=members.find(x=>x.id===targetId),key=kind==='projects'?'revision':'metadataRevision';
    if(!source||!target)fail('同じ一覧内の対象を指定してください',400);
    if(kind==='projects'){this.writableProject(id);this.writableProject(targetId);}
    else{this.writableAgent(source);this.writableAgent(target);}
    if(!Number.isInteger(revision)||!Number.isInteger(targetRevision)||revision!==(source[key]||0)||targetRevision!==(target[key]||0))fail('一覧が更新されています。再読込して並べ替えてください');
    const ordered=(kind==='projects'?orderedProjects(members):orderedProjectAgents(members)).filter(x=>x.id!==id);
    const index=ordered.findIndex(x=>x.id===targetId);if(index<0)fail('並び替え対象がありません',400);
    ordered.splice(index+(position==='after'?1:0),0,source);
    for(const [rank,item] of ordered.entries()){item.displayOrder=rank;item[key]=(item[key]||0)+1;}
    await this.save();return {ok:true};
  }));}
  async putProjectGuide(id,input){return this.locked('projects',async()=>{
    this.writableProject(id);
    if(typeof input.content!=='string'||!input.content.trim()||input.content.length>20000||input.content.includes('\0'))fail('方針は空白のみを除く1〜20000文字で指定してください',400);
    if(typeof input.revision!=='string'||input.revision.length>100)fail('表示した方針のrevisionが必要です',400);
    const current=await this.projectGuides.get(id);
    if(!current.available||current.revision!==input.revision)fail('方針が更新されているか取得できません。下書きを控えて再読込してください');
    return this.persist(async()=>{
      const policies=this.data.projectPolicies ||= {};
      policies[id]={content:input.content,revision:(policies[id]?.revision??0)+1};
      await this.save();return this.projectGuides.get(id);
    });
  });}
  async updateAgent(id,input){const a=await this.updateAgentRecord(id,input);if('name' in input)await syncAgentName(this,this.agent(id));return {...a,...(this.agent(id).nameSyncError?{nameSyncError:this.agent(id).nameSyncError}:{})};}
  async updateAgentRecord(id,input){return this.locked('projects',()=>this.locked(id,()=>this.persist(async()=>{
    const a=this.writableAgent(this.agent(id)),revision=a.metadataRevision||0;
    if(!Number.isInteger(input.revision)||input.revision!==revision)fail('Agentが更新されています。再読込してください');
    if(Object.keys(input).some(k=>!['revision','name','projectId','displayOrder'].includes(k))||(!('name' in input)&&!('projectId' in input)&&!('displayOrder' in input)))fail('名前、Project所属またはdisplayOrderを指定してください',400);
    const patch={metadataRevision:revision+1};
    if('name' in input)patch.name=this.validName(input.name);
    if('projectId' in input&&input.projectId!==a.projectId&&this.conversations.pendingForAgent(a.id))fail('未完了の会話配送・仕事がある秘書はProjectを変更できません');
    // A Project's leader reference must stay inside that Project. Release it explicitly first.
    if('projectId' in input&&input.projectId!==a.projectId&&(a.managedSlot||projectManaged(this.data.projects.find(p=>p.id===input.projectId))))fail('Managed Project transfer requires a stopped-generation migration plan');
    if('projectId' in input&&input.projectId!==a.projectId){const led=this.data.projects.filter(p=>!p.deletedAt&&p.leaderAgentId===a.id);if(led.length)fail('Projectのリーダーに設定されています。先にリーダーを解除してから所属を変更してください: '+led.map(p=>p.name||p.id).join(', '));}
    if('projectId' in input){if(input.projectId!==null)this.writableProject(input.projectId);patch.projectId=input.projectId;if(input.projectId!==a.projectId)patch.displayOrder=null;}
    if('displayOrder' in input){if(input.displayOrder!==null&&!Number.isSafeInteger(input.displayOrder))fail('displayOrderは安全な整数またはnullです',400);if(!(patch.projectId===undefined?a.projectId:patch.projectId))fail('Project所属が必要です',400);patch.displayOrder=input.displayOrder;}
    a.creationInput ||= {workshopId:a.workshopId,cwd:a.cwd,name:a.name,provider:a.provider||'codex',location:a.location||'workshop',projectId:a.projectId||null};
    Object.assign(a,patch);await this.save();
    return structuredClone({...a,...agentControls(a)});
  })));}
  get rules(){let url=this.villageUrl;try{url=new URL(this.notifier.status().officeUrl).origin;}catch{}return new AgentRules(url);}
  connectionRules(a){
    const canonical=this.rules,c=a?.villageConnection;
    if(!c)return canonical;
    const scoped=new AgentRules(c.url);scoped.cli=connectionCommand(c,c.rulesAgentId||a.id);
    // Transport wording is not a new policy or an authorization scope.
    const leader=scoped.leader.bind(scoped);
    scoped.leader=id=>leader(id).replace('?phase=work&action=ACTION','?phase=work&action=ACTION&agentId='+encodeURIComponent(c.rulesAgentId||a.id));
    const startup=scoped.startup.bind(scoped);
    scoped.startup=()=>startup().replace('?phase=work|report','?phase=work|report&agentId='+encodeURIComponent(c.rulesAgentId||a.id));
    const specification=scoped.specification.bind(scoped);
    scoped.specification=phase=>({...specification(phase),revision:canonical.specification(phase).revision});
    return scoped;
  }
  rulesFor(agentId){return agentId?this.connectionRules(this.data.agents.find(a=>a.villageConnection?.rulesAgentId===agentId)||this.agent(agentId)):this.rules;}
  secretaryContext(agent){const identity=agentIdentity(agent);return this.rules.discovery({agentId:agent.id,role:identity.role,location:identity.location,projectId:agent.projectId||null});}
  // Saved prerequisites only. The exchange still verifies capability, tabs and processes live.
  runtimeAdoptionBlockers(a){
    const blockers=[],add=(code,message,details={})=>blockers.push({code,message,...details});
    if(!a.managedSlot&&!projectManaged(this.data.projects.find(p=>p.id===a.projectId))&&(a.provider!=='codex'||a.connection.connectionType!=='local'))add('unsupported-connection','この接続先は同Agent内のセッション交換に未対応です。通常の入力・観測は継続できます');
    if(latestRetirement(a))add('legacy-retirement','旧履歴の移行判断が残っています。保存資料を確認してください');
    if(!stoppedRuntimeEvidence(a))add('stop-unconfirmed','現在のAgentの停止確認が必要です。状況を確認し、停止権限のある担当が通常の停止操作を行ってください。成果プロセスの終了は交換条件にしていません');
    const runs=this.data.runs.filter(r=>r.agentId===a.id&&(['sent','running'].includes(modelOf(r).state.kind)||unconfirmed(r)));
    if(runs.length)add('unresolved-runs','受付不明・未終了の実行があります。保存事実を変更せず、先に状態を確認してください',{runs:runs.map(r=>({runId:r.id,workId:r.workId,humanRequestId:r.humanRequestId,state:structuredClone(modelOf(r).state)}))});
    if(!currentRuntimeWorkplaceAllowed(a,this.data.workshops.find(w=>w.id===a.workshopId)))add('workplace-not-allowed','登録された接続先・作業場所を確認してください');
    return blockers;
  }
  instructionStatus(id){
    const a=this.agent(id),runs=this.data.runs.filter(r=>r.agentId===id),tracking=runs.filter(r=>['sent','running'].includes(modelOf(r).state.kind));
    let connectionAccess;
    if(a.connection.connectionType==='ssh'){
      const w=this.data.workshops.find(w=>w.id===a.workshopId);
      try{const next=remoteVillageConnection(w?.villageConnection,{url:this.remoteVillageUrl,authRequired:this.remoteAuthRequired});connectionAccess={runtime:a.villageConnection||null,nextSession:next,readProbeRequired:true};}
      catch(error){connectionAccess={runtime:a.villageConnection||null,error:error.message};}
      connectionAccess.note='設定変更は既存セッションへ反映されません。既存契約は保持し、必要な新セッションへの移行は別途承認してください。';
    }
    return {agentId:id,registrationGuidance,...(connectionAccess?{connectionAccess}:{}),envelope:structuredClone(a.inputEnvelope||{mode:'migration-required'}),requiredContract:startupContract(a),newSessionContract:installContract(a),
      requiresFreshSession:a.inputEnvelope?.mode!=='startup-v2'||a.runtimeUpgrade?.state==='prepared'||!contractIdentity(a).matches,
      contractIdentity:contractIdentity(a),tracking:tracking.map(r=>({runId:r.id,state:modelOf(r).state.kind,requestId:r.humanRequestId})),
      initialInput:a.initialInput?{state:'awaiting-first-input',repair:{operation:'agents prepare-runtime',agentId:id,revision:a.metadataRevision||0},note:'未起動を照合できる場合だけ契約を再配置します。起動不明には適用しません。'}:null,
      runtimeAdoption:{blockers:this.runtimeAdoptionBlockers(a),endedHistoryMigration:(()=>{try{return {eligible:true,history:endedProjectHistory(this.data,a,{preserveQueued:a.runtimeUpgrade?.state==='prepared'}),option:{preserveEndedHistory:true}};}catch(error){return {eligible:false,reason:error.message};}})(),closedHistoryMigration:(()=>{try{return {eligible:true,...closedRuntimeHistory(this.data,a),option:{preserveClosedHistory:true}};}catch(error){return {eligible:false,reason:error.message};}})(),note:'保存事実の診断です。停止前にstop-unconfirmed以外の阻害理由も確認してください。交換時にはrevision・操作状態・書込可否と、接続能力・旧tab/プロセスの不在を再確認します。阻害なしでも交換成功を保証しません。'},
      legacyRetirement:a.runtimeMigrations?.at(-1)?.legacyRetirement||null,
      retirementHolds:runs.filter(r=>r.queuedReason==='legacy-retirement-held').map(r=>({runId:r.id,workId:r.workId,humanRequestId:r.humanRequestId,reason:r.error})),
      queued:runs.filter(r=>modelOf(r).state.kind==='queued').map(r=>r.id),
      legacyCompatibility:a.legacyContract||null,legacyDispatchAllowed:false,legacyMigrationReviewDue:!!a.legacyContract,runtimeUpgrade:a.runtimeUpgrade||null,
      conversations:(this.data.conversations||[]).filter(c=>c.agentId===id).map(c=>({conversationId:c.id,requiredRead:['conversations','get',c.id]})),
      requests:this.data.requests.flatMap(q=>q.requestGraph?.nodes.filter(n=>n.assignee===id&&n.state.kind==='active').map(n=>({humanRequestId:q.id,workId:n.id,currentRunId:n.currentRunId,revision:q.revision}))||[]),
      migration:'prepare-runtimeは配送保留の準備であり、起動済み契約を修復しません。instructionsで停止以外の阻害理由と履歴保全オプションを確認→正式stop→同Agent adopt-runtime。既存queuedは保持し、交換後に同じrunが配送されるため追加followupは不要。セッション交換は同じAgentを使用し、管理対象の停止確認後にadopt-runtime {operationId,revision,handover}。別Agentを作成・指定しない。未確認の実行は自動再送しない。'};
  }
  resetPlan(){return resetPlan(this);}
  prepareReset(x){return prepareReset(this,x);}
  advanceReset(id){return advanceReset(this,id);}
  resumeReset(id){return resumeReset(this,id);}
  async prepareProjectMigration(id,x){return prepareProjectMigration(this,id,x);}
  async prepareRuntime(id,x,resetBoundary=()=>{}){
    if(!x||typeof x.operationId!=='string'||! /^[\w-]{8,100}$/.test(x.operationId)||!Number.isInteger(x.revision)||Object.keys(x).some(k=>!['operationId','revision'].includes(k)))fail('prepare-runtimeの入力が不正です',400);
    return this.locked(id,()=>this.persist(async()=>{
      resetBoundary();const a=this.writableAgent(this.agent(id));
      if(a.runtimeUpgrade?.operationId===x.operationId){if(a.runtimeUpgrade.revision!==x.revision)fail('operationIdの再利用です');return structuredClone(a.runtimeUpgrade);}
      if((a.metadataRevision||0)!==x.revision)fail('Agentが更新されています。再読込してください');
      if(a.initialInput){
       const observed=await initialInputObservation(this,a);resetBoundary();
       if(!observed?.snapshot?.initialInputReady||this.data.runs.some(r=>r.agentId===id&&['sent','running'].includes(modelOf(r).state.kind)))fail('初回起動の未実施を確認できません。statusで再観測してください');
       resetBoundary();await this.installInstructions(a);resetBoundary();
       if(a.inputEnvelope.mode!=='startup-v2')fail('未起動workspaceの契約を配置できません。接続・書込権限を確認してください');
       a.runtimeUpgrade={state:'initial-ready',operationId:x.operationId,revision:x.revision,at:now()};
       a.metadataRevision=(a.metadataRevision||0)+1;await this.save();return structuredClone(a.runtimeUpgrade);
      }
      a.runtimeUpgrade={state:'prepared',operationId:x.operationId,revision:x.revision,at:now()};a.metadataRevision=(a.metadataRevision||0)+1;await this.save();return structuredClone(a.runtimeUpgrade);
    }));
  }
  async reconcileRuntimeAdoption(id,x){
    if(!x||typeof x.operationId!=='string'||! /^[\w-]{8,100}$/.test(x.operationId)||!Number.isInteger(x.revision)||typeof x.adoptionOperationId!=='string'||Object.keys(x).some(k=>!['operationId','revision','adoptionOperationId'].includes(k)))fail('operationId/revision/adoptionOperationIdが必要です',400);
    const a=this.agent(id),u=a.runtimeUpgrade;
    if(!u?.candidate||u.operationId!==x.adoptionOperationId||!u.payload)fail('保存済みの交換候補がありません');
    return this.adoptRuntime(id,JSON.parse(u.payload),{reconcile:x});
  }
  async adoptRuntime(id,x,_context,resetBoundary=()=>{}){
    if(!x||typeof x.operationId!=='string'||! /^[\w-]{8,100}$/.test(x.operationId)||!Number.isInteger(x.revision)||typeof x.handover!=='string'||!x.handover.trim()||x.handover.length>30000||Object.keys(x).some(k=>!['operationId','revision','handover','preserveClosedHistory','preserveEndedHistory'].includes(k)))fail('同じAgentのセッション交換にはoperationId/revision/handoverを指定してください。別Agentとの交換は廃止しました',400);
    if(x.preserveClosedHistory!==undefined&&x.preserveClosedHistory!==true)fail('preserveClosedHistoryはtrueのみ指定できます',400);
    if(x.preserveEndedHistory!==undefined&&(x.preserveEndedHistory!==true||x.preserveClosedHistory))fail('preserveEndedHistoryは単独のtrueのみ指定できます',400);
    const payload=JSON.stringify(x);
    return this.locked('projects',()=>this.locked(id,async()=>{
      resetBoundary();const a=this.agent(id),old=a.runtimeMigrations?.find(m=>m.operationId===x.operationId);
      if(old){if(old.payload!==payload)fail('operationIdの再利用です');return structuredClone(old);}
      const pending=a.runtimeUpgrade;
      const reconcile=_context?.reconcile;
      if(pending?.candidate){if(pending.operationId!==x.operationId||pending.payload!==payload)fail('先行するセッション準備の結果を確認してください。新しく作成しません');if(!reconcile)return structuredClone(pending);}
      if(reconcile&&(!pending?.candidate?.managedSlot||!pending.candidate.initialInput||pending.candidate.initialInput.runId||reconcile.revision!==a.metadataRevision))fail('未起動の管理候補だけを照合できます');
      this.writableAgent(a);
      if((a.metadataRevision||0)!==x.revision+(reconcile?1:0))fail('Agentが更新されています。状態を再確認してください');
      const preserveQueued=x.preserveEndedHistory&&a.runtimeUpgrade?.state==='prepared';
      const endedHistory=x.preserveEndedHistory?endedProjectHistory(this.data,a,{preserveQueued}):null;
      const preservedHistory=x.preserveClosedHistory?closedRuntimeHistory(this.data,a):null;
      const blocker=this.runtimeAdoptionBlockers(a).find(b=>!(endedHistory&&b.code==='unresolved-runs')&&(!preservedHistory||!['unsupported-connection','unresolved-runs'].includes(b.code)));if(blocker)fail(blocker.message);
      const workshop=this.data.workshops.find(w=>w.id===a.workshopId);
      if(!preservedHistory)await this.checkCapability(a,'initialCodexLaunch');resetBoundary();
      const proof=JSON.stringify([a.ownedProcesses,a.processVerification,a.terminatedAt,a.workspaceId,a.tabId,a.sessionName]);
      const absent=async()=>{
        const checkTabs=async()=>{const {tabs}=await this.pmux(a,'tab','list','-w',a.workspaceId);
          if(!Array.isArray(tabs)||tabs.some(t=>!t||typeof t.tabId!=='string'||t.tabId===a.tabId||t.sessionName===a.sessionName))fail('旧セッションの不在を確認できません');};
        await checkTabs();
        const p=JSON.parse(await this.execute(a,['python3','-c',verifyAbsentProcessesScript,JSON.stringify(a.ownedProcesses)]));
        if(p.absent!==true||p.checked!==a.ownedProcesses.length)fail('管理対象だった旧プロセスの不在を確認できません');
        await checkTabs();
      };
      await absent();resetBoundary();
      if(!stoppedRuntimeEvidence(a)||proof!==JSON.stringify([a.ownedProcesses,a.processVerification,a.terminatedAt,a.workspaceId,a.tabId,a.sessionName]))fail('交換前の所有条件が変更されています');
      const registration=()=>JSON.stringify([a.id,a.projectId,a.workshopId,a.connection,a.cwd,a.provider,a.launchProfile,a.location]);
      const originalRegistration=registration();
      const candidate=reconcile?structuredClone(pending.candidate):{id:a.id,name:a.name,location:a.location,projectId:a.projectId,workshopId:a.workshopId,connection:structuredClone(a.connection),cwd:a.cwd,provider:a.provider,...(a.launchProfile?{launchProfile:structuredClone(a.launchProfile)}:{}),...(a.villageConnection?{villageConnection:structuredClone(a.villageConnection)}:{})};
      if(reconcile&&JSON.stringify([candidate.id,candidate.projectId,candidate.workshopId,candidate.connection,candidate.cwd,candidate.provider,candidate.launchProfile,candidate.location])!==originalRegistration)fail('保存候補の登録条件が変わっています');
      // A new contract must name the retained Agent, never a historical rules alias.
      if(candidate.villageConnection)candidate.villageConnection.rulesAgentId=id;
      assertContractIdentity(candidate);
      if(!reconcile){bindAgent(candidate);agentChange(candidate,{type:'start',actor:'human'});
      await this.persist(async()=>{resetBoundary();a.runtimeUpgrade={state:'creating',operationId:x.operationId,payload,revision:x.revision,at:now(),candidate};a.metadataRevision=(a.metadataRevision||0)+1;await this.save();});}
      try{
        resetBoundary();if(reconcile){
          const slot=await this.verifyManagedContract(candidate);
          if(slot.launchId||slot.state!=='ready'||slot.shell?.tabId!==candidate.tabId||slot.shell?.sessionName!==candidate.sessionName)throw Error('候補shellの未起動を確認できません');
          const observed=await initialInputObservation(this,candidate);
          const shell=JSON.parse(await this.execute(candidate,['python3','-c',verifyUnusedShellScript,candidate.sessionName,JSON.stringify(slot.shell)]));
          if(!observed?.snapshot?.initialInputReady||shell.unused!==true)throw Error('候補shellの未使用・プロセス世代を確認できません');
        }else if(a.managedSlot||projectManaged(this.data.projects.find(p=>p.id===a.projectId))){await prepareProjectAgent(this,candidate,resetBoundary);}else{
        const ws=await this.pmux(candidate,'workspace','create','--cwd',candidate.cwd,'--name',`AI村 ${a.name} · ${id} · session ${a.metadataRevision}`);
        if(!ws.id||!ws.initialTab?.tabId)throw Error('workspaceの作成受付を確認できません');
        await this.persist(async()=>{Object.assign(candidate,{workspaceId:ws.id,initialTabId:ws.initialTab.tabId});await this.save();});
        await this.installInstructions(candidate);
        if(candidate.inputEnvelope?.mode!=='startup-v2')throw Error('新しい起動契約の配置を確認できません');
        const {tabs}=await this.pmux(candidate,'tab','list','-w',ws.id),tab=tabs?.find(t=>t.workspaceId===ws.id&&t.tabId===ws.initialTab.tabId&&!t.agentProviderId);
        if(!tab?.sessionName)throw Error('新しい未使用shellの所有を確認できません');
        const url=new URL(workshop.baseUrl);url.searchParams.set('workspace',ws.id);url.searchParams.set('tab',tab.tabId);
        Object.assign(candidate,{tabId:tab.tabId,sessionName:tab.sessionName,initialInput:{shellTabId:tab.tabId,sessionName:tab.sessionName},terminalUrl:url.href});
        if(preservedHistory){
          const launched=await this.pmux(candidate,'tab','create','-w',ws.id,'-n',candidate.name,'-t','claude-code',...(candidate.launchProfile?['--launch-profile',JSON.stringify(candidate.launchProfile)]:[]));
          if(!launched?.tabId||!launched.sessionName)throw Error('Claude起動受付を確認できません');
          Object.assign(candidate,{tabId:launched.tabId,sessionName:launched.sessionName});delete candidate.initialInput;
          url.searchParams.set('tab',launched.tabId);candidate.terminalUrl=url.href;await this.save();
          let ready=false;
          for(let i=0;i<120;i++){
            const status=await this.pmux(candidate,'tab','status','-w',ws.id,launched.tabId);
            if(status.alive&&status.cliState==='idle'&&status.agentSessionId&&status.lastEvent?.name==='session-start'&&!status.lastUserMessage&&!status.permissionRequest){
              const native=await this.runtime(candidate,status);
              if(native.sessionId===status.agentSessionId&&native.unrecorded===true&&!native.incompleteTail&&!native.inputs.length&&!native.turns.length){candidate.runtime=status;candidate.inputEnvelope.sessionId=status.agentSessionId;ready=true;break;}
            }
            await new Promise(resolve=>setTimeout(resolve,250));
          }
          if(!ready)throw Error('新Claudeの未入力session-startを確認できません');
        }
        }
        const preparedCandidate=JSON.stringify(candidate);
        await absent();resetBoundary();
        if(registration()!==originalRegistration)throw Error('交換中にAgentの登録・接続条件が変化しました');
        if(!stoppedRuntimeEvidence(a)||proof!==JSON.stringify([a.ownedProcesses,a.processVerification,a.terminatedAt,a.workspaceId,a.tabId,a.sessionName])||!currentRuntimeWorkplaceAllowed(a,this.data.workshops.find(w=>w.id===a.workshopId)))throw Error('交換前の所有・接続条件が変化しました');
        if(preservedHistory&&JSON.stringify(closedRuntimeHistory(this.data,a))!==JSON.stringify(preservedHistory))throw Error('旧履歴が更新されています');
        if(endedHistory&&JSON.stringify(endedProjectHistory(this.data,a,{preserveQueued}))!==JSON.stringify(endedHistory))throw Error('旧履歴が更新されています');
        assertContractIdentity(candidate);
        return await this.persist(async()=>{
          resetBoundary();
          if(registration()!==originalRegistration||!stoppedRuntimeEvidence(a)||proof!==JSON.stringify([a.ownedProcesses,a.processVerification,a.terminatedAt,a.workspaceId,a.tabId,a.sessionName])||!currentRuntimeWorkplaceAllowed(a,this.data.workshops.find(w=>w.id===a.workshopId)))throw Error('保存直前に交換の所有・登録条件が変化しました');
          if(JSON.stringify(candidate)!==preparedCandidate)throw Error('保存直前に検証済み候補契約が変化しました');
          assertContractIdentity(candidate);
          if(preservedHistory&&JSON.stringify(closedRuntimeHistory(this.data,a))!==JSON.stringify(preservedHistory)||endedHistory&&JSON.stringify(endedProjectHistory(this.data,a,{preserveQueued}))!==JSON.stringify(endedHistory))throw Error('保存直前に旧履歴が更新されています');
          const keys=['villageConnection','managedSlot','workspaceId','initialTabId','tabId','sessionName','terminalUrl','runtime','observedSessionId','inputEnvelope','initialInput','modelInfo','setupRequired','ownedProcesses','processVerification','terminatedAt','lastCheckedAt','nativeTurns','launchReceipt','launchEvidence','contractVerifiedSessionId','secretaryGuideSeen'];
          const fields=o=>Object.fromEntries(keys.filter(k=>o[k]!==undefined).map(k=>[k,structuredClone(o[k])]));
          const reset=this.data.runtimeResets?.find(o=>o.members.some(m=>m.id===id&&m.stage==='adopting'));
          const record={...(reset?{resetOperationId:reset.id}:{}),...(endedHistory?{endedProjectHistory:endedHistory}:{}),...(preservedHistory?{preservedHistory}:{}),operationId:x.operationId,payload,at:now(),agentId:id,generation:a.metadataRevision,oldRuntime:fields(a),newRuntime:fields(candidate),handover:x.handover,closedExecutions:closedExecutionRecords(this.data,id),requestContexts:this.data.requests.flatMap(q=>q.requestGraph.nodes.filter(w=>w.assignee===id).map(w=>({humanRequestId:q.id,workId:w.id})))};
          if(reconcile)record.reconciliation=structuredClone(reconcile);
          for(const key of keys)delete a[key];Object.assign(a,fields(candidate));a.agentModel=candidate.agentModel;a.nativeTurns=[];delete a.error;delete a.steerTarget;
          a.runtimeUpgrade={state:'adopted',operationId:x.operationId};(a.runtimeMigrations||=[]).push(record);await this.save();return structuredClone(record);
        });
      }catch(error){
        if(error.persistenceFailure)throw error;
        return this.persist(async()=>{a.runtimeUpgrade.state='unknown';a.runtimeUpgrade.error='新セッションの準備結果を確認できません。保存された対象を確認し、自動作成・切替はしません。 '+error.message;await this.save();return structuredClone(a.runtimeUpgrade);});
      }
    }));
  }
  // Preserve the exact installed contract; new worker sessions use version 4.
  startupInstructions(a){const rules=this.connectionRules(a);return a?.inputEnvelope?.contract===5?rules.startup5():a?.inputEnvelope?.contract===4?rules.startup4():a?.inputEnvelope?.contract===3?rules.startup3():rules.startup();}
  async verifyManagedContract(a){
    const p=this.project(a.projectId),binding=await this.pmux(a,'project-workspace','get',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id})),slot=binding?.slots?.[a.managedSlot?.id];
    assertSlotContract(a,slot,a.inputEnvelope?.hash);
    if((slot.provider??'codex')!==a.provider||JSON.stringify(slot.launchProfile)!==JSON.stringify(a.launchProfile))throw Error('Managed contract/provider/profile mismatch');
    return slot;
  }
  async installInstructions(a){
    assertContractIdentity(a);
    if(a.managedSlot){const slot=await this.verifyManagedContract(a);if(a.initialInput&&!slot.launchId&&slot.contractHash===createHash('sha256').update(this.startupInstructions(a)).digest('hex')){a.inputEnvelope.mode='startup-v2';delete a.inputEnvelope.reason;await this.save();}return;}

    if(a.tabId){
     const observed=await initialInputObservation(this,a);
     if(!observed?.snapshot?.initialInputReady||this.data.runs.some(r=>r.agentId===a.id&&['sent','running'].includes(modelOf(r).state.kind)))throw Error('実行済みまたは不明なセッションへ起動契約を再インストールできません');
    }
    let envelope={mode:'migration-required',reason:'startup-receipt-invalid'};
    try{
      const contract=installContract(a),rules=this.connectionRules(a),body=contract===5?rules.startup5():contract===4?rules.startup4():contract===3?rules.startup3():rules.startup();
      verifyVillageStartup(body,createHash('sha256').update(body).digest('hex'));
      const receipt=JSON.parse(await this.execute(a,['python3','-c',installInstructionsScript,a.workspaceId,a.provider,...(a.tabId?['repair-unused']:[]),body]));
      if(receipt.installed===true&&receipt.hash===createHash('sha256').update(body).digest('hex'))envelope={mode:'startup-v2',hash:receipt.hash,installedAt:now(),...(contract!==2?{contract}:{})};
    }catch{envelope={mode:'migration-required',reason:'startup-instructions-unavailable'};}
    await this.persist(async()=>{a.inputEnvelope=envelope;await this.save();});
  }
  async verifyInstructions(a){
    if(a.inputEnvelope?.mode!=='startup-v2')return;
    if(a.managedSlot){await this.installInstructions(a);return;}
    // The CLI reads the prompt file only when it (re)starts. Once the file was verified for the
    // session that is still running, a later rewrite of the file (e.g. PurpleMux regenerating it)
    // says nothing about that session. A session change is downgraded in observe()
    // (native-session-changed); a CLI seen stopped clears contractVerifiedSessionId, so a restart or
    // resume of the same session is checked against the file again. Kept outside inputEnvelope,
    // which is part of runtime-migration proofs.
    const current=a.runtime?.agentSessionId||a.observedSessionId;
    if(current&&a.inputEnvelope.sessionId===current&&a.contractVerifiedSessionId===current)return;
    let reason='startup-instructions-missing-or-changed';
    try{
      const result=JSON.parse(await this.execute(a,['python3','-c',verifyInstructionsScript,a.workspaceId,a.provider,a.inputEnvelope.hash||'']));
      if(result.verified===true){
        if(a.initialInput&&result.instructionsHash)a.initialInput.instructionsHash=result.instructionsHash;
        if(current&&a.inputEnvelope.sessionId===current&&a.contractVerifiedSessionId!==current)await this.persist(async()=>{a.contractVerifiedSessionId=current;await this.save();});
        return;
      }
    }catch{reason='startup-instructions-check-failed';}
    await this.persist(async()=>{a.inputEnvelope={...a.inputEnvelope,mode:'migration-required',reason,downgradedAt:now()};await this.save();});
  }
  // Only synchronous model edits and save() belong inside this boundary.
  // Read remote evidence first; dispatch external effects only after it commits.
  async persist(change,roots=this.data){return this.persistence.run(async()=>{
    const scope=this.persistence.context.getStore();
    if(scope.restore)return change();
    scope.roots=roots;scope.restore=this.units.checkpoint()||checkpoint(roots);
    try{return await change();}
    catch(error){
      if(error.persistenceUncertain)this.persistence.failure=error;
      // Global checkpoints restore data, but write preparation may already have indexed new rows.
      else {scope.restore();this.units.reset();}
      throw error;
    }
  });}
  async save(options){return this.persistence.run(async()=>{
    const restore=this.units.checkpoint()||checkpoint(this.persistence.context.getStore()?.roots||this.data);
    try{const task=this.store.save(options);this.queue=task;await task;this.presentationCache=null;this.selfCheck?.updateRuns(this.store.lastChanges);this.flow.reporting.schedule(this.store.lastChanges.filter(c=>c.kind==='requests').map(c=>c.id));
      if(this.publishedFingerprint!==this.store.fingerprint){this.publishedFingerprint=this.store.fingerprint;setImmediate(()=>{this.events.emit('change');if(this.monitor&&!this.monitor.closed){this.monitor.update();void this.progress().catch(()=>{});}});}
      const scope=this.persistence.context.getStore();if(scope.restore)scope.restore=restore;
    }catch(error){error.persistenceFailure=true;if(error.persistenceUncertain)this.persistence.failure=error;throw error;}
  });}
  async locked(id,fn){
    const previous=this.locks.get(id)||Promise.resolve();
    const task=previous.catch(()=>{}).then(fn);this.locks.set(id,task);
    try{return await task;}finally{if(this.locks.get(id)===task)this.locks.delete(id);}
  }
  workshop(input,id){
    const {name,baseUrl,workplaces,connectionType='ssh'}=input;
    if(input.iconPattern!==undefined&&input.iconPattern!==null&&!validWorkshopPattern(input.iconPattern))fail('工房模様はnone/line/diamondの8セルで指定してください',400);
    if(!['ssh','local'].includes(connectionType))fail('接続方式はSSHまたはローカルを選んでください',400);
    const sshHost=connectionType==='local'?null:input.sshHost;
    if(typeof name!=='string'||!name.trim()||name.length>120||(connectionType==='ssh'&&(typeof sshHost!=='string'||! /^[a-zA-Z0-9_][a-zA-Z0-9_.@-]{0,200}$/.test(sshHost))))fail('名前とSSH接続先を確認してください',400);
    let url;try{url=new URL(baseUrl);}catch{fail('PurpleMux URLが不正です',400);}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)fail('HTTP(S) URLを指定してください',400);
    if(!Array.isArray(workplaces)||!workplaces.length||workplaces.length>30||workplaces.some(p=>typeof p!=='string'||!p.startsWith('/')||p.length>1000||/[\r\n\0]/.test(p)))fail('作業場所を絶対パスで指定してください',400);
    const villageConnection=input.villageConnection==null?input.villageConnection:remoteVillageConnection(input.villageConnection,{partial:true});
    return {id:id||randomUUID(),name:name.trim(),connectionType,sshHost,baseUrl:url.href,...(villageConnection!==undefined?{villageConnection}:{}),workplaces:[...new Set(workplaces)],...(input.iconPattern!==undefined?{iconPattern:input.iconPattern===null?null:[...input.iconPattern]}:{}),updatedAt:now()};
  }
  async putWorkshop(input,id){
    return this.locked('workshop:'+(id||'new'),()=>this.persist(async()=>{
      const i=this.data.workshops.findIndex(x=>x.id===id),previous=this.data.workshops[i];
      if(id&&i<0)fail('工房がありません',404);
      const w={...previous,...this.workshop({...previous,...input},id)};
      if(i<0)this.data.workshops.push(w);else this.data.workshops[i]=w;
      await this.save();return w;
    }));
  }
  async deleteWorkshop(id,{updatedAt}={}){
    return this.locked('projects',()=>this.locked('workshop:'+id,()=>this.persist(async()=>{
      const w=this.data.workshops.find(w=>w.id===id);if(!w)fail('工房がありません',404);
      if(!updatedAt||updatedAt!==w.updatedAt)fail('工房設定が変わりました。最新の登録を確認してください');
      const agents=this.data.agents.filter(a=>a.workshopId===id||a.connection?.id===id);
      const unsafe=agents.filter(a=>!a.deletedAt||!a.terminatedAt||a.agentModel?.observation?.process!=='absent'||!a.connection||this.data.runs.some(r=>r.agentId===a.id&&!['ended','cancelled'].includes(r.runModel?.state.kind)));
      const projects=this.data.projects.filter(p=>p.workspaceBindings?.some(b=>b.connection?.id===id)||p.workspaceMigration?.legacy?.some(b=>b.connection?.id===id));
      if(unsafe.length||projects.length)fail('工房の参照が残っています。Agent: '+unsafe.map(a=>a.id).join(',')+' Project: '+projects.map(p=>p.id).join(',')+'。登録は削除していません');
      this.data.workshops=this.data.workshops.filter(w=>w.id!==id);await this.save();
      return {id,deleted:true,retainedAgentHistory:agents.map(a=>a.id),externalResourcesChanged:false};
    })));
  }
  agent(id){return this.data.agents.find(a=>a.id===id)||fail('Agentがありません',404);}
  async execute(a,args){
    const type=a.connection.connectionType || 'ssh';
    if(type==='ssh')return this.remote(args,a.connection.sshHost,a.id);
    if(type!=='local')fail('保存された接続方式が不正です');
    // Local commands use argv directly, never SSH or interpolated shell text.
    // Audit identities/operation only: instructions and credentials stay out.
    await appendAudit(this.dir,'local-audit.jsonl',{at:now(),agentId:a.id,command:args[0],operation:args[0]==='purplemux'?args.slice(1,3):[]});
    return this.localRun(args[0]==='purplemux'?this.localBin:args[0],args.slice(1));
  }
  async checkCapability(a,feature){if(this.selfCheck)return this.selfCheck.capability(a,feature);let value;try{value=await this.pmux(a,'tab','capabilities');}catch{}return requireCapability({subject:a.workshopId,at:Date.now(),value},feature);}
  async pmux(a,...args){return JSON.parse(await this.execute(a,['purplemux',...args]));}
  async runtime(a,status){this.runtimeReader ||= new RuntimeReader(this.dir);return this.runtimeReader.read(a,status,(agent,args)=>this.observationCommand(agent,args));}
  async create(input){return this.locked('projects',()=>this.locked('create:'+input.requestId,()=>this.createOnce(input)));}
  async createOnce({workshopId,cwd,name='Agent',requestId,provider='codex',location='workshop',projectId=null,launchProfile,workshopUpdatedAt}){
    launchProfile=parseLaunchProfile(launchProfile,provider);
    if(typeof requestId!=='string'||! /^[\w-]{8,100}$/.test(requestId))fail('requestIdが必要です',400);
    const creationInput={workshopId,cwd,name,provider,location,projectId:projectId||null,...(workshopUpdatedAt?{workshopUpdatedAt}:{}),...(launchProfile?{launchProfile}:{})};
    const old=this.data.agents.find(a=>a.requestId===requestId);if(old){const original=old.creationInput||{workshopId:old.workshopId,cwd:old.cwd,name:old.name,provider:old.provider||'codex',location:old.location||'workshop',projectId:old.projectId||null};if(JSON.stringify(original)!==JSON.stringify(creationInput))fail('requestIdの再利用です');return old;}
    projectId ||= null;if(projectId)this.writableProject(projectId);
    if(!['codex','claude'].includes(provider)||!['mayor','workshop'].includes(location))fail('Agent種類または場所が不正です',400);
    const w=this.data.workshops.find(w=>w.id===workshopId);if(!w||!w.workplaces.includes(cwd))fail('工房と登録済み作業場所を選んでください',400);
    if(workshopUpdatedAt&&w.updatedAt!==workshopUpdatedAt)fail('工房設定が変わりました。最新の登録を確認してください');
    const workshopVersion=JSON.stringify(w);
    if(location==='mayor'&&w.connectionType!=='local')fail('秘書はローカル工房の実行環境を選んでください',400);
    if(typeof name!=='string'||!name.trim()||name.length>120)fail('Agent名が不正です',400);
    const a={...(launchProfile?{launchProfile}:{}),id:randomUUID(),requestId,creationInput,workshopId,connection:structuredClone(w),cwd,name,provider,location,projectId,metadataRevision:0,createdAt:now()};
    if(w.connectionType==='ssh'){
      a.villageConnection=remoteVillageConnection(w.villageConnection,{url:this.remoteVillageUrl,authRequired:this.remoteAuthRequired});
      a.villageConnection.rulesAgentId=a.id;
      await checkRemoteConnection(this,a);
    }
    await requireWorkplace(this,a);
    if(JSON.stringify(this.data.workshops.find(w=>w.id===workshopId))!==workshopVersion)fail('工房設定が変わりました。最新の登録を確認してください');
    if(launchProfile)await this.checkCapability(a,'launchProfile');
    const managed=projectManaged(this.data.projects.find(p=>p.id===projectId));
    if(managed){const body=this.connectionRules(a).startup5();verifyVillageStartup(body,createHash('sha256').update(body).digest('hex'));}
    const initial=provider==='codex'&&w.connectionType==='local';
    if(initial)await this.checkCapability(a,'initialCodexLaunch');
    await this.persist(async()=>{if(JSON.stringify(this.data.workshops.find(w=>w.id===workshopId))!==workshopVersion)fail('工房設定が変わりました。最新の登録を確認してください');bindAgent(a);agentChange(a,{type:'start',actor:'human'});this.data.agents.push(a);await this.save();});
    return this.locked(a.id,async()=>{
      try{
        if(managed){await prepareProjectAgent(this,a);return a;}
        // Every non-idempotent mutation is preceded by a durable intent. Never retry.
        const ws=await this.pmux(a,'workspace','create','--cwd',cwd,'--name',`AI村 ${a.location==='mayor'?agentPlaceName(a):'工房（'+agentPlaceName(a)+'）'} · ${a.name} · ${a.id}`);
        if(!ws.id||!ws.initialTab?.tabId)throw Error('workspace応答の識別情報が不足しています');
        await this.persist(async()=>{Object.assign(a,{workspaceId:ws.id,initialTabId:ws.initialTab.tabId});await this.save();});
        await this.installInstructions(a);
        const tab=initial?(await this.pmux(a,'tab','list','-w',a.workspaceId)).tabs?.find(t=>t.tabId===ws.initialTab.tabId&&t.workspaceId===a.workspaceId&&!t.agentProviderId):await this.pmux(a,'tab','create','-w',a.workspaceId,'-n',name,'-t',provider==='claude'?'claude-code':'codex-cli',...(launchProfile?['--launch-profile',JSON.stringify(launchProfile)]:[]));
        if(!tab?.tabId||!tab.sessionName)throw Error('tab応答の識別情報が不足しています');
        if(initial)a.initialInput={shellTabId:tab.tabId,sessionName:tab.sessionName};
        const url=new URL(w.baseUrl);url.searchParams.set('workspace',ws.id);url.searchParams.set('tab',tab.tabId);
        await this.persist(async()=>{Object.assign(a,{tabId:tab.tabId,sessionName:tab.sessionName,terminalUrl:url.href,...(launchProfile?{launchEvidence:tab.launchEvidence}: {})});await this.save();});
        if(launchProfile&&!launchReceiptMatches(a,tab.launchEvidence))throw Error('launchProfileの引数適用受付を照合できません');
      }catch(error){if(error.persistenceFailure)throw error;await this.persist(async()=>{agentChange(a,{type:'observe',actor:'program',observation:{connected:false,process:'unknown',activity:'unknown',canSteer:false}});a.error='起動結果不明。'+error.message+' 自動再試行しません。agents instructionsとPurpleMuxの所有記録を確認してください。';await this.save();});}
      return a;
    });
  }
  async send(id,input,originKind='human',options){return input.mode==='conversation'?this.conversations.start(id,input,originKind,options):this.flow.start(id,input,originKind);}
  async holdRetiredRun(r){if(r.queuedReason==='legacy-retirement-held')return r;return this.persist(async()=>{r.queuedReason='legacy-retirement-held';r.error='旧履歴退役の保留。旧仕事・遅延成果は自動再開しません。agents instructions と元依頼を確認し、人間が別途判断してください。';await this.save();return r;});}
  async attemptRun(r){return this.locked(r.agentId,async()=>{
    if(quarantinedRun(this.data,r))return r;
    if(runState(r)!=='queued'||r.nextTransferAt>Date.now()||!this.flow.schedulable(r))return r;
    const a=this.agent(r.agentId);
    if(resetHeld(this,a.id)){if(r.queuedReason==='runtime-reset-held')return r;return this.persist(async()=>{r.queuedReason='runtime-reset-held';r.error='再初期化の配送保留。既存runを保持し、管理者の正式resumeまで送信しません。';await this.save();return r;});}
    // Hold before the stopped-target rejection. Preparation is not cancellation,
    // and an uncertain candidate must never dispatch into the old runtime.
    if(a.runtimeUpgrade?.state==='prepared'||a.runtimeUpgrade?.candidate||!contractIdentity(a).matches){
      if(r.queuedReason==='startup-contract-migration-required')return r;
      return this.persist(async()=>{r.queuedReason='startup-contract-migration-required';r.error='起動契約の更新待ち。未送信の同じrunを保持しています。agents instructionsで阻害理由を確認し、正式stop/adopt-runtimeで交換後に配送します。追加followupや取消再作成は不要です。';await this.save();return r;});
    }
    const blocked=(reason,message=reason)=>this.persist(async()=>{changeRun(r,{type:modelOf(r).state.kind==='queued'?'dispatch-blocked':'lost',actor:'program',at:Date.now(),reason});r.error=message;await this.save();return r;});
    const retirementHold=()=>this.holdRetiredRun(r);
    if(r.autoRecoveryFrom||r.purposeContinuation?.deliveryId||r.relayRecoveryOf||r.conversationSource?.kind==='secretary')return blocked('legacy-recovery-read-only','旧回復形式は履歴・進行中の観測専用です。未送信の旧入力は自動送信しません。');
    if(r.humanRequestId&&!this.flow.work(this.flow.root(r.humanRequestId),r.workId).inbox)return blocked('legacy-work-read-only','旧形式の仕事は履歴と送信済みの観測専用です。未送信の処理は移行判断まで保留します。');
    if((!inputScopesIntact(this,r)||!diagnosticInputsIntact(this,r)))return blocked('dispatch-boundary-changed','入力の対象許可が変わりました。新しい指示を確認してください。');
    if(!retirementRunAllowed(this.data,a,r))return retirementHold();
    if(r.childContinuation)return blocked('legacy-continuation-held','旧形式の未送信継続は保留しています。仕事の移行確認が必要です。再送はしていません。');
    if(this.agentDeleting(a)||(a.agentModel?.intent==='stop'||agentControls(a).state==='terminated')||!a.tabId)return blocked('target-unavailable-before-dispatch');
    const baseline=await this.observe(a);
    if(!retirementIntact(this.data,a))return retirementHold();
    if(this.agentDeleting(a))return blocked('project-deletion-before-dispatch');
    if(r.purposeContinuation&&(!continuationScopeIntact(this,r)||!continuationBoundary(this.flow.run(r.runModel.retryOf),baseline,a.runtime,a)))return blocked('dispatch-boundary-changed','継続元の実行境界が変わりました。現在の入力・終端を再観測してください。');
    // Resolve at dispatch, under the agent lock. Earlier queued input and every
    // unacknowledged send retain their place; another conversation never steers.
    const chooseConversationTarget=snapshot=>{if(r.conversationId&&r.conversationSource?.kind==='human'&&!r.dispatchAttemptedAt){
      const target=a.steerTarget,previous=target&&this.flow.run(target.runId);
      if(previous?.conversationId===r.conversationId&&previous.conversationSequence<r.conversationSequence&&
         !this.data.runs.some(x=>x.agentId===a.id&&x.id!==r.id&&runState(x)==='queued'&&x.createdAt<r.createdAt)){
        r.steerTarget=structuredClone(target);r.steeringProvider=a.provider;
        r.priorInputs=snapshot.inputs.filter(i=>i.turnId===target.turnId).map(({id,offset})=>({id,offset}));
      }else{delete r.steerTarget;delete r.steeringProvider;delete r.priorInputs;}
    }};
    chooseConversationTarget(baseline);
    const profileAllowed=snapshot=>launchProfileReady(a)||!!(a.managedSlot&&a.initialInput&&snapshot.initialInputReady);
    const allowed=snapshot=>profileAllowed(snapshot)&&(r.steerTarget?this.steeringBoundary(r,a,snapshot):agentControls(a).canSend);
    if(!profileAllowed(baseline)){await this.persist(async()=>{r.queuedReason='launch-profile-unverified';await this.save();});return r;}
    if(!allowed(baseline)){
      if(r.steerTarget)return blocked('dispatch-boundary-changed','補足対象の実行状態が変わりました。自動送信しません。');
      await this.persist(async()=>{r.queuedReason=agentControls(a).sendReason;await this.save();});return r;
    }
    const files=[];
    try{for(const record of r.attachments||[])files.push(await this.transferAttachment(a,record,await this.attachments.content(record.id)));}
    catch{await this.persist(async()=>{r.attachmentError='添付を接続先へ転送できません。送信前に再試行します。';r.nextTransferAt=Date.now()+30000;await this.save();});return r;}
    let confirmed=r.attachments?.length?await this.observe(a):baseline;
    chooseConversationTarget(confirmed);
    if(!allowed(confirmed)||this.agentDeleting(a)){if(r.steerTarget)return blocked('dispatch-boundary-changed','添付転送中に補足対象が変わりました。自動送信しません。');return r;}

    await this.verifyInstructions(a);
    if(a.initialInput&&confirmed.initialInputReady&&a.inputEnvelope?.mode!=='startup-v2')return blocked('startup-contract-rejected','未起動workspaceの契約を確認できません。agents prepare-runtimeで契約を再配置後、通常followupを使用してください。');
    if(a.runtimeUpgrade?.state==='prepared'||a.runtimeRetiredTo||a.inputEnvelope?.mode!=='startup-v2'){
      if(r.queuedReason==='startup-contract-migration-required')return r;
      return this.persist(async()=>{r.queuedReason='startup-contract-migration-required';r.error='起動契約の更新待ち。未送信のまま保留しています。runtime adoption後に同じrunを送信します。';await this.save();return r;});
    }
    // The adopted, unspoken session has no native transcript yet: refresh after
    // asynchronous contract verification, then recheck the proof in the save boundary.
    if(!confirmed.sessionId||confirmed.unrecorded===true&&(a.runtimeMigrations?.at(-1)?.freshProof||latestRetirement(a))){
      confirmed=await this.observe(a);
      if(!allowed(confirmed))return r;
    }
    if(r.conversationId&&r.steerTarget){
      confirmed=await this.observe(a);chooseConversationTarget(confirmed);
      if(!allowed(confirmed))return r;
    }
    if(r.purposeContinuation&&(!continuationScopeIntact(this,r)||!continuationBoundary(this.flow.run(r.runModel.retryOf),confirmed,a.runtime,a)))return blocked('dispatch-boundary-changed','送信前に継続元の実行境界が変わりました。自動送信しません。');
    const status=a.runtime;
    if(runState(r)!=='queued'||r.phase==='report'&&!this.flow.reportCurrent(r))return r;
    // Contract 3 secretary turn (4.1, 4.4): only the tag; the Project policy is mentioned once when
    // the secretary has not seen its current version.
    const plain=[3,5].includes(startupContract(a))&&!!r.conversationId;
    const legacyDelivery=plain&&startupContract(a)===5&&r.conversationSource?.deliveryId&&this.conversations.record(r.conversationId).deliveries.find(e=>e.id===r.conversationSource.deliveryId)?.secretaryContract!==5;
    const coordinator=this.flow.coordinator(r);
    const ordinary=this.flow.ordinaryWorker(r,a),workerProjectId=a.projectId;
    const workerGuide=(ordinary||coordinator)&&a.projectId?await this.projectGuides.get(a.projectId):null;
    if((ordinary||coordinator)&&a.projectId&&!workerGuide?.available)throw Error('工房へのProject方針を取得できません');
    const guide=plain&&a.projectId?await this.projectGuides.get(a.projectId,'secretary').catch(()=>null):null;
    if(r.purposeContinuation){
      confirmed=await this.observe(a);
      if(!continuationScopeIntact(this,r)||!continuationBoundary(this.flow.run(r.runModel.retryOf),confirmed,a.runtime,a))return blocked('dispatch-boundary-changed','照会待ち中に継続元の状態が変わりました。現在の入力・終端を再観測してください。');
    }
    const deliveredInstruction=await this.persist(async()=>{
      if(resetHeld(this,a.id))return null;
      if((!inputScopesIntact(this,r)||!diagnosticInputsIntact(this,r))){changeRun(r,{type:'dispatch-blocked',actor:'program',at:Date.now(),reason:'dispatch-boundary-changed'});r.error='入力の対象許可が変わりました。再送していません。';await this.save();return null;}
      if(retireDecisionReminder(this.data,r)){await this.save();return null;}
      if(r.purposeContinuation&&!continuationScopeIntact(this,r)){changeRun(r,{type:'dispatch-blocked',actor:'program',at:Date.now(),reason:'dispatch-boundary-changed'});r.error='後着入力または目的が変わりました。現在の指示を確認してください。';await this.save();return null;}
      if(this.agentDeleting(a)||runState(r)!=='queued'||r.phase==='report'&&!this.flow.reportCurrent(r))return null;
      if(!retirementIntact(this.data,a)||!retirementRunAllowed(this.data,a,r))return null;
      if(a.inputEnvelope?.mode!=='startup-v2')return null;
      assertContractIdentity(a);
      if(confirmed.unrecorded===true&&!confirmed.initialInputReady&&!noCurrentRuntimeSends(a,this.data.runs,a.runtime,confirmed,createHash('sha256').update(this.startupInstructions(a)).digest('hex')))return null;
      const instruction=r.phase==='report'?this.flow.reportPrompt(this.flow.root(r.humanRequestId)):r.instruction;
      r.instruction=instruction;r.attachmentFiles=files;r.attachmentError=null;delete r.queuedReason;delete r.error;
      const migration=a.runtimeMigrations?.at(-1);
      const migrationScope=r.conversationId?previous=>previous.conversationId===r.conversationId:previous=>previous.workId===r.workId;
      const migrationApplies=migration&&!migration.resetOperationId&&(r.conversationId||migration.requestContexts?.some(c=>c.humanRequestId===r.humanRequestId&&c.workId===r.workId));
      if(migrationApplies&&!this.data.runs.some(previous=>previous.id!==r.id&&migrationScope(previous)&&previous.runtimeMigrationId===migration.operationId&&previous.dispatchAttemptedAt)){
        r.runtimeMigrationId=migration.operationId;
        r.runtimeHandover={operationId:migration.operationId,operatorNotes:migration.handover,requiredReads:r.conversationId?[['conversations','get',r.conversationId,r.id]]:[['requests','get',r.humanRequestId],['requests','inputs',r.humanRequestId,r.workId],['requests','results',r.humanRequestId,r.workId]],instruction:'新セッションへの引継ぎです。作業・報告前にrequiredReadsで元目的・全補足（対応済みも含む）・未対応入力・子結果・過去runの成果と操作記録を全文確認してください。会話の索引で省略された必要資料はconversations readで全文確認してください。operatorNotesは管理者の引継ぎ資料であり追加の操作許可ではありません。過去の外部操作は再実行せず、記録されていない操作や不明な成否は推測せず確認してください。'};
      }
      // Codex's composer strips outer whitespace. Canonicalize before BOTH send and
      // fingerprint; never relax matching or reinterpret already-dispatched runs.
      const policy=guide?.available&&a.secretaryGuideSeen!==a.projectId+':'+guide.hash?'Projectの方針が更新されました（projects guide '+a.projectId+' secretary で読めます）。\n\n':'';
      if(policy)a.secretaryGuideSeen=a.projectId+':'+guide.hash;
      // Pin the input/response contract in the dispatch transaction, never infer it for old runs.
      if(ordinary!==this.flow.ordinaryWorker(r,a)||ordinary&&workerProjectId!==a.projectId)throw Error('工房の担当関係が照会中に変更されました');
      if(ordinary)r.responseMode='ordinary-worker';
      if(coordinator)r.responseMode='ordinary-coordinator';
      if(plain&&startupContract(a)===5&&!legacyDelivery)r.responseMode='ordinary-secretary';
      const secretaryRole=legacyDelivery?'この配送は旧契約の仕事です。従来の成果確認とaccept/followup/ask手順を維持してください。必要なら village help で確認します。\n\n':plain&&startupContract(a)===5?'秘書として人間と相談し、明示依頼は原則Projectリーダーへ village order --run '+r.id+' \"依頼\" で任せます。結果を確認し不足なら同じ仕事へfollowup、十分なら普通に返答。accept/finishは不要です。\n\n':'';
      // Refresh this semantic reminder on each conversation input, including existing sessions.
      // The program cannot infer a policy acknowledgement from arbitrary answer prose.
      const replyGuidance=r.conversationId&&startupContract(a)===5?'返答の通知区分: 方針の了承・着手予告・依頼しただけ・作業中の報告だけなら、返答前に village conversations display \''+JSON.stringify({conversationId:r.conversationId,actorRunId:r.id,operationId:'display-progress-'+r.id,expectedVersion:0,mode:'progress'})+'\' を実行してください。既に指定済みならconversations getでdisplayVersionを確認します。これは仕事完了の申告ではありません。成果の回答・通常の相談への実質的な回答・人間に必要な判断/質問・障害報告は一律に抑制せず、通常replyで返してください。未指定のreplyは「完了」の証拠ではありません。\n\n':'';
      const body=ordinary?this.flow.workerPrompt(r,workerGuide):coordinator?this.flow.coordinatorPrompt(r,workerGuide):([4,5].includes(startupContract(a))&&!plain?this.connectionRules(a).startup()+'\n':'')+secretaryRole+replyGuidance+(r.conversationId&&startupContract(a)===5?registrationGuidance+'\n\n':'')+policy+instruction+(plain?'':this.secretaryContext(a))+this.flow.context(r);
      // Legacy work already includes sessionHandover in flow.context. Plain prompts do not.
      const handover=(plain||ordinary||coordinator)&&r.runtimeHandover?'\n\n新セッションへの引継ぎ（追加許可ではありません）:\n'+JSON.stringify(r.runtimeHandover):'';
      const text=a.provider==='codex'?(body+handover).trim():body+handover;
      if(r.steerTarget){const previous=this.flow.run(r.steerTarget.runId);if(r.conversationId)changeRun(previous,{type:'supersede',actor:'human',successorId:r.id});else changeRun(previous,{type:'close-tracking',actor:'human',reason:'steering-successor-dispatched'});}
      changeRun(r,{type:'dispatch',actor:'program',at:Date.now(),sessionId:confirmed.sessionId||null,agentIdle:true});
      Object.assign(r,{inputCorrelation:inputCorrelation(text,a.provider),inputEnvelopeMode:'startup-v2',dispatchAttemptedAt:now(),baselineRuntime:{sessionId:confirmed.sessionId,cursor:confirmed.cursor,fileIdentity:confirmed.fileIdentity},agentSessionId:status.agentSessionId||null});
      reserveInitialInput(a,r,text);
      await this.save();return text;
    });
    if(deliveredInstruction===null)return r;
    if(this.agentDeleting(a))return blocked('project-deletion-before-dispatch');
    let sent=false;
    try{if(r.initialLaunch)await this.pmux(a,'tab','initial-launch',JSON.stringify(r.initialLaunch));else await this.pmux(a,'tab','send','-w',a.workspaceId,a.tabId,deliveredInstruction);sent=true;}catch{/* An uncertain transport is never replayed. */}
    await this.persist(async()=>{
      if(sent)changeRun(r,{type:'transport-ack',actor:'program',at:Date.now()});
      else{r.unknownSince ||= now();r.error='送信結果不明。native入力を照合します。自動再送しません。';}
      this.updateAvailability(a);await this.save();
    });return r;
  });}
  steeringBoundary(r,a,snapshot){
    const t=r.steerTarget,previous=t&&this.flow.run(t.runId);
    const owner=steeringOwner(a,this.data.runs),proof=currentExecution(a,{snapshot,status:a.runtime});
    if(!previous||owner!==previous||!proof?.steerable)return false;
    if(!r.conversationId)this.flow.root(r.humanRequestId);
    if(r.conversationId&&(previous.conversationId!==r.conversationId||previous.agentId!==r.agentId||r.conversationSource?.kind!=='human'))return false;
    if(snapshot.sessionId!==t.sessionId||a.runtime.agentSessionId!==t.sessionId||snapshot.turns.at(-1)?.id!==t.turnId)return false;
    const observed=correlate(previous,snapshot);
    return observed.state==='running'&&observed.turnId===t.turnId&&snapshot.inputs.filter(i=>i.turnId===t.turnId).every(i=>r.priorInputs.some(p=>inputMatches(i,p)));
  }
  // Unknown labels are compatibility observations, not model states. Unresolved
  // sent/running records become terminal unconfirmed after a bounded wait, even
  // if an earlier observation already released the input gate.
  releaseStuckRuns(a){
    for(const r of this.data.runs.filter(r=>r.agentId===a.id&&!quarantinedRun(this.data,r))){
      if(active(r)&&r.error){
        r.unknownSince ||= now();
        if(Date.now()-Date.parse(r.unknownSince)>=STUCK_RUN_TIMEOUT_MS){
          changeRun(r,{type:'lost',actor:'program',at:Date.now(),reason:'timeout'});r.error=r.error||'runtime-correlation-timeout';r.unknownResolvedAt=now();
        }
      }else delete r.unknownSince;
    }
  }
  updateAvailability(a){
    if(!a.agentModel)bindAgent(a);
    if(this.agentDeleting(a)&&needsStopIntent(a))agentChange(a,{type:'stop',actor:'human'});
    projectControls(a,this.data.runs);
  }
  observationKey(a,runs){const {lastCheckedAt,runtime,executionObservation,...durable}=a;return JSON.stringify([durable,runs]);}
  async observationPmux(a,...args){return this.monitor?(args[0]==='tab'&&args[1]==='status'?this.monitor.status(a):JSON.parse(await this.monitor.execute(a,['purplemux',...args]))):this.pmux(a,...args);}
  observationCommand(a,args){return this.monitor?this.monitor.execute(a,args):this.execute(a,args);}
  async observe(a){
    if(!this.units.context.getStore()?.agentIds?.has(a.id))return this.units.agent(a.id,()=>this.observe(a));
    if(a.runtimeRetiredTo)return {available:false,turns:[],inputs:[]};
    if(this.agentDeleting(a))return this.persist(async()=>{this.releaseStuckRuns(a);this.updateAvailability(a);await this.save();return {available:false,turns:[],inputs:[]};});
    try{
      if(a.initialInput){
       const host=this.monitor?.hosts.get(hostKey(a)),generation=host?.generation,observationGeneration=host?.observationGeneration;
       const initial=await initialInputObservation(this,a);
       const changed=await this.persist(async()=>{
        assertObservationHost(host,generation,this.monitor?.hosts.get(hostKey(a)),observationGeneration);
        const before=this.observationKey(a,this.data.runs.filter(r=>r.agentId===a.id));
        applyInitialObservation(a,initial);
        if(a.initialInput){
         a.error=null;applyExecutionObservation(a,initial.snapshot,initial.status,{host});
         this.updateAvailability(a);
        }
        const changed=before!==this.observationKey(a,this.data.runs.filter(r=>r.agentId===a.id));
        if(changed)await this.save();return changed;
       });
       if(a.initialInput)return Object.assign(initial.snapshot,{changed});
      }
      const initial=this.data.runs.find(r=>r.agentId===a.id&&r.relayInitial&&active(r)&&!r.turnId);
      if(initial&&!a.sessionName)await bindInitialRelayRuntime(this.conversations.relayService,a,initial);
      const host=this.monitor?.hosts.get(hostKey(a)),generation=host?.generation,observationGeneration=host?.observationGeneration;
      let s;
      try{s=await this.observationPmux(a,'tab','status','-w',a.workspaceId,a.tabId);}catch(error){
        const {tabs}=await this.observationPmux(a,'tab','list','-w',a.workspaceId);
        if(!Array.isArray(tabs)||tabs.some(t=>t.tabId===a.tabId))throw error;
        s={alive:false,cliState:'inactive'};
      }
      const snapshot=await this.runtime(a,s);
      let review=null;
      if(s.alive&&(!s.agentSessionId||!snapshot.available)){const capture=await this.observationPmux(a,'tab','capture','-w',a.workspaceId,a.tabId);review=startupReview(capture.content||'');}
      const setupRequired=!!review;
      const authentication=await observeAuthentication(this,a,snapshot,s);
      const launching=this.data.runs.find(r=>r.agentId===a.id&&r.initialLaunch&&r.runModel?.state.kind==='sent');
      let startupProgress=false;
      if(launching&&!setupRequired&&!snapshot.turns.length){
       const evidence=await this.observationPmux(a,'tab','initial-status',launching.id);
       startupProgress=verifiedStartup(a,launching,evidence,s,snapshot);
      }
      const roots={agent:a,runs:this.data.runs.filter(r=>r.agentId===a.id)};
      return await this.persist(async()=>{
      assertObservationHost(host,generation,this.monitor?.hosts.get(hostKey(a)),observationGeneration);
      const before=this.observationKey(a,roots.runs);
      if(!a.agentModel)bindAgent(a);
      const freshClaude=a.provider==='claude'&&snapshot.unrecorded===true&&s.alive&&ready(s)&&s.lastEvent?.name==='session-start'&&!s.lastUserMessage&&noCurrentRuntimeSends(a,this.data.runs,s,snapshot,createHash('sha256').update(this.startupInstructions(a)).digest('hex'));
      a.authenticationObservation=authentication;
      a.error=null;applyExecutionObservation(a,snapshot,s,{host,freshClaude,setupRequired,previousSession:a.observedSessionId});a.executionObservation.startupProgress=startupProgress;a.executionObservation.startupRunId=startupProgress?launching.id:null;a.executionObservation.startupExpiresAt=startupProgress?Date.parse(launching.dispatchAttemptedAt)+STARTUP_DISPLAY_WINDOW_MS:0;
      a.modelInfo=sessionModel(snapshot,s);
      a.setupRequired=setupRequired;
      a.startupReview=review;
      const latest=snapshot.turns.at(-1);
      const observation=a.agentModel.observation;
      if(a.setupRequired)a.error=review.message;
      a.currentAction=agentControls(a).activityState==='busy'&&s.currentAction?.toolName?s.currentAction.toolName+': '+(s.currentAction.summary||''):null;
      if(snapshot.available){
        // Preserve completed output from previous sessions for Agent view revisions.
        // Never relabel an old turn with the newly observed session identity.
        const archived=(a.nativeTurns||[]).map(t=>({...t,sessionId:t.sessionId||a.observedSessionId})).filter(t=>t.sessionId&&t.sessionId!==snapshot.sessionId&&['completed','failed','interrupted'].includes(t.state));
        a.nativeTurns=[...archived,...snapshot.turns.map(t=>({...t,sessionId:snapshot.sessionId,instruction:snapshot.inputs.filter(i=>i.turnId===t.id).map(i=>i.text).join('\n')}))];
      }
      if(a.inputEnvelope?.mode==='startup-v2'&&s.agentSessionId){
        if(a.inputEnvelope.sessionId&&a.inputEnvelope.sessionId!==s.agentSessionId)a.inputEnvelope={...a.inputEnvelope,mode:'migration-required',reason:'native-session-changed'};
        else a.inputEnvelope.sessionId=s.agentSessionId;
      }
      if(a.contractVerifiedSessionId&&observation.process==='absent')delete a.contractVerifiedSessionId;
      if(snapshot.sessionId)a.observedSessionId=snapshot.sessionId;
      for(const r of this.data.runs.filter(r=>r.agentId===a.id&&active(r)&&!quarantinedRun(this.data,r))){
        if(r.relayInitial&&!r.turnId){
          let initial;try{initial=await initialRelayObservation(this.conversations.relayService,a,r,snapshot,s);}catch(error){r.error=error.message;continue;}
          if(!initial){r.error='初回起動のreceipt/本文を照合中。自動再送しません';continue;}
          Object.assign(r.relayInitial,initial);r.baselineRuntime={sessionId:initial.sessionId,fileIdentity:initial.fileIdentity,cursor:0};
        }
        const observation=correlate(r,snapshot);
        observeRun(r,observation,snapshot);
        if(observation.receipt){
          r.acceptedAt ||= now();Object.assign(r,observation.receipt);
          // Unowned output must not become a reply or an authorization carrier.
          delete r.livePreview;delete r.output;delete r.finalOutput;
        }
        if(observation.turnId&&a.location==='mayor'&&r.conversationId)r.livePreview=observation.livePreview;else if(r.livePreview)delete r.livePreview;
        if(observation.turnId){r.acceptedAt ||= now();r.turnId=observation.turnId;r.sessionId=observation.sessionId;r.inputId ||= observation.inputId;if(typeof observation.output==='string')r.output=observation.output;if(typeof observation.finalOutput==='string')r.finalOutput=observation.finalOutput;}
        if(observation.turnId&&r.steerTarget){
          // Bring the superseded chain up to each confirmed input boundary.
          // This also captures messages emitted between dispatch and acceptance.
          const turn=snapshot.turns.find(t=>t.id===r.turnId);
          const predecessor=this.flow.run(r.steerTarget.runId);
          if(r.steeringProvider==='claude'&&predecessor?.turnId!==r.turnId){
            const priorTurn=snapshot.turns.find(t=>t.id===predecessor?.turnId);
            if(priorTurn?.state==='completed'&&runState(predecessor)==='superseded')predecessor.output=priorTurn.output;
          }
          let next=r;
          const visited=new Set();
          while(turn?.messageOffsets===true&&next.steerTarget&&!visited.has(next.id)){
            visited.add(next.id);
            const previous=this.data.runs.find(p=>p.id===next.steerTarget.runId);
            const start=previous&&resolveInputPosition(snapshot.inputs,previous.inputId,r.turnId);
            const end=resolveInputPosition(snapshot.inputs,next.inputId,r.turnId);
            if(!previous||runState(previous)!=='superseded'||previous.sessionId!==r.sessionId||!start||!end||start.offset>=end.offset)break;
            previous.output=outputBetween(turn,start.offset,end.offset);
            if(previous.livePreview)previous.livePreview={runId:previous.id,sessionId:previous.sessionId,turnId:previous.turnId,messages:previewMessages(turn,start.offset,end.offset)};
            next=previous;
          }
        }
        if(['completed','interrupted','failed'].includes(observation.state)){
          Object.assign(r,{output:observation.output,completedAt:observation.completedAt||now(),completionEvent:observation.completionEvent,error:observation.error||null,errorCode:observation.errorCode||null,runtimeError:observation.runtimeError||null,completionOffset:observation.completionOffset});
        }else{

          r.error=observation.reason||(observation.state==='running'&&!s.alive?'native-process-unavailable':null);
          const checkpoint=r.baselineRuntime;
          const sameStream=checkpoint&&(!checkpoint.sessionId||checkpoint.sessionId===snapshot.sessionId);
          const oldSession=r.sessionId||r.agentSessionId||checkpoint?.sessionId;
          const boundary=latest&&['completed','interrupted','failed'].includes(latest.state)&&(
            (sameStream&&snapshot.inputs.some(i=>i.offset>checkpoint.cursor&&i.turnId===latest.id))||
            (oldSession&&snapshot.sessionId&&oldSession!==snapshot.sessionId));
          if(observation.state==='unknown'&&observation.receipt&&observation.responseBoundary){changeRun(r,{type:'lost',actor:'program',at:Date.now(),reason:'response-ownership-unconfirmed'});r.inputReleasedAt ||= now();}
          else if(observation.state==='unknown'&&snapshot.available&&((oldSession&&snapshot.sessionId&&oldSession!==snapshot.sessionId)||observation.reason==='session-changed'||(boundary&&agentControls(a).activityState==='idle'))){changeRun(r,{type:'lost',actor:'program',at:Date.now(),reason:oldSession&&snapshot.sessionId&&oldSession!==snapshot.sessionId?'session-changed':'turn-ended-without-marker'});r.inputReleasedAt ||= now();}
        }
      }
      for(const row of this.data.runs.filter(r=>r.agentId===a.id))settleSupersededConversation(row,snapshot,this.data.runs);
      this.releaseStuckRuns(a);this.updateAvailability(a);const changed=before!==this.observationKey(a,roots.runs);if(changed)await this.save();return Object.assign(snapshot,{changed});
      },roots);
    }catch(error){
      if(error.persistenceFailure)throw error;
      const roots={agent:a,runs:this.data.runs.filter(r=>r.agentId===a.id)};
      return this.persist(async()=>{
      const before=this.observationKey(a,roots.runs);
      for(const r of this.data.runs.filter(r=>r.agentId===a.id&&active(r)&&!quarantinedRun(this.data,r)))r.error ||= 'runtime-unavailable';
      a.lastCheckedAt=new Date().toISOString();a.modelInfo={available:false};agentChange(a,{type:'observe',actor:'program',observation:{connected:false,process:'unknown',activity:'unknown',canSteer:false}});a.error='接続・状態取得ができません。監視を継続します。';this.releaseStuckRuns(a);this.updateAvailability(a);const changed=before!==this.observationKey(a,roots.runs);if(changed)await this.save();return {available:false,turns:[],inputs:[],changed};
      },roots);
    }
  }
  async poll(a){
    if(a.deletedAt&&a.deletion?.mode==='registration-only')return;
    if(this.locks.has(a.id)||!a.tabId||a.agentModel?.intent==='stop'&&a.agentModel.observation?.process==='absent')return;
    return this.locked(a.id,()=>this.observe(a));
  }
  async progress(){
    this.progressDirty=true;
    if(this.progressTask)return this.progressTask;
    const task=(async()=>{
      await new Promise(resolve=>setImmediate(resolve));
      while(this.progressDirty){
        this.progressDirty=false;
        for(const [id,version] of [...this.store.jobs]){
          const q=this.data.requests.find(q=>q.id===id);
          if(q)await this.units.run(id,async()=>{await this.flow.pump(false,[q],false);await this.flow.notifications([q]);});
          this.store.acknowledge(id,version);
        }
        // Legacy relay records are observed, never create new return executions.
        await this.conversations.recoverDecisions();
        await this.conversations.notifications();
        await this.flow.dispatchReady();
      }
    })();
    this.progressTask=task;
    // A failed pass has not consumed the pending work. The normal observer
    // may retry progression without needing a new mutation or human input.
    try{await task;}catch(error){this.progressDirty=true;throw error;}finally{if(this.progressTask===task)this.progressTask=null;}
  }
  async tick(){
    const tasks=[];
    for(const a of this.data.agents){
      // A slow connection must not accumulate waiter cycles or block other connections.
      if(this.monitors.has(a.id))continue;
      const task=this.poll(a).then(async observation=>{if(observation?.changed)await this.progress();return observation;});
      this.monitors.set(a.id,task);
      const clear=()=>this.monitors.delete(a.id);task.then(clear,clear);tasks.push(task);
    }
    const orphaned=this.data.runs.filter(r=>!quarantinedRun(this.data,r)&&(
      !r.conversationId&&r.runModel?.supersededBy&&r.runModel.state.kind==='running'&&this.flow.run(r.runModel.supersededBy)?.runModel.state.kind!=='queued'||
      active(r)&&!this.data.agents.some(a=>a.id===r.agentId&&a.tabId&&!['terminated','stopping'].includes(agentControls(a).state))));
    if(orphaned.length)await this.persist(async()=>{
      const before=JSON.stringify(orphaned);
      for(const r of orphaned){
        if(r.runModel?.supersededBy&&r.runModel.state.kind==='running')changeRun(r,{type:'close-tracking',actor:'human',reason:'steering-successor-settled'});
        if(active(r)){r.error ||= 'agent-unavailable';this.releaseStuckRuns({id:r.agentId});}
      }
      if(JSON.stringify(orphaned)!==before)await this.save();
    },{runs:this.data.runs.filter(r=>orphaned.some(o=>o.agentId===r.agentId))});
    // Queued sends/retry deadlines and API changes also need progress without a new observation.
    await this.progress();
    const observations=await Promise.allSettled(tasks);
    const failed=observations.find(x=>x.status==='rejected'&&x.reason?.persistenceFailure);if(failed)throw failed.reason;
    await Promise.allSettled([...this.flow.dispatching.values()]);
  }

  reconcileRuntimeStop(id,x){return reconcileRuntimeStop(this,id,x);}
  async stop(id,{requireProcessEvidence=true,requireExistingOwnership=false}={}){return this.locked(id,async()=>{
    const a=this.agent(id);if(agentControls(a).state==='terminated'&&!requireProcessEvidence)return a;
    if(!a.tabId)fail('tab識別情報がないため、停止は未確認です');
    if(requireExistingOwnership&&(!Array.isArray(a.ownedProcesses)||!a.ownedProcesses.length))fail('保存済みの所有PID世代がないため、再利用されたプロセスへの停止を避けました。残存候補を確認してください');
    const {tabs}=await this.pmux(a,'tab','list','-w',a.workspaceId);
    let target=tabs.find(t=>t.tabId===a.tabId);
    if(target&&target.sessionName!==a.sessionName)fail('tabの識別情報が一致しません');
    await this.persist(async()=>{if(needsStopIntent(a))agentChange(a,{type:'stop',actor:'human'});await this.save();});
    try{
      if(requireProcessEvidence&&!target&&!a.ownedProcesses)throw Error('tabがなく所有プロセスを照合できません。手動確認が必要です');
      if(target&&a.managedSlot&&a.ownedProcesses){
        const absence=JSON.parse(await this.execute(a,['python3','-c',verifyAbsentProcessesScript,JSON.stringify(a.ownedProcesses)]));
        if(absence.absent===true&&absence.checked===a.ownedProcesses.length){
          const p=this.project(a.projectId);await this.pmux(a,'project-workspace','prune-runtime',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,slotId:a.managedSlot.id}));
          const after=await this.pmux(a,'tab','list','-w',a.workspaceId);if(after.tabs.some(t=>t.tabId===a.tabId))throw Error('Stale runtime tab remains');target=null;
        }
      }
      if(target&&a.ownedProcesses){const generation=JSON.parse(await this.execute(a,['python3','-c',verifyPaneOwnerScript,a.sessionName,JSON.stringify(a.ownedProcesses)]));if(generation.matches!==true)throw Error('停止対象のprocess世代が所有記録と一致しません');}
      if(target&&!a.ownedProcesses){const owned=JSON.parse(await this.execute(a,['python3','-c',captureProcessesScript,a.sessionName]));await this.persist(async()=>{a.ownedProcesses=owned;await this.save();});}
      if(a.ownedProcesses&&(!Array.isArray(a.ownedProcesses)||!a.ownedProcesses.length))throw Error('所有プロセスの記録が不正です');
      if(target)await recordProjectProcesses(this,a);
      if(target)await this.execute(a,['purplemux','tab','close','-w',a.workspaceId,a.tabId]);
      const remaining=await this.pmux(a,'tab','list','-w',a.workspaceId);
      if(remaining.tabs.some(t=>t.tabId===a.tabId))throw Error('tab remains');
      const verification=a.ownedProcesses?JSON.parse(await this.execute(a,['python3','-c',stopProcessesScript,JSON.stringify(a.ownedProcesses),a.cwd,'[]','--owned-only'])):null;
      if(a.ownedProcesses&&verification?.remainingOwned!==0)throw Error('所有プロセスの終了を確認できません');
      await releaseProjectShell(this,a);
      await this.persist(async()=>{
      if(verification)a.processVerification=verification;
      if(a.ownedProcesses&&a.processVerification?.remainingOwned!==0)throw Error('所有プロセスの終了を確認できません');
      recordStopObservation(a,a.processVerification||{},now());a.error=null;
      // A terminated agent is never observed/polled again, so releaseStuckRuns() can never
      // resolve an 'unknown'/'send_unknown' run of its own. Administrative stop is itself the
      // bounded wait's outcome here: resolve the same way, never as a presumed success.
      for(const r of this.data.runs)if(r.agentId===id&&active(r)){
       r.agentTerminatedAt=a.terminatedAt;

       changeRun(r,{type:'lost',actor:'program',at:Date.now(),reason:'agent-stopped'});
      }
      await this.save();
      });
    }catch(e){if(e.persistenceFailure)throw e;await this.persist(async()=>{agentChange(a,{type:'observe',actor:'program',observation:{connected:false,process:'unknown',activity:'unknown',canSteer:false}});a.error='終了結果不明。'+e.message+'\n'+registrationGuidance;await this.save();});}
    return a;
  }).catch(error=>{throw registrationError(error);});}
}
