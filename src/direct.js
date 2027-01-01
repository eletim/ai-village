import {managementEndInput,managementEndText,managementEndExecute,managementEndReceipt} from './management-end.js';
import {InputTiming} from './input-timing.js';
const inputTiming=new InputTiming({report:body=>fetch('/api/direct/human/input-timing',{method:'POST',headers:{'Content-Type':'application/json','X-Village-Human-UI':'1'},body:JSON.stringify(body),keepalive:true}).catch(()=>{})});
import {agentStatus,activeTerminalLink} from './agent-status.js';
import {directSendConfirmation} from './direct-send-confirm.js';
import {visiblePreview} from './secretary-preview.js';
import {conversationAlertHTML,answerJobsHTML,conversationTurnHTML,latestAnswerStatuses} from './conversation-status.js';
import {isProjectLeader,leaderMarker} from './leader-marker.js';
import {subscribeChanges} from './change-stream.js';
import {bindRequestComposition} from './request-composition.js';
import {bindSidebarOrder} from './sidebar-order.js';
import {boardProjectTitle,mobileWorkspace} from './mobile-workspace.js';
import {compactStatusPair,compactStatus,actionSVG,connectionStatus} from './compact-status.js';
import {deliveryUnconfirmed} from './queued-run.js';
import {needsRunRecovery,requestReviewReason,requestRootState,requestWaitingText} from './run-recovery.js';
import {readJSON} from './read-json.js';
import {acceptWorkspace} from './workspace-sync.js';
import {restorePendingMessage,matchingRun,unchangedDraft,pendingMessageStatus} from './pending-message.js';
import {weeklyUsagePanel} from './model-usage.js';
import {canCancelQueued} from './queued-run.js';
import {runtimeMigration} from './runtime-migration.js';
import {agentProfileViewer} from './agent-profile.js';
import {dateDividers} from './date-divider.js';
import {responseHTML} from './response-content.js';
import {workshopPatternEditor} from './workshop-pattern-editor.js';
import {statusIcon,registeredRole} from './status-icon.js';
import {displayPreferences} from './display-preferences.js';
import {initDisplaySettings} from './display-settings.js';
import {reportHTML} from './report-content.js';
import {updateReportHTML} from './report-visuals.js';
import {autogrowInput} from './autogrow-input.js';
import {linkedText} from './linked-text.js';
import {attachmentComposer,attachmentHTML} from './attachments.js';
import {chatScroll} from './chat-scroll.js';
import {isHumanInput,isVisibleAnswer,exchangeLabel,chatBodyHTML,entryIdentity,latestCompletedOutput} from './run-groups.js';
import {travelComposer} from './travel-composer.js';
import {travelSummary,sameTravelContexts} from './travel-context.js';
import {PAGE_SIZE,isSuspended,placeOf,orderedAgents,orderedProjectAgents,orderedProjects,boardLayout} from './board-state.js';
import {agentEntries,unreadByAgent,visualState,faviconHref} from './completions.js';
import {agentPlaceName} from './agent-identity.js';
import {bindPromptInput,mobilePromptUI} from './prompt-input.js';
const $=s=>document.querySelector(s);
const migrationViewer=runtimeMigration({api,newId:newRequestId});
const profileViewer=agentProfileViewer({onMigration:id=>migrationViewer.open(id),managementHTML:a=>agentRecoveryHTML(a.id)+requestSignalsHTML(a.id)});
weeklyUsagePanel($('#weekly-usage'));
for(const host of [$('#agents'),$('#history-content')])host.addEventListener('click',e=>{const button=e.target.closest('[data-profile-agent]');if(button){const a=state.agents.find(a=>a.id===button.dataset.profileAgent);if(a)profileViewer.open(a,(state.projects||[]).find(p=>p.id===a.projectId)||null);}});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// getRandomValues is available on VPN HTTP origins where randomUUID is not.
function newRequestId(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=[...b].map(v=>v.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;}
const labels={reply_wait:'返答待ち',superseded:'補足runへ引継ぎ',queued:'送信待ち',awaiting_input:'受付照合中',idle:'待機中',busy:'作業中',starting:'起動待ち',unknown:'接続・状態不明',waiting_input:'入力待ち',interrupted:'中断',failed:'ランタイムエラー',unavailable:'端末利用不可',terminated:'終了',stopping:'終了処理中',running:'応答待ち',completed:'応答完了'};
let projectOpening=true;
let state,focusedHash='',selectedPlace='all',selectedPage=0,zoomId='',selectedAgent='',boardScroll=0,connected=false,refreshTask;
// The agent IDs actually rendered as cards right now; sync only fetches conversation bodies for these.
// A deep link already identifies the first visible conversation. Fetch its body
// with the initial snapshot instead of waiting for an overview round trip.
// Unknown/deleted IDs still fall back through renderBoard's ordinary selection.
let focusIds=new Set(/^#agent-[0-9a-f-]{36}$/.test(location.hash)?[location.hash.slice(7)]:[]),previewAgent='',previewRefreshQueued=false;
const focusKey=()=>JSON.stringify([...focusIds].sort());
const navigationKey='ai-village-sidebar-v1';
let navigation={mode:'projects',projects:{id:'all',page:0},places:{id:'all',page:0}};
try{
 const stored=JSON.parse(localStorage.getItem(navigationKey));
 if(stored&&['projects','places'].includes(stored.mode))navigation.mode=stored.mode;
 for(const mode of ['projects','places']){const choice=stored?.[mode];if(choice&&typeof choice.id==='string'&&Number.isSafeInteger(choice.page)&&choice.page>=0)navigation[mode]={id:choice.id,page:choice.page};}
}catch{}
let sidebarMode=navigation.mode;
({id:selectedPlace,page:selectedPage}=navigation[sidebarMode]);
function rememberNavigation(){
 navigation.mode=sidebarMode;navigation[sidebarMode]={id:selectedPlace,page:selectedPage};
 try{const json=JSON.stringify(navigation);if(localStorage.getItem(navigationKey)!==json)localStorage.setItem(navigationKey,json);}catch{}
}
const pageKey=id=>sidebarMode+':'+id;
const storageKey='ai-village-direct-drafts-v2';
let saved={};try{saved=JSON.parse(sessionStorage.getItem(storageKey)||'{}');}catch{}
const positions=new Map(Object.entries(saved.positions||{})),cards=new Map(),drafts=new Map(Object.entries(saved.drafts||{})),pending=new Map(Object.entries(saved.pending||{}));
const inputTargets=new Map(Object.entries(saved.inputTargets||{})),scopeDrafts=new Map(Object.entries(saved.scopeDrafts||{}));
const draftVersions=new Map(Object.entries(saved.draftVersions||{})),outbox=new Map(Object.entries(saved.outbox||{}).map(([id,m])=>[id,restorePendingMessage(m)]));
for(const [id,receipt] of pending)if(!outbox.has(id))outbox.set(id,{...receipt,stage:'unknown',draftVersion:draftVersions.get(id)||0});
const fileEditors=new Map(),scrolls=new Map(),historyRanges={},historyLoading=new Set(),historyErrors=new Map();
// Bounds how many agents' loaded-history boundaries we keep once they leave focus.
const HISTORY_RANGE_CAP=16;
function capHistoryRanges(){
 const keys=Object.keys(historyRanges);
 while(keys.length>HISTORY_RANGE_CAP){
  const evict=keys.find(k=>!focusIds.has(k));if(!evict)break;
  delete historyRanges[evict];keys.splice(keys.indexOf(evict),1);
 }
}
const travelDrafts=new Map(Object.entries(saved.travelDrafts||{})),travelEditors=new Map();
function addressedHistory(scope){
 if(!scope)return '';
 const project=state.projects?.find(p=>p.id===scope.projectId),work=state.inputTargets?.find(w=>w.workId===scope.workId);
 const label=[project?.name,work?.instruction].filter(Boolean).join(' / ')||'保存済みの宛先（現在の名前を確認できません）';
 const actions=(scope.actions||[]).map(a=>({supplement:'補足',continue:'継続',cancel:'中止',accept:'成果採用'})[a]||'保存済みの操作').join('・');
 return '<p class="addressed-history">以前の宛先付き依頼: '+esc(label)+' / '+esc(actions)+'</p>';
}
function legacyScope(id){return pending.get(id)?.scope||scopeDrafts.get(id)?.workId||outbox.get(id)?.scope;}
function storeDrafts(){try{sessionStorage.setItem(storageKey,JSON.stringify({scopeDrafts:Object.fromEntries(scopeDrafts),inputTargets:Object.fromEntries(inputTargets),travelDrafts:Object.fromEntries(travelDrafts),positions:Object.fromEntries(positions),drafts:Object.fromEntries(drafts),pending:Object.fromEntries(pending),outbox:Object.fromEntries(outbox),draftVersions:Object.fromEntries(draftVersions)}));}catch{}}
window.addEventListener('pagehide',()=>{capturePositions();storeDrafts();});

const live=()=>orderedAgents(state.agents);
let unread=new Map();
const pageMemory=new Map();
const placeId=placeOf;
const placeName=agentPlaceName;
function options(select,items){const previous=select.value,html=items.map(i=>`<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');if(select.innerHTML!==html){select.innerHTML=html;if(items.some(i=>i.id===previous))select.value=previous;}}
const isProject=id=>id.startsWith('project:');
const inScope=(a,id)=>isProject(id)?a.projectId===id.slice(8):!isSuspended(state.projects||[],a)&&(id==='all'||placeId(a)===id);
function scopeAgents(id,agents=live()){const members=agents.filter(a=>inScope(a,id));return isProject(id)?orderedProjectAgents(members):members;}
function filtered(){return scopeAgents(selectedPlace);}
function projectOptions(select){options(select,[{id:'',name:'未所属'},...orderedProjects(state.projects||[]).map(p=>({...p,name:p.name+(p.suspended?'（休止中）':'')}))]);}
function sidebarState(collapsed){
 document.documentElement.dataset.sidebarCollapsed=String(collapsed);
 const button=$('#sidebar-toggle'),label=collapsed?'サイドバーを開く':'サイドバーを閉じる';
 button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',label);button.title=label;
}
sidebarState(document.documentElement.dataset.sidebarCollapsed==='true');
mobileWorkspace();
$('#next-agent').onclick=()=>{const list=filtered();const index=list.findIndex(a=>a.id===zoomId);if(index>=0&&list.length>1){toggleZoom(list[(index+1)%list.length].id);void refresh(true);}};
$('#sidebar-toggle').onclick=()=>{
 capturePositions();
 const collapsed=document.documentElement.dataset.sidebarCollapsed!=='true';
 sidebarState(collapsed);
 try{localStorage.setItem('village-sidebar-collapsed',String(collapsed));}catch{}
};
function capturePositions(){for(const [id,card] of cards)if(!card.hidden)scrolls.get(id)?.capture();}
function timeHTML(value){if(!value)return '';const date=new Date(value);return Number.isNaN(date.getTime())?'':`<time datetime="${esc(value)}" title="${esc(date.toLocaleString())}">${esc(date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))}</time>`;}
function bubble(side,text,at,extra=''){return `<div class="message ${side}">${text?(side==='assistant'?reportHTML(text):`<pre>${linkedText(text)}</pre>`):''}${extra}${timeHTML(at)}</div>`;}
function requestSignalsHTML(agentId){
 return (state.requests||[]).filter(q=>q.status==='active').flatMap(q=>(q.requestGraph?.nodes||[]).filter(n=>n.assignee===agentId&&n.state.kind==='active'&&n.metadata?.reporting).map(n=>{
  const r=n.metadata.reporting,latest=r.latestReport||r.reports?.at(-1),overdue=Object.keys(r.expired||{}).length;
  if(!latest&&!overdue&&!r.reportAt&&!r.completionAt)return '';
  const date=at=>at?new Date(at).toLocaleString():'指定なし';
  return `<div class="request-reporting"><p>${esc((n.metadata.instruction||q.instruction||'依頼').slice(0,100))}</p><p>完成期限: ${esc(date(r.completionAt))} · 次回報告: ${esc(date(r.reportAt))}${r.reportReceivedAt?'（報告済み）':''}</p>${overdue?'<p>期限超過：依頼元の判断待ち</p>':''}${latest?`<p>${esc(latest.text.slice(0,1000))}</p>`:''}<button data-request-composition="${esc(agentId)}">期限・報告の詳細</button></div>`;
 })).join('');
}
function recoveryHTML(r){
 const q=state.requests?.find(q=>q.id===r.humanRequestId),w=q?.requestGraph?.nodes.find(w=>w.currentRunId===r.id);
 if(!needsRunRecovery(q,r,w))return '';
 if(!w.parentId&&(state.recoveryRequests||[]).some(x=>x.id===q.id))return '';
 if(w.parentId)return '<div class="recovery"><p>'+esc(requestReviewReason(q,r))+'</p><p>依頼全体の扱いは、取りまとめるAgentの画面で確認できます。</p></div>';
 const reason=q.requestGraph?requestReviewReason(q,r):r.recovery?.status==='scheduled'?'自動再試行予定: '+new Date(r.recovery.nextAt).toLocaleTimeString():r.recovery?.reason||(r.needsReview?'要確認: 実行結果を確認できません。副作用を確認してから再試行してください。':null)||'停止理由を確認し、未完了の作業を再開できます。';
 return `<div class="recovery"><p>${esc(reason)}</p><button data-retry-run="${esc(r.id)}">再試行</button><button data-complete-request="${esc(q.id)}">完了扱い</button><button data-cancel-request="${esc(q.id)}">取り下げ</button></div>`;
}
// Folded Agent-to-Agent bodies arrive when their fold is opened (docs/lean-fetch.md, stage 2).
// Cache entries are tied to the version the stub announced, so a changed body is fetched again.
const deferredBodies=new Map(),bodyLoads=new Set();
const bodyKey=(agentId,r,side)=>JSON.stringify([agentId,entryIdentity(r),side]);
function deferredSide(a,r,side){
 const d=r.bodyDeferred?.[side];if(!d)return null;
 const cached=deferredBodies.get(bodyKey(a.id,r,side));
 return cached?.for===d.v&&cached.data?{data:cached.data}:{stub:`<p class="deferred-body" role="status" data-deferred-body="${esc(bodyKey(a.id,r,side))}" data-version="${esc(d.v)}"${cached?.for===d.v&&cached.error?' data-failed="true">本文を読み込めませんでした。閉じて開き直すと再試行します。':'>読み込み中…'}</p>`};
}
function withDeferredBodies(a,r){
 if(!r.bodyDeferred)return {r,stubs:{}};
 const stubs={};let x=r;
 for(const side of ['input','output']){const s=deferredSide(a,r,side);if(!s)continue;if(s.data)x={...x,...s.data};else stubs[side]=s.stub;}
 return {r:x,stubs};
}
async function loadDeferredBody(node){
 const key=node.dataset.deferredBody,v=node.dataset.version;if(bodyLoads.has(key))return;
 const [agentId,identity,side]=JSON.parse(key);bodyLoads.add(key);
 try{const {side:_,v:got,...data}=await api('/agents/'+encodeURIComponent(agentId)+'/entry-body?entry='+encodeURIComponent(identity)+'&side='+encodeURIComponent(side),null,'GET');deferredBodies.set(key,{for:v,got,data});}
 catch{deferredBodies.set(key,{for:v,error:true});}
 finally{bodyLoads.delete(key);while(deferredBodies.size>500)deferredBodies.delete(deferredBodies.keys().next().value);refreshMessageLog(agentId);if($('#history-dialog').open)renderHistory();}
}
function loadOpenBodies(host){for(const n of host.querySelectorAll('details[open] [data-deferred-body]:not([data-failed])'))void loadDeferredBody(n);}
// Re-rendered folds open themselves (and fire toggle), so only a person's click retries a failure.
document.addEventListener('toggle',e=>{const d=e.target;if(d instanceof HTMLDetailsElement&&d.open)loadOpenBodies(d.parentElement||d);},true);
document.addEventListener('click',e=>{
 const d=e.target.closest?.('summary')?.parentElement;if(!(d instanceof HTMLDetailsElement)||d.open)return;
 for(const n of d.querySelectorAll('[data-deferred-body][data-failed]')){deferredBodies.delete(n.dataset.deferredBody);delete n.dataset.failed;n.textContent='読み込み中…';}
},true);
function entryHTML(a,source,divider,latestOutput){
 const {r,stubs}=withDeferredBodies(a,source);
 if(r.inputReceipt){
  const actor=r.inputSource?.actor,internal=actor==='program'||actor==='agent';
  const label=actor==='program'?'依頼の通知':actor==='agent'?'Agentからの補足':actor==='human'?'補足':'補足（由来不明・旧形式）';
  const extra=travelSummary(r.travelContexts)+attachmentHTML(r.attachments)+`<small>${esc(label)} · ${esc(r.targetLabel)} · ${esc(r.inputStatus)}</small>`;
  const content=internal?'<div class="message internal">'+chatBodyHTML(r,'input',(stubs.input||'<pre>'+linkedText(r.instruction||'')+'</pre>')+extra,true,label)+timeHTML(r.createdAt)+'</div>':bubble('user',r.instruction,r.createdAt,extra);
  return `${divider(r.createdAt)}<div class="run" data-entry="${esc(r.id)}">${content}</div>`;
 }
 const request=state.requests?.find(q=>q.id===r.humanRequestId),current=request?.requestGraph?.nodes.find(n=>n.id===r.workId)?.currentRunId===r.id;
 const waiting=current?requestWaitingText(request,r.workId):'';
 const node=request?.requestGraph?.nodes.find(n=>n.id===r.workId),parent=request?.requestGraph?.nodes.find(n=>n.id===node?.parentId);
 const published=request?.status==='completed'&&request.finalRunId===r.id;
 const finalLabel=published?'最終報告':parent?'成果提出（'+(state.agents.find(x=>x.id===parent.assignee)?.name||'依頼元Agent')+'宛）':'回答';
 const human=isHumanInput(r),inputBody=(stubs.input||(r.instruction?'<pre>'+linkedText(r.instruction)+'</pre>':''))+travelSummary(r.travelContexts)+attachmentHTML(r.attachments);
 // A turn the Agent's own background task started (runtime-events.py) is not a human message.
 const input=r.trigger==='task-notification'?'<div class="message internal"><span class="chat-placeholder">…（裏実行タスクの完了通知）</span>'+timeHTML(r.createdAt)+'</div>':
  human&&!r.suppressUser?bubble('user',r.instruction,r.createdAt,travelSummary(r.travelContexts)+attachmentHTML(r.attachments)+addressedHistory(r.conversationSource?.scope)):
  '<div class="message internal">'+chatBodyHTML(r,'input',inputBody,true,exchangeLabel(r,state))+timeHTML(r.createdAt)+'</div>';
 // Legacy completed replies have no finalOutput/origin metadata; retain their human-facing answer.
 const showAnswer=published||isVisibleAnswer(r);
 const preview=visiblePreview(a,r,previewViewId()===previewAgent?previewAgent:'');
 const previewHTML=preview?'<section class="secretary-preview"><h3>'+esc(preview.label)+'</h3>'+preview.messages.map(m=>'<div data-preview-message="'+esc(JSON.stringify([r.sessionId,r.turnId,m.id,m.offset]))+'" data-phase="'+m.phase+'">'+reportHTML(m.text)+'</div>').join('')+'</section>':'';
 const response=preview?'<div class="message assistant">'+previewHTML+'</div>':r.output||r.finalOutput||stubs.output?'<div class="message assistant">'+chatBodyHTML(r,'output',stubs.output||responseHTML({...r,collapsedHistory:false},{finalLabel}),!showAnswer,r.displayMode==='progress'?'途中経過':r.finalOutput||(stubs.output&&r.bodyDeferred.output.final)?finalLabel:'途中経過',entryIdentity(source)===latestOutput)+timeHTML(r.completedAt)+'</div>':'';
 const normal=!r.error&&!r.errorCode&&!r.attachmentError&&!r.needsReview&&!requestRootState(state.requests?.find(q=>q.id===r.humanRequestId))?.review?.length;
 return `${divider(r.createdAt||r.completedAt)}<div class="run" data-entry="${esc(JSON.stringify([r.external?'native':'run',r.external?(r.sessionId||r.agentSessionId||''):'',r.id]))}">${input}${response}${answerJobsHTML(r)}${r.conversationId?conversationTurnHTML(r):`<p class="run-status">${compactStatusPair(r.queueCancelledAt?'送信取消済み':r.reportStatus||labels[r.state]||r.state,r.conversationId?'':request?.purposeStatus?request.purposeStatus.label:r.humanRequestId?({active:'依頼継続中',finalizing:'最終報告の完了待ち',completed:'依頼全体完了',cancelled:'依頼キャンセル'})[state.requests?.find(q=>q.id===r.humanRequestId)?.status]||'依頼照合中':'達成状況: 未判定',normal,r.external?'PurpleMuxからの入力 · ':r.origin==='result'?'子作業結果の配送 · ':r.origin==='steering'?'実行中への補足 · ':'')} ${esc(r.errorCode||'')} ${esc(r.attachmentError||r.error||'')} ${r.notification?' · 通知: '+esc(r.notification.status)+(r.notification.reason?' / '+esc(r.notification.reason):''):''}</p>`}${canCancelQueued(r)?`<button type="button" data-cancel-queued="${esc(r.id)}" data-queue-agent="${esc(a.id)}">送信待ちを取り消す</button>`:''}${waiting?`<p class="request-waiting">${esc(waiting)}</p>`:''}${r.queueCancelledAt?'':recoveryHTML(r)}</div>`;
}
function runHTML(a){
 const page=state.conversations?.[a.id];
 // Just-focused but not yet synced: say so, rather than showing bodiless controls as if they were the full thread.
 if(state.conversations&&!page&&focusIds.has(a.id))return '<p>会話を読み込み中…</p>';
 const entries=page?.entries||agentEntries(state,a),divider=dateDividers(),localHTML=localMessageHTML(a.id),latestOutput=latestCompletedOutput(entries);
 return (historyErrors.has(a.id)?`<p role="alert" class="history-error">${esc(historyErrors.get(a.id))}</p>`:'')+(page?.hasMore?`<button type="button" data-load-history="${esc(a.id)}" ${historyLoading.has(a.id)?'disabled':''}>${historyLoading.has(a.id)?'読込中…':'古い会話を読み込む'}</button>`:'')+latestAnswerStatuses(entries).map(r=>entryHTML(a,r,divider,latestOutput&&entryIdentity(latestOutput))).join('')+(localHTML?divider(outbox.get(a.id)?.createdAt)+localHTML:'')+divider.trailingToday();
}
function localMessageHTML(id){
 const m=outbox.get(id);if(!m||matchingRun(state,id,m.requestId))return '';
 const files=(m.files||[]).map(f=>`<span>${esc(f.name)} · ${Math.ceil((f.size||0)/1024)} KiB</span>`).join('<br>');
 return `<div class="run local-message" data-local-request="${esc(m.requestId)}">${bubble('user',m.instruction,m.createdAt,addressedHistory(m.scope)+travelSummary(m.travelContexts)+(files?'<div class="file-previews">'+files+'</div>':'')+`<p class="send-progress ${['preparing','uploading','posting','syncing'].includes(m.stage)?'sending':''}" role="status">${esc(pendingMessageStatus(m))}</p>`)}</div>`;
}
function clearSubmittedDraft(id,receipt,message){
 const input=cards.get(id)?.querySelector('textarea');
 const submittedDraftUnchanged=!!input&&(message?unchangedDraft(message,input.value,draftVersions.get(id)||0):input.value===receipt.instruction);
 if(submittedDraftUnchanged){input.value='';drafts.delete(id);}
 const selected=scopeDrafts.get(id);
 if(submittedDraftUnchanged&&receipt.scope&&selected?.workId===receipt.scope.workId&&JSON.stringify(selected.actions)===JSON.stringify(receipt.scope.actions)){scopeDrafts.delete(id);const card=cards.get(id);if(card)card.querySelector('.legacy-addressed-input').hidden=true;}
 if(sameTravelContexts(travelDrafts.get(id),receipt.travelContexts))travelEditors.get(id).set([]);
 fileEditors.get(id).clear();
}
function renderHistory(){
 const orphaned=(state.recoveryRequests||[]).filter(q=>!state.agents.some(a=>a.id===q.agentId));
 options($('#history-agent'),[...state.agents.filter(a=>a.state==='terminated').map(a=>({id:a.id,name:placeName(a)+' / '+a.name+(state.reviews?.[a.id]?.attention?' · 依頼完了・要確認':unread.get(a.id)?' · 更新あり':'')})),...(orphaned.length?[{id:'orphaned',name:'担当Agentがない依頼'}]:[])]);
 const a=state.agents.find(a=>a.id===$('#history-agent').value);
 // Terminated agents sit outside the board's focus set; viewing one in the dialog is its own focus.
 if($('#history-dialog').open&&a)focusIds.add(a.id);
 const html=$('#history-agent').value==='orphaned'?recoveryListHTML(orphaned):a?'<button type="button" data-profile-agent="'+esc(a.id)+'">プロフィール・セッションの切替</button>'+agentRecoveryHTML(a.id)+(runHTML(a)||'<p>会話履歴はありません。</p>'):'<p>終了したAgentはありません。</p>';
 const host=$('#history-content'),anchor=[...host.querySelectorAll('[data-entry]')].find(n=>n.getBoundingClientRect().bottom>host.getBoundingClientRect().top),offset=anchor?.getBoundingClientRect().top,key=anchor?.dataset.entry;
 updateReportHTML(host,html);loadOpenBodies(host);const next=key&&[...host.querySelectorAll('[data-entry]')].find(n=>n.dataset.entry===key);if(next)host.scrollTop+=next.getBoundingClientRect().top-offset;
}
function renderBoard(){
 capturePositions();
 const restoreLogs=new Map([...scrolls].map(([id,scroll])=>[id,scroll.prepare()]));
 unread=unreadByAgent(state);updateCompletionIndicator();
 const validScope=selectedPlace==='all'||(sidebarMode==='projects'?(state.projects||[]).some(p=>'project:'+p.id===selectedPlace):selectedPlace==='mayor'||state.workshops.some(w=>w.id===selectedPlace)||(selectedPlace==='unassigned'&&live().some(a=>placeId(a)==='unassigned')));
 let pageCount=Math.max(1,Math.ceil(filtered().length/PAGE_SIZE));
 if(!validScope||selectedPage>=pageCount){selectedPlace='all';selectedPage=0;selectedAgent='';zoomId='';pageCount=Math.max(1,Math.ceil(filtered().length/PAGE_SIZE));}
 rememberNavigation();
 renderPlaces();
 const list=filtered();
 if(projectOpening){projectOpening=false;if(isProject(selectedPlace)&&displayPreferences().projectView==='secretary')zoomId=list.find(a=>registeredRole(a)==='secretary')?.id||'';}
 const restoreScroll=zoomId&&!list.some(a=>a.id===zoomId)?boardScroll:null;
 if(restoreScroll!==null)zoomId='';
 const shown=zoomId?list.filter(a=>a.id===zoomId):list.slice(selectedPage*PAGE_SIZE,(selectedPage+1)*PAGE_SIZE),ids=new Set(shown.map(a=>a.id));
 focusIds=ids;
 $('#board-title').textContent=boardProjectTitle(shown,state.projects,groupTitle(selectedPlace,selectedPage))+(isProject(selectedPlace)&&(state.projects||[]).find(p=>p.id===selectedPlace.slice(8))?.suspended?' · 休止中（表示整理のみ）':'');
 $('#next-agent').hidden=!zoomId||list.length<2;
 $('#agent-count').textContent=`${shown.length} / ${list.length} Agent`;
 $('#pages').hidden=selectedPlace!=='all'||!!zoomId||pageCount===1;
 $('#page-number').textContent=`${selectedPage+1} / ${pageCount}`;
 $('#previous-page').disabled=selectedPage===0;$('#next-page').disabled=selectedPage===pageCount-1;
 for(const [id,card] of cards)if(!live().some(a=>a.id===id)){card.autogrow?.destroy();scrolls.get(id)?.destroy();scrolls.delete(id);fileEditors.get(id)?.destroy();fileEditors.delete(id);card.remove();cards.delete(id);travelDrafts.delete(id);travelEditors.delete(id);positions.delete(id);drafts.delete(id);pending.delete(id);outbox.delete(id);draftVersions.delete(id);storeDrafts();}
 for(const a of live()){
  profileViewer.update(a,state.projects||[]);
  let card=cards.get(a.id);
  if(!card){card=document.createElement('article');card.className='agent-panel';card.id='agent-'+a.id;card.setAttribute('aria-labelledby','heading-'+a.id);card.tabIndex=0;card.hidden=true;
   card.innerHTML=`<div class="panel-heading"><span class="dot"></span><h2></h2><span class="request-attention"></span><span class="unread-badge"></span><button data-zoom="${esc(a.id)}" title="このAgentを拡大" aria-label="このAgentを拡大">⤢</button><button data-manage-agent="${esc(a.id)}" title="Agentの操作" aria-label="Agentの操作">…</button></div><div class="panel-info"></div><p class="agent-state-explanation"></p><p class="current-action"></p><div class="agent-recovery-host"></div><div class="runs" tabindex="0" aria-label="会話履歴"></div><form data-send="${esc(a.id)}"><select name="requestTarget" aria-label="依頼・補足先" hidden><option value="">新しい依頼</option></select><textarea name="instruction" aria-label="このAgentに直接指示" placeholder="" maxlength="16000" rows="1"></textarea><button type="submit">送信</button><button type="button" data-reconcile="${esc(a.id)}" hidden>送信結果を確認</button><div class="legacy-addressed-input" hidden><p></p><button type="button" data-remove-scope>宛先指定を解除して本文を残す</button></div><div class="travel-slot"></div></form>`;
   const input=card.querySelector('textarea');input.value=drafts.get(a.id)||'';card.autogrow=autogrowInput(input,{panel:card});
   travelEditors.set(a.id,travelComposer(card.querySelector('.travel-slot'),travelDrafts.get(a.id)||[],value=>{travelDrafts.set(a.id,value);storeDrafts();}));
   fileEditors.set(a.id,attachmentComposer({host:card.querySelector('.travel-slot'),key:'agent:'+a.id,supported:()=>!!state?.capabilities?.attachments}));
   scrolls.set(a.id,chatScroll(card.querySelector('.runs'),{saved:positions.get(a.id),onSave:value=>{positions.set(a.id,value);storeDrafts();}}));
   bindPromptInput(input,()=>{const button=input.form.querySelector('[type=submit]');if(!button.disabled)input.form.requestSubmit(button);});
   input.oninput=()=>{draftVersions.set(a.id,(draftVersions.get(a.id)||0)+1);drafts.set(a.id,input.value);storeDrafts();};

   cards.set(a.id,card);$('#agents').append(card);
  }
  const marker=agentMarker(a,false),currentMarker=card.querySelector('.panel-heading .dot');
  if(card.markerHTML!==marker){currentMarker.outerHTML=marker;card.markerHTML=marker;}
  const display=agentStatus(a,agentEntries(state,a),state.projects||[]),terminalLink=activeTerminalLink(a);
  card.dataset.state=display.state;
  card.dataset.unread=String(!!unread.get(a.id));
  card.dataset.answerComplete=String(a.answerComplete===true);
  card.dataset.attention=String(!!state.reviews?.[a.id]?.attention);
  card.querySelector('.request-attention').textContent=state.reviews?.[a.id]?.attention?'依頼完了・要確認':'';
  card.querySelector('.unread-badge').textContent=unread.get(a.id)?'更新あり':'';
  const zoom=card.querySelector('[data-zoom]'),expanded=zoomId===a.id;
  zoom.textContent=expanded?'⤡':'⤢';zoom.title=expanded?'一覧に戻る':'このAgentを拡大';zoom.setAttribute('aria-label',zoom.title);zoom.setAttribute('aria-expanded',String(expanded));
  card.querySelector('h2').id='heading-'+a.id;
  const heading=card.querySelector('h2');
  let name=heading.querySelector('[data-profile-agent]');
  if(!name){name=document.createElement('button');name.type='button';name.className='agent-name';name.dataset.profileAgent=a.id;heading.replaceChildren(name);}
  name.textContent=a.name||'名前未登録';name.setAttribute('aria-label',name.textContent+'のプロフィール');name.setAttribute('aria-haspopup','dialog');
  heading.title='名前を押すとプロフィールを表示します';
  card.querySelector('.panel-info').innerHTML=`<span class="badge" title="${esc(display.detail)}">${compactStatus(display.label,!state.reviews?.[a.id]?.attention)}</span><span class="location-name">${esc(placeName(a))}</span>${leaderMarker(isProjectLeader(a,state.projects||[]))}${terminalLink?`<a href="${esc(terminalLink)}" target="_blank" rel="noopener" title="PurpleMuxでタブを開く">PurpleMux ↗</a>`:`<span>${esc(a.terminalLinkReason||'接続先不明')}</span>`}`;
  card.querySelector('.agent-state-explanation').textContent=['stopping','deleting','delete_failed','stop_unknown','send_unknown','unknown','failed','login_required'].includes(display.state)?display.detail:'';
  if(display.state==='login_required'){const explanation=card.querySelector('.agent-state-explanation');if(terminalLink){const link=document.createElement('a');link.href=terminalLink;link.target='_blank';link.rel='noopener';link.textContent=' 現役PurpleMuxタブでログインする ↗';explanation.append(link);}else explanation.append(' 接続先不明：担当のWorkspace・tab対応を確認してください。');}
  card.querySelector('.current-action').textContent=a.location==='mayor'&&state.capabilities?.secretaryConversations?'':[['busy','waiting_input'].includes(a.state)?a.currentAction:null,a.error,display.state==='login_required'?null:a.canSend?null:a.sendReason].filter(Boolean).join(' · ');
  const receipt=pending.get(a.id),known=receipt&&matchingRun(state,a.id,receipt.requestId);
  if(known){
   if(!deliveryUnconfirmed(known))clearSubmittedDraft(a.id,receipt,outbox.get(a.id));
   pending.delete(a.id);outbox.delete(a.id);storeDrafts();
  }
  updateReportHTML(card.querySelector('.agent-recovery-host'),['deleting','delete_failed','stopping','stop_unknown','login_required'].includes(display.state)?'':conversationAlertHTML(a));
  const area=card.querySelector('.runs');
  if(ids.has(a.id)){
   const html=runHTML(a);area.dataset.loading=String(!!state.conversations&&!state.conversations[a.id]);updateReportHTML(area,html);(restoreLogs.get(a.id)||scrolls.get(a.id).loaded)();loadOpenBodies(area);
   requestAnimationFrame(()=>{if(document.visibilityState==='visible'&&area.isConnected)inputTiming.rendered(a.id,requestId=>{const r=matchingRun(state,a.id,requestId);return r&&area.querySelector('[data-entry="'+CSS.escape(entryIdentity(r))+'"]');});});
  }else{
   // capturePositions above saved the reader position. Do not parse the old
   // thread again while switching away, nor retain off-screen body DOM.
   area.dataset.loading='true';updateReportHTML(area,'');
  }
  const prompt=card.querySelector('textarea[name=instruction]'),promptLabel=(a.name||'Agent')+'に聞く';
  prompt.placeholder=promptLabel;prompt.title=promptLabel+(mobilePromptUI()?'（Enterで改行、送信ボタン / Ctrl+Enterで送信）':'（Enter / Ctrl+Enterで送信、Shift+Enterで改行、変換中のEnterは確定）');prompt.setAttribute('aria-label',prompt.title);
  const send=card.querySelector('[data-send] button:not([data-reconcile])');
  const choice=card.querySelector('[name=requestTarget]');
  const legacy=legacyScope(a.id),notice=card.querySelector('.legacy-addressed-input');
  notice.hidden=!legacy;
  if(legacy){notice.querySelector('p').textContent=pending.get(a.id)?.scope?'以前の宛先付き送信の結果を確認しています。再送せず、保存記録を確認します。':'以前の下書きに宛先指定が残っています。本文は保持しています。指定を解除してから秘書に文章で依頼してください。';notice.querySelector('[data-remove-scope]').hidden=!!pending.get(a.id)?.scope;}


  if(state.capabilities?.requestInbox){
   const conversational=state.capabilities?.secretaryConversations&&a.location==='mayor'&&a.projectId;
   const selected=inputTargets.get(a.id)||choice.value||'';
   const options=(state.requests||[]).filter(q=>q.status==='active'&&!q.integrity).flatMap(q=>(q.requestGraph?.nodes||[]).filter(n=>n.assignee===a.id&&['active','submitted'].includes(n.state.kind)).map(n=>({value:q.id+':'+n.id,label:(n.metadata.instruction||q.instruction||'依頼').slice(0,50)})));
   choice.hidden=!selected&&!options.length;choice.title='既存の仕事へ補足する場合だけ選択します';
   const unavailable=selected&&!options.some(x=>x.value===selected);
   const html=(conversational?'<option value="">秘書との会話</option>':'<option value="">新しい依頼</option>')+(unavailable?`<option value="${esc(selected)}" disabled>補足先は終了済み・選び直してください</option>`:'')+options.map(x=>`<option value="${esc(x.value)}">補足：${esc(x.label)}</option>`).join('');
   if(choice.innerHTML!==html){choice.innerHTML=html;choice.value=selected;}
   choice.onchange=()=>{inputTargets.set(a.id,choice.value);storeDrafts();void refresh(true);};
  }

  fileEditors.get(a.id).lock(card.dataset.pending==='true'||pending.has(a.id));
  travelEditors.get(a.id).lock(card.dataset.pending==='true'||pending.has(a.id));
  const supplement=!!choice.value;
  const conversationControl=!supplement&&state.capabilities?.secretaryConversations&&a.location==='mayor'&&a.projectId?a.conversationControl:null;
  send.disabled=!!legacyScope(a.id)||navigator.onLine===false||!!choice.selectedOptions[0]?.disabled||(!supplement&&!connected)||(!supplement&&(conversationControl?!conversationControl.canAccept:a.canSend!==true&&a.canSteer!==true&&a.canQueue!==true))||card.dataset.pending==='true'||pending.has(a.id);
  card.querySelector('[data-reconcile]').disabled=navigator.onLine===false;
  card.querySelector('[data-reconcile]').hidden=!pending.has(a.id)||card.dataset.pending==='true';
  const sendLabel=send.form.dataset.sending==='true'?'送信中…':pending.has(a.id)?'送信結果を確認中':supplement?'補足を送信':state.capabilities?.secretaryConversations&&a.location==='mayor'&&a.projectId?'会話を送信':!state.capabilities?.requestInbox&&a.canSteer?'実行中に補足':a.canQueue&&!a.canSend?'待機キューへ':'送信';
  send.innerHTML=actionSVG('send');
  send.classList.add('icon-send');send.setAttribute('aria-busy',String(send.form.dataset.sending==='true'));send.setAttribute('aria-label',sendLabel);
  const claudeSteering=a.canSteer&&a.provider==='claude'?'作業中か終了直後のどちらに反映されるかは保証されません。':'';
  if(claudeSteering)send.setAttribute('aria-label',sendLabel+' · '+claudeSteering);
  send.title=sendLabel+(claudeSteering?' · '+claudeSteering:'')+(send.disabled&&conversationControl&&!conversationControl.canAccept?' · '+conversationControl.label:'');

  card.hidden=!ids.has(a.id);card.style.order=list.findIndex(x=>x.id===a.id);
  if(!card.hidden){card.autogrow.update();scrolls.get(a.id).restore();}
 }
 $('#agents').hidden=!shown.length;$('#empty').hidden=!!shown.length;
 $('#empty-help').hidden=false;
 const secretaries=(isProject(selectedPlace)?filtered():live()).filter(a=>a.location==='mayor');
 $('#start-secretary').hidden=secretaries.length>0;
 $('#start-secretary').title=state.workshops.some(w=>w.connectionType==='local')?'秘書を追加':'ローカル実行環境を登録して秘書を追加';
 layoutBoard();if(restoreScroll!==null)$('#agents').scrollTop=restoreScroll;renderHistory();syncSelection();
}
function placeTitle(id){if(isProject(id))return (state.projects||[]).find(p=>p.id===id.slice(8))?.name||'Project';return id==='all'?'':id==='mayor'?'秘書':id==='unassigned'?'所属未登録':'工房（'+(state.workshops.find(w=>w.id===id)?.name||'未登録')+'）';}
function groupTitle(id,page){const p=isProject(id)?(state.projects||[]).find(p=>p.id===id.slice(8)):null;const note=p?.deletion?'（削除未完了）':p?.workspaceError?'（準備未完了）':p?.workspaceBindings?.some(b=>b.nameError)?'（名称同期未完了）':'';return placeTitle(id)+note+(id!=='all'&&page>0?` (${page+1})`:'');}
function agentMarker(a,sidebar=true){
 const display=agentStatus(a,agentEntries(state,a),state.projects||[]),stateName=display.state;
 return statusIcon(a,{requests:state.requests||[],projects:state.projects||[],mode:displayPreferences().iconMode,workshops:state.workshops,state:stateName,stateLabel:[display.label,display.detail].filter(Boolean).join(' · '),answerComplete:a.answerComplete===true,attention:!!state.reviews?.[a.id]?.attention,unread:!!unread.get(a.id),sidebar});
}
function agentDot(a){return agentMarker(a);}
function renderPlaces(){
 renderProjectOrder();
 if(sidebarOrder.busy())return;
 renderSuspended();
 const all=live().filter(a=>!isSuspended(state.projects||[],a)),places=sidebarMode==='projects'?orderedProjects((state.projects||[]).filter(p=>p.suspended!==true)).map(p=>({id:'project:'+p.id})):[{id:'mayor'},...state.workshops];
 for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===sidebarMode));
 $('#places').setAttribute('aria-label',sidebarMode==='projects'?'プロジェクト':'場所');$('#create-project').hidden=sidebarMode!=='projects';$('#create-project').disabled=false;
 if(sidebarMode==='places'&&all.some(a=>placeId(a)==='unassigned'))places.push({id:'unassigned'});
 const allPage=selectedPlace==='all'?selectedPage:pageMemory.get(pageKey('all'))||0;
 const entries=[{id:'all',page:0,agents:all.slice(allPage*PAGE_SIZE,(allPage+1)*PAGE_SIZE)}];
 for(const {id} of places){const agents=scopeAgents(id,all);for(let page=0;page<Math.max(1,Math.ceil(agents.length/PAGE_SIZE));page++)entries.push({id,page,agents:agents.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)});}
 const html=entries.map(({id,page,agents})=>{
  const project=isProject(id)?state.projects.find(p=>p.id===id.slice(8)):null;
  const order=project?` data-order-kind="projects" data-order-id="${esc(project.id)}" data-order-revision="${project.revision}"`:'';
  const dots=agents.map(agentDot).join('');
  const title=id==='all'?'<svg class="all-grid" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z"/></svg>':esc(groupTitle(id,page));
  return `<div class="place-row"${order}><button data-place="${esc(id)}" data-page="${page}" ${id==='all'?'aria-label="全体を表示" title="全体を表示"':''} ${selectedPlace===id&&(id==='all'||selectedPage===page)?'aria-current="page"':''}><span ${project?'data-project-handle title="ドラッグで並べ替え・Alt＋上下キー"':''}>${title}</span><span class="place-dots" aria-label="${id==='all'?'全体表示の現在ページ':'このグループ'}のAgent状態">${dots}</span></button>${id==='all'||id==='unassigned'?'':`<button class="add-agent" data-add="${esc(id)}" data-page="${page}" aria-label="${esc(groupTitle(id,page))}の操作">…</button>`}</div>`;
 }).join('');
 if($('#places').innerHTML!==html){const dataset=document.activeElement?.dataset;$('#places').innerHTML=html;if(dataset?.place||dataset?.add){const key=dataset.place?'place':'add';[...$('#places').querySelectorAll('button')].find(b=>b.dataset[key]===dataset[key]&&b.dataset.page===dataset.page)?.focus({preventScroll:true});}}
}
function updateCompletionIndicator(){
 const count=Object.values(state.reviews||{}).reduce((n,r)=>n+(r.attentionRequestIds?.length||0),0);
 const icon=$('#village-favicon'),href=faviconHref(count>0);
 if(icon.getAttribute('href')!==href)icon.setAttribute('href',href);
 icon.dataset.unread=String(count>0);document.title=(count?'依頼完了・要確認 '+count+'件 · ':'')+'AI村 · Agentワークスペース';
 $('#completion-count').textContent=count?'依頼完了・要確認 '+count+'件':'';
}

let viewFrame=0;
const viewing=new Set();
function activeView(){return activeViewFor(selectedAgent);}
function activeViewFor(id){
 if(!connected||document.visibilityState!=='visible'||!document.hasFocus()||!id)return false;
 const dialog=document.querySelector('dialog[open]');
 if(dialog)return dialog.id==='history-dialog'&&$('#history-agent').value===id;
 return !!cards.get(id)&&!cards.get(id).hidden;
}
function syncSelection(){
 const active=activeView();if(active)reportPresence();else reportLeave();
 syncPreviewSelection();
 for(const [id,card] of cards){const selected=id===selectedAgent;card.dataset.selected=String(selected);if(selected)card.setAttribute('aria-current','true');else card.removeAttribute('aria-current');card.dataset.active=String(selected&&active);}
 cancelAnimationFrame(viewFrame);
 // Acknowledge only a revision rendered in the selected, visible window.
 viewFrame=requestAnimationFrame(()=>{void acknowledgeSelection();});
}
function previewViewId(){
 const id=$('#history-dialog').open?$('#history-agent').value:zoomId||selectedAgent;
 const a=state?.agents.find(a=>a.id===id);
 if(!activeViewFor(id)||a?.location!=='mayor')return '';
 const entries=state.conversations?.[id]?.entries||agentEntries(state,a);
 // Legacy/job-only and settled conversations need no preview subscription or extra full sync.
 return entries.some(r=>r.conversationId&&!r.conversationAnswer&&['running','failed','interrupted','superseded','terminated'].includes(r.state))?id:'';
}
function syncPreviewSelection(leaving=false){
 const next=leaving?'':previewViewId();
 if(next===previewAgent)return;
 const previous=previewAgent;previewAgent=next;
 // Invalidate in-flight fetches immediately; never apply an old scope after leaving.
 syncEpoch++;syncController?.abort();syncController=null;refreshTask=null;syncBase=null;if(connected)retryAt=0;disarmSyncIndicator();
 if(previous)refreshMessageLog(previous);
 if(next)refreshMessageLog(next);
 if($('#history-dialog').open)renderHistory();
 if(!previewRefreshQueued){previewRefreshQueued=true;queueMicrotask(()=>{previewRefreshQueued=false;if(connected&&!document.hidden)void refresh(true);});}
}
function selectAgent(id){selectedAgent=id;syncSelection();}
// Tell the village that a human is looking at this Agent, so quick replies need no phone notification.
// Leaving (hidden, blur, dialog, another Agent, page exit) is reported at once, so a human who
// sends and walks away is notified; a lost leave report still expires on the server.
// Reports carry this page's id and an increasing seq, so the server ignores one that arrives late.
let presenceAgent=null,presenceAt=0,presenceSeq=0;
const presenceClient=(crypto.randomUUID?.()||String(Math.random()).slice(2)+String(Date.now())).replace(/[^\w-]/g,'').slice(0,64);
const presenceRequest=(id,viewing)=>fetch('/api/direct/human/agents/'+id+'/presence',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-Village-Human-UI':'1'},body:JSON.stringify({viewing,client:presenceClient,seq:++presenceSeq})});
function reportPresence(){
 if(!state?.capabilities?.presence||!activeView())return;
 const id=selectedAgent;if(id===presenceAgent&&Date.now()-presenceAt<15000)return;
 if(presenceAgent&&presenceAgent!==id)reportLeave();
 presenceAgent=id;presenceAt=Date.now();presenceRequest(id,true).then(r=>{if(!r.ok)presenceAt=0;},()=>{presenceAt=0;});
}
function reportLeave(){
 if(!presenceAgent)return;
 const id=presenceAgent;presenceAgent=null;presenceAt=0;presenceRequest(id,false).catch(()=>{});
}
setInterval(reportPresence,15000);
window.addEventListener('pagehide',()=>{reportLeave();syncPreviewSelection(true);});
async function acknowledgeSelection(){
 if(!activeView())return;
 const id=selectedAgent,review=state.reviews?.[id];
 if((!review?.unreviewed&&!review?.attention)||viewing.has(id))return;
 viewing.add(id);
 try{
  const result=await api('/agents/'+id+'/view',{revision:review.revision});
  // Never let an old response overwrite a newer completion snapshot.
  if(state.reviews?.[id]?.revision===result.revision){state.reviews[id]=result;renderBoard();}
 }catch(error){if(error.status===409)void refresh();else $('#error').textContent='確認状態を保存できません: '+error.message;}
 finally{viewing.delete(id);}
}
$('#agents').addEventListener('pointerdown',e=>{const card=e.target.closest('.agent-panel');if(card)selectAgent(card.id.slice(6));});
$('#agents').addEventListener('focusin',e=>{const card=e.target.closest('.agent-panel');if(card)selectAgent(card.id.slice(6));});
// Modal history is also an explicitly chosen Agent window, not a bulk read.
$('#history-content').tabIndex=0;
$('#history-content').addEventListener('pointerdown',()=>selectAgent($('#history-agent').value));
$('#history-content').addEventListener('focusin',()=>selectAgent($('#history-agent').value));
window.addEventListener('focus',syncSelection);window.addEventListener('blur',syncSelection);
document.addEventListener('visibilitychange',syncSelection);
document.addEventListener('focusin',syncSelection);
document.addEventListener('close',e=>{if(e.target.matches('dialog'))syncSelection();},true);
document.addEventListener('report-viewer-close',e=>{
 e.preventDefault();syncSelection();
 const id=selectedAgent,target=e.detail.restoreFocus();
 // Restore again only if the user has not moved focus while the new preview arrives.
 void refresh(true).then(()=>{if(selectedAgent===id&&(document.activeElement===target||target&&!target.isConnected&&document.activeElement===document.body)&&!document.querySelector('dialog[open]'))e.detail.restoreFocus();});
});

function layoutBoard(){
 const board=$('#agents'),count=[...cards.values()].filter(c=>!c.hidden).length;if(!count)return;
 const layout=zoomId?{cols:1,rows:1,rowHeight:board.clientHeight}:boardLayout(count,board.clientWidth,board.clientHeight);
 board.style.setProperty('--cols',layout.cols);board.style.setProperty('--rows',layout.rows);board.style.setProperty('--row-height',`${Math.max(1,layout.rowHeight)}px`);
}
function choosePlace(id,page){
 capturePositions();pageMemory.set(pageKey(selectedPlace),selectedPage);rememberNavigation();
 if(id!=='all')sidebarMode=isProject(id)?'projects':'places';
 if(isProject(id)&&(state.projects||[]).find(p=>p.id===id.slice(8))?.suspended)$('#suspended-projects').open=true;
 selectedPlace=id;selectedAgent='';selectedPage=page??pageMemory.get(pageKey(id))??0;zoomId='';projectOpening=true;boardScroll=0;$('#agents').scrollTop=0;renderBoard();
}
$('#sidebar-mode').onclick=e=>{
 const mode=e.target.closest('[data-mode]')?.dataset.mode;if(!mode||mode===sidebarMode)return;
 capturePositions();pageMemory.set(pageKey(selectedPlace),selectedPage);rememberNavigation();sidebarMode=mode;
 const choice=navigation[mode];selectedPlace=choice.id;selectedPage=choice.page;selectedAgent='';zoomId='';projectOpening=true;boardScroll=0;$('#agents').scrollTop=0;renderBoard();void refresh(true);
};
$('#previous-page').onclick=()=>{choosePlace('all',selectedPage-1);void refresh(true);};
$('#next-page').onclick=()=>{choosePlace('all',selectedPage+1);void refresh(true);};
function toggleZoom(id){
 capturePositions();const restore=zoomId===id;
 if(!zoomId)boardScroll=$('#agents').scrollTop;
 zoomId=restore?'':id;renderBoard();$('#agents').scrollTop=restore?boardScroll:0;
 cards.get(id)?.querySelector('[data-zoom]')?.focus({preventScroll:true});
}
new ResizeObserver(()=>layoutBoard()).observe($('#agents'));
function initialAgentFocus(){
 if(!/^#agent-[0-9a-f-]{36}$/.test(location.hash))return '';
 const id=location.hash.slice(7),a=state.agents.find(a=>a.id===id);
 if(!a||a.state==='terminated')return '';
 // No DOM or scroll position exists yet. Select before the first render, so
 // focusAgent does not parse and lay out the same complete thread a second time.
 if(!filtered().some(x=>x.id===id)){
  selectedPlace=isSuspended(state.projects||[],a)?'project:'+a.projectId:'all';
  if(isProject(selectedPlace))sidebarMode='projects';
 }
 selectedPage=Math.max(0,Math.floor(filtered().findIndex(a=>a.id===id)/PAGE_SIZE));
 zoomId=id;projectOpening=false;focusedHash=location.hash;
 if(isProject(selectedPlace)&&(state.projects||[]).find(p=>p.id===selectedPlace.slice(8))?.suspended)$('#suspended-projects').open=true;
 return id;
}
function focusAgent(){
 if(location.hash!==focusedHash&&/^#project-[0-9a-f-]{36}$/.test(location.hash)&&state){const id=location.hash.slice(9);if((state.projects||[]).some(p=>p.id===id)){focusedHash=location.hash;choosePlace('project:'+id);}return;}

 if(location.hash===focusedHash||!/^#agent-[0-9a-f-]{36}$/.test(location.hash)||!state)return;
 const id=location.hash.slice(7),a=state.agents.find(a=>a.id===id);if(!a)return;focusedHash=location.hash;
 if(a.state==='terminated'){renderHistory();$('#history-agent').value=id;renderHistory();$('#history-dialog').showModal();return;}
 if(!filtered().some(x=>x.id===id))choosePlace(isSuspended(state.projects||[],a)?'project:'+a.projectId:'all');
 selectedPage=Math.max(0,Math.floor(filtered().findIndex(a=>a.id===id)/PAGE_SIZE));
 if(zoomId!==id)toggleZoom(id);cards.get(id)?.focus({preventScroll:true});
}
window.addEventListener('hashchange',()=>{focusedHash='';focusAgent();void refresh(true);});
const sidebarOrder=bindSidebarOrder($('#places'),{activate:handle=>{const b=handle.closest('[data-place]');choosePlace(b.dataset.place,Number(b.dataset.page));void refresh(true);},save:input=>api('/reorder',input),changed:()=>{void refresh(true);},error:e=>{$('#error').textContent='並び替えを保存できません: '+e.message;}});
$('#places').onclick=e=>{const add=e.target.closest('[data-add]'),place=e.target.closest('[data-place]');if(add)openManagement(add.dataset.add);else if(place){choosePlace(place.dataset.place,place.dataset.place==='all'?undefined:Number(place.dataset.page));void refresh(true);}};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&zoomId&&!document.querySelector('dialog[open]')){toggleZoom(zoomId);void refresh(true);}});
let launcherProjectId=null,placeActionTarget=null;
// Retired browser-only preference must no longer hide registered workshops.
try{localStorage.removeItem('village-hidden-workshops');}catch{}
function defaultAgentName(){const f=$('#agent-form'),p=state.projects.find(p=>p.id===f.elements.projectId.value);return f.elements.location.value==='mayor'?'秘書'+(p?'（'+p.name+'）':''):'Agent';}
function updateAgentDefault(){const f=$('#agent-form');if(!f.elements.name.value||f.elements.name.value===f.dataset.defaultName){f.elements.name.value=defaultAgentName();f.dataset.defaultName=f.elements.name.value;}}
function notifySaved(text){$('#operation-status').textContent=text;}
function openPlaceActions(id){placeActionTarget=id;const w=state.workshops.find(w=>w.id===id);$('#place-actions-title').textContent=w?.name||'秘書の実行場所';$('#place-actions-detail').textContent=w?(w.connectionType==='local'?'ローカル':w.sshHost)+' · '+w.workplaces.join('、'):'ローカルの登録済み工房を使います。';$('#place-edit').hidden=!w;$('#place-actions-dialog').showModal();}
$('#place-add-agent').onclick=()=>{$('#place-actions-dialog').close();openLauncher(placeActionTarget);};
$('#place-edit').onclick=()=>{$('#place-actions-dialog').close();$('#settings-dialog').showModal();$('#workshops [data-edit="'+placeActionTarget+'"]').click();};
$('#create-project').onclick=()=>openProjects();

function openLauncher(place=selectedPlace,projectId=null){
 launcherProjectId=projectId;
 const f=$('#agent-form'),w=place==='mayor'?state.workshops.find(w=>w.connectionType==='local'):state.workshops.find(w=>w.id===place)||state.workshops[0];
 if(!w){if(place==='mayor')openSecretarySetup();else $('#settings-dialog').showModal();return;}
 f.elements.location.value=place==='mayor'?'mayor':'workshop';options(f.elements.workshopId,state.workshops);f.elements.workshopId.value=w.id;places();
 f.elements.name.value='';
 if(projectId)options(f.elements.projectId,(state.projects||[]).filter(p=>p.id===projectId));else projectOptions(f.elements.projectId);f.elements.projectId.disabled=!!projectId;f.elements.projectId.value=projectId||(isProject(manageScope)?manageScope.slice(8):isProject(place)?place.slice(8):'');
 updateAgentDefault();$('#agent-dialog').showModal();f.elements.provider.focus();
}
let manageScope='all',metadataId='',metadataRevision=0,projectRevision=0;
let secretarySetup=false;
function prepareSecretaryForm(){
 const f=$('#workshop-form');f.reset();f.elements.connectionType.value='local';f.elements.name.value='村長PC';
 $('#workshop-title').textContent='秘書の実行環境を登録';$('#secretary-setup-help').hidden=false;connectionFields();
}
function openSecretarySetup(){
 secretarySetup=true;prepareSecretaryForm();
 $('#settings-dialog').showModal();$('#workshop-form').elements.baseUrl.focus();
}
$('#settings-dialog').addEventListener('close',()=>{if(secretarySetup){$('#workshop-form').reset();$('#workshop-title').textContent='工房を登録';connectionFields();}secretarySetup=false;$('#secretary-setup-help').hidden=true;});
function openManagement(scope=selectedPlace){manageScope=scope;if(isProject(scope))openProjectActions(scope.slice(8));else openPlaceActions(scope);}
const openSettings=initDisplaySettings($('#manage'),$('#manage-dialog'));
$('#manage').addEventListener('click',()=>{manageScope=selectedPlace;});
window.addEventListener('display-change',()=>{if(state)render();});
$('#manual-add').onclick=()=>{$('#manage-dialog').close();openLauncher(manageScope);};
$('#start-secretary').onclick=()=>{manageScope=selectedPlace;openLauncher('mayor');};
function openMetadata(id){
 const a=state.agents.find(a=>a.id===id);metadataId=id;metadataRevision=a.metadataRevision||0;
 const f=$('#metadata-form');f.elements.name.value=a.name;projectOptions(f.elements.projectId);f.elements.projectId.value=a.projectId||'';
 $('#manage-requests').dataset.requestComposition=id;
 $('#metadata-id').textContent=a.name+' · '+a.id;$('#stop-form').reset();$('#stop-form button').disabled=!a.tabId;
 $('#management-end-form').reset();$('#management-end-submit').disabled=true;$('#management-end-impact').textContent='';$('#management-end-result').textContent='';managementPlan=null;
 $('#agent-delete-form').reset();$('#agent-delete-form').hidden=false;delete $('#agent-delete-form').dataset.attempted;$('#agent-delete-result').textContent='';
 $('#metadata-dialog .dialog-error').textContent='';$('#metadata-dialog').showModal();
}
$('#metadata-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;action(f,async()=>{await api('/agents/'+metadataId,{revision:metadataRevision,name:f.elements.name.value,projectId:f.elements.projectId.value||null},'PUT');$('#metadata-dialog').close();});};
$('#stop-form').onsubmit=e=>{e.preventDefault();action(e.currentTarget,async()=>{await api('/agents/'+metadataId+'/stop',{});$('#metadata-dialog').close();});};
$('#agent-delete-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;action(f,async()=>{
 if(f.dataset.attempted)throw Error('受付結果を確認してください。削除は再送していません。');
 const a=state.agents.find(a=>a.id===metadataId),input=a?.deletion?{operationId:a.deletion.operationId,revision:a.deletion.revision}:{operationId:newRequestId(),revision:metadataRevision};
 f.dataset.attempted='true';
 let result;try{result=await api('/agents/'+metadataId+'/delete',input);}catch(error){if(error.status&&error.status<500)delete f.dataset.attempted;throw error;}
 $('#agent-delete-result').textContent=result.stopResult?.status==='confirmed'?'登録削除と所有プロセスの停止を確認しました。履歴は保持しています。':'登録を削除しました。停止は未確認で、外部プロセスが残っている可能性があります。'+(result.stopResult?.reason||'');
 f.hidden=true;
 });};
let managementPlan=null;
const managementAttemptKey=id=>'village-management-end:'+id;
async function managementCall(argv){
 const response=await fetch('/api/village',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({argv}),signal:AbortSignal.timeout(30000)});
 const value=await response.json();if(!response.ok||!value.ok)throw Error(value.error||'管理終了結果を確認できません。保存結果を照会してください。');return value.result;
}
$('#management-end-plan').onclick=()=>action($('#management-end-form'),async()=>{
 if(sessionStorage.getItem(managementAttemptKey(metadataId)))throw Error('前の操作を先に保存結果から照会してください。再送していません。');
 const id=metadataId,plan=await managementCall(['agents','unregister-plan',id]);if(metadataId!==id)return;
 managementPlan=plan;$('#management-end-impact').textContent=managementEndText(plan);$('#management-end-submit').disabled=!plan.canRetire;
});
$('#management-end-form').onsubmit=e=>{e.preventDefault();action(e.currentTarget,async()=>{
 const id=metadataId;if(managementPlan?.agentId!==id)throw Error('先に対象の影響を確認してください。');
 const input=managementEndInput(managementPlan,newRequestId());$('#management-end-submit').disabled=true;
 const receipt=await managementEndExecute(managementCall,id,input,{attempted:!!sessionStorage.getItem(managementAttemptKey(id)),recordAttempt:x=>sessionStorage.setItem(managementAttemptKey(id),JSON.stringify(x))});
 $('#management-end-result').textContent='村側の管理終了を保存しました。仕事は成功ではなく打ち切りです。外部停止は未確認・プロセス残存可能性あり。操作ID: '+receipt.operationId;
 });};
$('#management-end-receipt').onclick=()=>action($('#management-end-form'),async()=>{
 const input=JSON.parse(sessionStorage.getItem(managementAttemptKey(metadataId))||'null');
 const result=await managementEndReceipt(managementCall,metadataId,input);
 $('#management-end-result').textContent=result.matched?'保存済み管理終了を確認しました。外部停止は未確認。操作ID: '+result.receipt.operationId:'この操作IDの保存結果は確認できません。自動再送しません。CLI agents deletionで照合してください。';
});
function openProjects(){
 const f=$('#project-form');options(f.elements.id,[{id:'',name:'新規作成'},...orderedProjects(state.projects||[]).map(p=>({...p,name:p.name+(p.suspended?'（休止中）':'')}))]);f.elements.id.value='';f.elements.name.value='';projectRevision=0;$('#delete-project').disabled=true;delete f.dataset.requestId;$('#projects-dialog').showModal();
}
$('#project-form [name=id]').onchange=()=>{const f=$('#project-form'),p=(state.projects||[]).find(p=>p.id===f.elements.id.value);f.elements.name.value=p?.name||'';projectRevision=p?.revision||0;$('#delete-project').disabled=!p;delete f.dataset.requestId;};
function selectSavedProject(saved){if(!state.projects.some(p=>p.id===saved.id))state.projects.push(saved);const f=$('#project-form');options(f.elements.id,[{id:'',name:'新規作成'},...orderedProjects(state.projects||[])]);f.elements.id.value=saved.id;f.elements.name.value=saved.name;projectRevision=saved.revision;$('#delete-project').disabled=false;delete f.dataset.requestId;}
$('#project-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;f.dataset.requestId ||= newRequestId();action(f,async()=>{const id=f.elements.id.value;let saved;try{saved=await api('/projects'+(id?'/'+id:''),{name:f.elements.name.value,revision:projectRevision,requestId:f.dataset.requestId,...(!id?{workspaceMode:'project'}:{})},id?'PUT':'POST');}catch(error){await refresh(true);const partial=state.projects.find(p=>p.id===error.result?.id||p.id===error.result?.result?.id);if(partial)selectSavedProject(partial);throw error;}await refresh(true);selectSavedProject(saved);if(saved.workspaceError)throw Error('Projectは保存されましたがWorkspaceの準備は未完了です: '+saved.workspaceError);if(saved.workspaceBindings?.some(b=>b.nameError))throw Error('Project名は保存されましたがWorkspace名の同期は未完了です');notifySaved(saved.name+'：Projectを保存しました。秘書と工房Agentを追加し、リーダーを保存すると仕事を始められます。');$('#projects-dialog').close();choosePlace('project:'+saved.id,0);});};
let projectDeletePlan=null,projectDeleteInput=null;
function renderProjectDeletion(result){
 const remaining=result?.remaining||[];
 $('#project-delete-status').textContent=result?(result.status==='deleted'?'Projectの削除を確認しました。':`削除は未完了です。残り ${remaining.length} 人。${result.workspaceError||''} Workspaceの削除確認を含めて未完了です。`):'';
 $('#project-delete-members').replaceChildren(...projectDeletePlan.members.map(m=>{const li=document.createElement('li'),pending=remaining.find(r=>r.id===m.id);li.textContent=m.name+' · '+m.id+' — '+(result?(pending?pending.error:'終了確認済み'):(labels[m.state]||m.state));return li;}));
 $('#confirm-project-delete').textContent=result?'残りを再試行':'削除';
 $('#project-delete-dialog [data-close]').textContent=result?'閉じる':'キャンセル';
}
let deletePlanGeneration=0;
async function openProjectDeletion(id,source){
 const generation=++deletePlanGeneration;
 const plan=await api('/projects/'+id+'/delete-plan',null,'GET');
 if(!source.open||generation!==deletePlanGeneration)return;
 projectDeletePlan=plan;$('#project-delete-confirm-name').value='';
 projectDeleteInput={operationId:plan.deletion?.operationId||newRequestId(),revision:plan.revision,members:plan.members.map(m=>({id:m.id,revision:m.revision}))};
 $('#project-delete-name').textContent='プロジェクト：'+plan.name+(plan.workspaceBindings?.length?' — '+plan.workspaceBindings.length+'か所のWorkspaceと管理端末を削除します。履歴・作業ファイルは保持します。':'');
 renderProjectDeletion(plan.deletion);source.close();$('#project-delete-dialog').showModal();$('#confirm-project-delete').disabled=true;
}
for(const id of ['projects-dialog','project-actions-dialog'])$('#'+id).addEventListener('close',()=>{deletePlanGeneration++;});
$('#delete-project').onclick=()=>action($('#projects-dialog'),()=>openProjectDeletion($('#project-form').elements.id.value,$('#projects-dialog')));
$('#project-delete-confirm-name').oninput=()=>{$('#confirm-project-delete').disabled=$('#project-delete-confirm-name').value!==projectDeletePlan?.name;};
$('#confirm-project-delete').onclick=()=>action($('#project-delete-dialog'),async()=>{
 $('#project-delete-status').textContent='所属Agentの終了を確認しています。画面を閉じても開始した削除は取り消されません。';$('#project-delete-dialog [data-close]').textContent='閉じる';
 if($('#project-delete-confirm-name').value!==projectDeletePlan?.name)throw Error('Project名が一致しません。削除していません。');
 let result;try{result=await api('/projects/'+projectDeletePlan.projectId+'/delete',projectDeleteInput);}catch(e){if(e.result?.status!=='partial')throw e;result=e.result;}renderProjectDeletion(result);
 if(result.status==='deleted')$('#project-delete-dialog').close();
});
for(const b of document.querySelectorAll('[data-open]'))b.onclick=()=>{if(b.closest('#manage-dialog'))$('#manage-dialog').close();if(b.dataset.open==='projects-dialog')openProjects();else $('#'+b.dataset.open).showModal();if(b.dataset.open==='history-dialog')void refresh(true);};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();
$('#history-agent').onchange=()=>{renderHistory();selectAgent($('#history-agent').value);void refresh(true);};
async function api(path,body,method='POST',signal){
 if(path.endsWith('/runs')&&body?.steerTarget&&!state?.capabilities?.steering)throw Error('実行中の補足にはサーバー更新が必要です。');
 if(path.endsWith('/runs')&&body?.attachments?.length&&!state?.capabilities?.attachments)throw Error('添付にはサーバー更新の反映が必要です。');
 if(path.endsWith('/runs')&&body?.travelContexts?.length&&!state?.capabilities?.travelContexts)throw Error('出張先の送信にはサーバー更新の反映が必要です。下書きは保持しています。');
 if(method==='GET')return readJSON('/api/direct'+path,{signal,onProgress:bytes=>{if(!signal?.aborted&&path.startsWith('?view=workspace')&&syncIndicatorDue)$('#connection').textContent='同期中 · '+Math.ceil(bytes/1024)+' KB受信';}});
 const response=await fetch('/api/direct'+path,{method,signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json',...(path.startsWith('/human/')?{'X-Village-Human-UI':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const value=await response.json();if(!response.ok)throw Object.assign(Error(value.error||'操作に失敗しました'),{status:response.status,result:value});return value;
}
async function action(form,fn){const buttons=[...form.querySelectorAll('button')],card=form.closest('.agent-panel');if(card)card.dataset.pending='true';if(form.matches('[data-send]')){form.dataset.sending='true';const send=form.querySelector('[type=submit]');send.innerHTML=actionSVG('send');send.setAttribute('aria-busy','true');send.setAttribute('aria-label','送信中…');send.title='送信中…';}buttons.forEach(b=>b.disabled=true);$('#error').textContent='';$('#operation-status').textContent='';document.querySelectorAll('.dialog-error').forEach(el=>el.textContent='');try{await fn();await refresh(true);}catch(e){const target=document.querySelector('dialog[open] .dialog-error')||$('#error');target.textContent=e.message;}finally{delete form.dataset.sending;if(card)card.dataset.pending='false';buttons.forEach(b=>b.disabled=false);if(form.id==='management-end-form')$('#management-end-submit').disabled=!managementPlan?.canRetire||!!sessionStorage.getItem(managementAttemptKey(metadataId));if(state)renderBoard();}}
function places(){const w=state?.workshops.find(w=>w.id===$('#agent-form [name=workshopId]').value);options($('#agent-form [name=cwd]'),(w?.workplaces||[]).map(p=>({id:p,name:p})));}
function recoveryListHTML(recovery){
 if(!recovery.length)return '';
 return '<section class="agent-recovery" aria-label="確認が必要な依頼"><h3>確認が必要な依頼</h3>'+recovery.map(q=>`<article><strong>${esc(q.agentName)} · ${esc((q.instruction||'依頼').slice(0,100))}</strong><p>要確認: ${esc(q.reason)}</p>${q.quarantined?'<p>自動処理を停止しています。保存記録の参照を修復して再起動してください。</p>':`${q.canRetry?`<button data-recovery-retry="${esc(q.id)}">再試行</button>`:'<button disabled>再試行</button><p>実行中、または再試行先がありません。</p>'}<button data-recovery-complete="${esc(q.id)}">完了扱い</button><button data-recovery-cancel="${esc(q.id)}">取り下げ</button>`}</article>`).join('')+'</section>';
}
function agentRecoveryHTML(id){return recoveryListHTML((state.recoveryRequests||[]).filter(q=>q.agentId===id));}
document.addEventListener('click',async e=>{
  const button=e.target.closest('[data-recovery-retry],[data-recovery-cancel],[data-recovery-complete]');if(!button)return;
  const id=button.dataset.recoveryRetry||button.dataset.recoveryCancel||button.dataset.recoveryComplete,q=(state.recoveryRequests||[]).find(q=>q.id===id);
  if(!q||!confirm(button.dataset.recoveryRetry?'既存変更・外部操作・子結果を確認してから再試行しますか？':button.dataset.recoveryComplete?'成果を確認して完了扱いにしますか？':'依頼をキャンセルしますか？ 実行中のAgentは停止しません。'))return;
  await action(button.closest('article'),async()=>{
   const full=await api('/requests/get',{humanRequestId:id});
   if(button.dataset.recoveryComplete)await api('/human/requests/complete',{humanRequestId:id,revision:full.revision});
   else if(button.dataset.recoveryCancel)await api('/human/requests/cancel',{humanRequestId:id,revision:full.revision});
   else await api(q.state==='completed'?'/human/requests/resume':'/human/requests/retry',{humanRequestId:id,workId:q.workId,revision:full.revision,operationId:newRequestId(),instruction:'実行結果を人間が確認した後の復旧です。既存変更・外部操作・子作業を確認し、未完了部分だけ進めてください。重複操作・再委任を避けてください。\n元の依頼:\n'+(full.instruction||'').slice(0,12000)});
  });
});
function render(){
 if(!$('#terminal-links-form').dataset.edited)$('#terminal-links-form').elements.mode.value=state.terminalLinkSettings?.mode||'ip';

 $('#workshops').innerHTML=state.workshops.map(w=>`<div class="workshop"><strong>${esc(w.name)}</strong><div class="meta">${w.connectionType==='local'?'ローカル（村長PC）':'SSH · '+esc(w.sshHost)}</div><button class="secondary" data-edit="${esc(w.id)}">編集</button></div>`).join('')||'<p>工房を登録してください。</p>';
 options($('#agent-form [name=workshopId]'),state.workshops);if(!$('#agent-dialog').open)projectOptions($('#agent-form [name=projectId]'));places();
 renderBoard();
}
const syncClient=newRequestId();let syncBase=null,retryAt=0,syncFailures=0,syncEpoch=0,syncController=null;
// Keep recent successful syncs visually stable; initial/stale loads show progress.
let syncIndicatorTimer=null,syncIndicatorDue=false,lastSyncSucceededAt=null;
function armSyncIndicator(){
 syncIndicatorDue=false;
 const reveal=()=>{syncIndicatorDue=true;connectionStatus($('#connection'),state?'同期中…':'同期中 · 履歴を読み込んでいます…');};
 const remaining=lastSyncSucceededAt===null?0:Math.max(0,10000-(Date.now()-lastSyncSucceededAt));
 if(remaining===0)reveal();else syncIndicatorTimer=setTimeout(reveal,remaining);
}
function disarmSyncIndicator(){clearTimeout(syncIndicatorTimer);syncIndicatorTimer=null;syncIndicatorDue=false;}
async function fetchWorkspace(signal){
 const path='?view=workspace&sync=1&bodies=lazy&client='+syncClient+'&ranges='+encodeURIComponent(JSON.stringify(historyRanges))+'&focus='+encodeURIComponent(JSON.stringify([...focusIds]))+'&preview='+encodeURIComponent(previewAgent);
 const base=syncBase;
 const result=await api(path+(base?'&since='+encodeURIComponent(base.cursor):''),null,'GET',signal);
 signal.throwIfAborted();
 if(!result.protocol){syncBase=null;return result;}
 let next;
 try{next=acceptWorkspace(base,result);}
 catch{const full=await api(path,null,'GET',signal);signal.throwIfAborted();next=acceptWorkspace(null,full);}
 syncBase=next;return next.state;
}
function restartSync(){
 syncEpoch++;syncController?.abort();syncController=null;refreshTask=null;
 syncBase=null;retryAt=0;disarmSyncIndicator();
 void refresh(true);
}
function browserOffline(){
 syncEpoch++;syncController?.abort();syncController=null;refreshTask=null;connected=false;retryAt=0;disarmSyncIndicator();
 if(state)renderBoard();
 connectionStatus($('#connection'),'このブラウザはオフラインです。表示は保存済みの情報です。接続が戻ると再確認します。');
}
async function refresh(force=false){
 if(navigator.onLine===false){browserOffline();return false;}
 const epoch=syncEpoch;
 if(refreshTask){const result=await refreshTask;if(epoch!==syncEpoch)return false;if(force&&result)return refresh(true);return result;}
 if(Date.now()<retryAt)return false;
 armSyncIndicator();
 const requestedFocus=focusKey(),controller=new AbortController();syncController=controller;
 const task=(async()=>{try{const next=await fetchWorkspace(controller.signal);if(epoch!==syncEpoch)return false;const initial=!state;state=next;const initialFocus=initial?initialAgentFocus():'';connected=true;retryAt=0;syncFailures=0;render();if(initialFocus)cards.get(initialFocus)?.focus({preventScroll:true});else focusAgent();lastSyncSucceededAt=Date.now();disarmSyncIndicator();connectionStatus($('#connection'),new Date().toLocaleTimeString(),{normal:true});return true;}catch(e){if(epoch!==syncEpoch)return false;connected=false;const delay=Math.min(30000,5000*2**Math.min(syncFailures++,3));retryAt=Date.now()+delay;if(state)renderBoard();disarmSyncIndicator();connectionStatus($('#connection'),'接続不明: '+(e.message==='Failed to fetch'?'通信できませんでした。':e.message)+'（'+delay/1000+'秒後に再試行）');return false;}})();
 refreshTask=task;
 let result;try{result=await task;}finally{if(epoch===syncEpoch&&refreshTask===task){refreshTask=null;syncController=null;}}
 // renderBoard() (inside render()/focusAgent()) may have widened focus past what we just asked for
 // (e.g. the very first summary-only reply reveals which agent should actually be shown) — go again.
 if(epoch===syncEpoch&&result&&focusKey()!==requestedFocus)void refresh(true);
 return result;
}
$('#agent-form [name=workshopId]').onchange=places;
$('#agent-form [name=location]').onchange=()=>{if($('#agent-form [name=location]').value==='mayor'){const w=state.workshops.find(w=>w.connectionType==='local');if(w){options($('#agent-form [name=workshopId]'),state.workshops);$('#agent-form [name=workshopId]').value=w.id;}}places();updateAgentDefault();};
$('#agent-form [name=projectId]').onchange=updateAgentDefault;
const patternEditor=workshopPatternEditor($('#workshop-form'));
function connectionFields(){const local=$('#workshop-form [name=connectionType]').value==='local';$('#ssh-host-field').hidden=local;$('#workshop-form [name=sshHost]').required=!local;}
$('#workshop-form [name=connectionType]').onchange=connectionFields;
$('#workshop-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;action(f,async()=>{const x=Object.fromEntries(new FormData(f));if(secretarySetup&&x.connectionType!=='local')throw Error('秘書にはローカル（村長PC）を選んでください。');await api('/workshops'+(x.id?'/'+x.id:''),{...x,iconPattern:patternEditor.value(),workplaces:x.workplaces.split('\n').map(s=>s.trim()).filter(Boolean)},x.id?'PUT':'POST');f.reset();connectionFields();$('#workshop-title').textContent='工房を登録';if(secretarySetup){await refresh(true);$('#settings-dialog').close();openLauncher('mayor');}});};
$('#reset-workshop').onclick=()=>{if(secretarySetup)prepareSecretaryForm();else{$('#workshop-form').reset();connectionFields();$('#workshop-title').textContent='工房を登録';}};
$('#workshops').onclick=e=>{const id=e.target.dataset.edit;if(!id)return;const w=state.workshops.find(w=>w.id===id);for(const key of ['id','name','connectionType','sshHost','baseUrl','workplaces'])$('#workshop-form').elements[key].value=key==='workplaces'?w[key].join('\n'):(w[key]??(key==='connectionType'?'ssh':''));patternEditor.set(w);connectionFields();$('#workshop-title').textContent='工房を編集';};
$('#agent-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;f.dataset.requestId ||= newRequestId();action(f,async()=>{let a;try{const workshop=state.workshops.find(w=>w.id===f.elements.workshopId.value);a=await api('/agents',{...Object.fromEntries(new FormData(f)),workshopUpdatedAt:workshop?.updatedAt,...(launcherProjectId?{projectId:launcherProjectId}:{}),requestId:f.dataset.requestId});}catch(error){if(error.status&&error.status<500&&!error.result?.id)delete f.dataset.requestId;throw error;}delete f.dataset.requestId;$('#agent-dialog').close();await refresh(true);if(a.id){const scope=a.projectId?'project:'+a.projectId:placeId(a);choosePlace(scope,Math.floor(scopeAgents(scope).findIndex(x=>x.id===a.id)/PAGE_SIZE));void refresh(true);cards.get(a.id)?.scrollIntoView({block:'nearest'});}});};
const confirmDirectSend=directSendConfirmation(),confirmingSends=new Set();
$('#agents').onsubmit=async e=>{
 e.preventDefault();if(navigator.onLine===false){browserOffline();return;}const f=e.target,id=f.dataset.send;if(!id||confirmingSends.has(id)||pending.has(id)||f.querySelector('[type=submit]').disabled||(!f.elements.instruction.value.trim()&&!fileEditors.get(id).count))return;
 if(travelEditors.get(id).value.length&&!state.capabilities?.travelContexts){$('#error').textContent='出張先の送信にはサーバー更新の反映が必要です。下書きは保持しています。';return;}
 const before=state.agents.find(a=>a.id===id);
 if(!before)return;
 const destinationSignature=a=>JSON.stringify(a&&[a.id,a.name,a.location,a.role,a.projectId,selectedPlace,zoomId,f.elements.requestTarget?.value]);
 const signature=destinationSignature(before);
 const destinationUnchanged=()=>f.isConnected&&!f.closest('.agent-panel').hidden&&signature===destinationSignature(state.agents.find(a=>a.id===id));
 if(before.location!=='mayor'){
  confirmingSends.add(id);
  let confirmed;try{confirmed=await confirmDirectSend(before.name||'Agent');}finally{confirmingSends.delete(id);}
  if(!confirmed)return;
  if(!destinationUnchanged()||pending.has(id)||f.querySelector('[type=submit]').disabled){$('#error').textContent='送信先または画面が変わりました。内容を確認してもう一度送信してください。';return;}
 }
 const requestTarget=f.elements.requestTarget?.value;
 const conversation=!requestTarget&&state.capabilities?.secretaryConversations&&state.agents.some(a=>a.id===id&&a.location==='mayor'&&a.projectId);
 const target=state.agents.find(a=>a.id===id),steerTarget=!state.capabilities?.requestInbox&&target?.canSteer?structuredClone(target.steerTarget):null;
 if(legacyScope(id)){$('#error').textContent='以前の宛先指定を確認してください。送信していません。';return;}
 const receipt={...(conversation?{mode:'conversation'}:{}),...(requestTarget?{requestTarget}:{}),...(steerTarget?{steerTarget}:{}),instruction:f.elements.instruction.value,attachments:[],travelContexts:structuredClone(travelEditors.get(id).value),requestId:newRequestId()};
 const message={...receipt,createdAt:new Date().toISOString(),draftVersion:draftVersions.get(id)||0,files:fileEditors.get(id).summaries,mode:requestTarget||steerTarget?'steering':!target?.canSend?'queue':'direct',stage:fileEditors.get(id).count?'uploading':'preparing'};
 outbox.set(id,message);storeDrafts();scrolls.get(id).latest();
 action(f,async()=>{
  fileEditors.get(id).lock(true);travelEditors.get(id).lock(true);refreshMessageLog(id);
  try{
   receipt.attachments=await fileEditors.get(id).upload();
   if(!destinationUnchanged())throw Error('送信先または画面が変わりました。未送信の下書きを確認してください。');
   if(navigator.onLine===false){browserOffline();throw Error('オフラインのため入力は送信していません。下書きは保持しています。');}
  }catch(error){message.stage='failed';message.error=error.message;storeDrafts();throw error;}
  if(conversation)inputTiming.begin(id,receipt.requestId);
  pending.set(id,receipt);message.stage='posting';storeDrafts();refreshMessageLog(id);
  try{
   if(receipt.requestTarget){const [humanRequestId,workId]=receipt.requestTarget.split(':');await api('/human/requests/supplement',{humanRequestId,workId,operationId:receipt.requestId,instruction:receipt.instruction,attachments:receipt.attachments,travelContexts:receipt.travelContexts});clearSubmittedDraft(id,receipt,message);pending.delete(id);outbox.delete(id);storeDrafts();await refresh(true);return;}
   const r=await api('/agents/'+id+'/runs',receipt);
   if(conversation)inputTiming.event(receipt.requestId,'http-response-observed');
   // Poll may have reconciled this request before the POST response arrived.
   if(pending.get(id)?.requestId===receipt.requestId){
    if(!deliveryUnconfirmed(r))clearSubmittedDraft(id,receipt,message);
    message.stage=deliveryUnconfirmed(r)?'unknown':'syncing';
    storeDrafts();refreshMessageLog(id);
   }
  }catch(error){
   if(pending.get(id)?.requestId===receipt.requestId){
    if(error.status&&error.status<500){pending.delete(id);message.stage='failed';message.error=error.message;}
    else message.stage='unknown';
    storeDrafts();
   }
   throw error;
  }
 });
};
$('#agents').onclick=e=>{
 const queued=e.target.closest('[data-cancel-queued]');if(queued){
  const r=state.runs.find(r=>r.id===queued.dataset.cancelQueued&&r.agentId===queued.dataset.queueAgent);if(!r)return;
  action(queued.closest('article'),async()=>{await api('/human/requests/cancel-queued',{humanRequestId:r.humanRequestId,agentId:r.agentId,runId:r.id});});return;
 }

 const retry=e.target.closest('[data-retry-run]'),cancel=e.target.closest('[data-cancel-request]'),complete=e.target.closest('[data-complete-request]');
 if(retry||cancel||complete){
  const r=retry&&state.runs.find(r=>r.id===retry.dataset.retryRun),q=state.requests.find(q=>q.id===(r?.humanRequestId||cancel?.dataset.cancelRequest||complete?.dataset.completeRequest));
  if(!q||!confirm(retry?r.phase==='report'?'元作業を再実行せず、報告だけを作り直しますか？':'既存変更・PR・委任結果を確認し、未完了部分だけ再開しますか？':complete?'成果を確認して完了扱いにしますか？':'この依頼全体を取り下げますか？ 実行中のAgentは停止しません。'))return;
  action((retry||cancel||complete).closest('article'),async()=>{
   if(complete)await api('/human/requests/complete',{humanRequestId:q.id,revision:q.revision});
   else if(cancel)await api('/human/requests/cancel',{humanRequestId:q.id,revision:q.revision});
   else {const full=await api('/requests/get',{humanRequestId:q.id});await api(r.state==='completed'?'/human/requests/resume':'/human/requests/retry',{humanRequestId:q.id,workId:r.workId,revision:full.revision,operationId:newRequestId(),instruction:'失敗・中断からの復旧です。既存変更・PR・外部操作・requests get/resultsの子作業を確認し、未完了部分だけ進めてください。子作業の再委任や二重操作を避け、モデルは変更しないでください。委任ありのまとめ役だけfinishで申告してください。\n元の指示（全文はrequests getで確認）:\n'+(full.instruction||'').slice(0,12000)});}
  });return;
 }
 const reconcile=e.target.closest('[data-reconcile]');if(reconcile){if(navigator.onLine===false){browserOffline();return;}const id=reconcile.dataset.reconcile,receipt=pending.get(id);if(receipt?.scope){void refresh(true);return;}if(receipt)action(reconcile.closest('article'),async()=>{if(receipt.requestTarget){const [humanRequestId,workId]=receipt.requestTarget.split(':');await api('/human/requests/supplement',{humanRequestId,workId,operationId:receipt.requestId,instruction:receipt.instruction,attachments:receipt.attachments,travelContexts:receipt.travelContexts});}else await api('/agents/'+id+'/runs',receipt);await refresh();});return;}const remove=e.target.closest('[data-remove-scope]');if(remove){const id=remove.closest('form').dataset.send;if(pending.get(id)?.scope)return;scopeDrafts.delete(id);const m=outbox.get(id);if(m?.scope)outbox.delete(id);draftVersions.set(id,(draftVersions.get(id)||0)+1);storeDrafts();renderBoard();return;}const manage=e.target.closest('[data-manage-agent]'),zoom=e.target.closest('[data-zoom]');if(manage)openMetadata(manage.dataset.manageAgent);if(zoom){toggleZoom(zoom.dataset.zoom);void refresh(true);}};
void refresh();subscribeChanges(()=>refresh(true),{onDisconnect:()=>{if(navigator.onLine===false){browserOffline();return;}connected=false;connectionStatus($('#connection'),'変更通知に再接続しています');if(state)renderBoard();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)restartSync();});
window.addEventListener('pageshow',e=>{if(e.persisted)restartSync();});
window.addEventListener('offline',browserOffline);
window.addEventListener('online',()=>{if(!document.hidden)restartSync();});

function refreshMessageLog(id){
 const card=cards.get(id);if(!card||card.hidden)return;
 // Delivery feedback belongs to the message, not a second spinner beside the composer.
 const area=card.querySelector('.runs');scrolls.get(id).preserve(()=>updateReportHTML(area,runHTML(state.agents.find(a=>a.id===id))));loadOpenBodies(area);
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-load-history]');if(!button)return;
 const id=button.dataset.loadHistory,page=state.conversations?.[id];if(!page?.cursor||historyLoading.has(id))return;
 historyErrors.delete(id);historyLoading.add(id);button.disabled=true;button.textContent='読込中…';
 try{
  const older=await api('/agents/'+encodeURIComponent(id)+'/history?boundaryOnly=1&before='+encodeURIComponent(page.cursor),null,'GET');
  if(older.cursor){historyRanges[id]=older.cursor;capHistoryRanges();}
  if(!await refresh(true))throw Error('同期が中断しました。取得済みの会話は保持しています。');if($('#history-dialog').open)renderHistory();
 }catch(error){historyErrors.set(id,'履歴を取得できません。再試行できます: '+error.message);}
 finally{historyLoading.delete(id);renderBoard();if($('#history-dialog').open)renderHistory();}
});

function renderSuspended(){
 const projects=orderedProjects((state.projects||[]).filter(p=>p.suspended===true));
 const summary=$('#suspended-projects summary'),text=`休止中(${projects.length})`;if(summary.textContent!==text)summary.textContent=text;
 const html=projects.map(p=>{const members=scopeAgents('project:'+p.id);return Array.from({length:Math.max(1,Math.ceil(members.length/PAGE_SIZE))},(_,page)=>`<div class="place-row"><button data-place="project:${esc(p.id)}" data-page="${page}" ${selectedPlace==='project:'+p.id&&selectedPage===page?'aria-current="page"':''}><span>${esc(p.name)}${page?' ('+(page+1)+')':''}</span><span class="place-dots">${members.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(agentDot).join('')}</span></button><button data-add="project:${esc(p.id)}" aria-label="${esc(p.name)}の操作">…</button></div>`).join('');}).join('')||'<p>休止中のProjectはありません。</p>';
 const host=$('#suspended-list');if(host.innerHTML!==html){const active=document.activeElement?.dataset;host.innerHTML=html;if(active?.place||active?.add)[...host.querySelectorAll('button')].find(b=>b.dataset.place===active.place&&b.dataset.add===active.add&&b.dataset.page===active.page)?.focus({preventScroll:true});}
}
let projectActionTarget=null,projectMoveSaving=false;
function renderProjectOrder(){
 if(!$('#project-actions-dialog').open||!projectActionTarget)return;
 renderProjectMove();
 if(projectMemberOrder.busy())return;
 const members=scopeAgents('project:'+projectActionTarget.id),root=$('#project-agent-order');
 const html=members.map(a=>`<button type="button" data-agent-handle data-order-kind="agents" data-order-id="${esc(a.id)}" data-order-project="${esc(projectActionTarget.id)}" data-order-revision="${a.metadataRevision||0}" aria-label="${esc(a.name||'Agent')}を並べ替え" title="${esc(a.name||'Agent')}・ドラッグで並べ替え" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight">${agentDot(a)}</button>`).join('')||'<p>Agentはまだいません。</p>';
 // SVG serialization differs from its source; compare the last rendered source to preserve idle handles during preview sync.
 if(root.renderedHTML!==html){const focused=document.activeElement?.dataset.orderId;root.innerHTML=html;root.renderedHTML=html;[...root.querySelectorAll('button')].find(b=>b.dataset.orderId===focused)?.focus({preventScroll:true});}
}
const projectMemberOrder=bindSidebarOrder($('#project-agent-order'),{save:input=>api('/reorder',input),changed:()=>{void refresh(true);},error:e=>{$('#project-actions-dialog .dialog-error').textContent='並び替えを保存できません: '+e.message;}});
function openProjectActions(id){
 const p=(state.projects||[]).find(p=>p.id===id);if(!p)return;
 projectActionTarget={...p};
 $('#project-actions-title').textContent=p.name+' の操作';
 $('#project-rename-form').elements.name.value=p.name;$('#project-start-help').textContent=p.leaderAgentId?'リーダー設定済みです。秘書への依頼から仕事を始められます。':'始め方：このProjectに秘書と工房Agentを追加 → 工房Agentをリーダーに選んで保存 → 秘書へ依頼。';
 options($('#project-leader-form [name=leaderAgentId]'),[{id:'',name:'未設定'},...state.agents.filter(a=>a.projectId===p.id&&a.location==='workshop')]);$('#project-leader-form [name=leaderAgentId]').value=p.leaderAgentId||'';
 $('#project-notifications-form').elements.enabled.checked=p.externalNotifications!==false;
 $('#project-suspension').textContent=p.suspended?'再開':'休止する';
 $('#project-suspension-help').textContent=p.name+'：表示整理のみです。Agent・所属・会話・依頼・通知はそのまま継続します。';
 $('#project-actions-dialog .dialog-error').textContent='';
 $('#project-actions-dialog').showModal();renderProjectOrder();
}
function patchProject(patch){
 const target=projectActionTarget;
 return action($('#project-actions-dialog'),async()=>{
  const saved=await api('/projects/'+target.id,{revision:target.revision,...patch},'PUT');if(saved.workspaceError||saved.workspaceBindings?.some(b=>b.nameError))throw Error('設定は保存されましたがWorkspaceとの同期は未完了です。');notifySaved(target.name+'：'+(Object.hasOwn(patch,'leaderAgentId')?'リーダー':Object.hasOwn(patch,'name')?'名前':'設定')+'を保存しました。');
  if(patch.suspended)$('#suspended-projects').open=true;
  if(projectActionTarget===target)$('#project-actions-dialog').close();
 });
}
$('#project-notifications-form').onsubmit=e=>{e.preventDefault();patchProject({externalNotifications:e.currentTarget.elements.enabled.checked});};
$('#project-leader-form').onsubmit=e=>{e.preventDefault();patchProject({leaderAgentId:e.currentTarget.elements.leaderAgentId.value||null});};
$('#project-rename-form').onsubmit=e=>{e.preventDefault();patchProject({name:e.currentTarget.elements.name.value});};
function projectMoveList(){
 const p=state.projects.find(p=>p.id===projectActionTarget?.id);
 return p?orderedProjects(state.projects.filter(x=>!!x.suspended===!!p.suspended)):[];
}
function renderProjectMove(){
 const list=projectMoveList(),index=list.findIndex(p=>p.id===projectActionTarget?.id);
 $('#project-move-up').disabled=projectMoveSaving||index<=0;
 $('#project-move-down').disabled=projectMoveSaving||index<0||index>=list.length-1;
}
async function moveProject(direction){
 if(projectMoveSaving)return;
 const target=projectActionTarget,list=projectMoveList(),index=list.findIndex(p=>p.id===target?.id),source=list[index],neighbor=list[index+direction];
 if(!source||!neighbor)return;
 projectMoveSaving=true;renderProjectMove();$('#project-actions-dialog .dialog-error').textContent='';
 try{
  await api('/reorder',{kind:'projects',id:source.id,targetId:neighbor.id,position:direction<0?'before':'after',revision:source.revision,targetRevision:neighbor.revision});
  const synced=await refresh(true);
  // Preserve a genuine stale rename conflict, but allow edits after our own move.
  if(synced&&projectActionTarget===target&&target.revision===source.revision)target.revision=state.projects.find(p=>p.id===target.id)?.revision??target.revision;
 }catch(e){if(projectActionTarget===target)$('#project-actions-dialog .dialog-error').textContent='並び替えを保存できません: '+e.message;await refresh(true);}
 finally{projectMoveSaving=false;if($('#project-actions-dialog').open)renderProjectMove();}
}
$('#project-move-up').onclick=()=>moveProject(-1);
$('#project-move-down').onclick=()=>moveProject(1);
$('#project-suspension').onclick=()=>patchProject({suspended:!projectActionTarget.suspended});
$('#project-add-agent').onclick=()=>{
 if(!state.workshops.length){$('#project-actions-dialog .dialog-error').textContent='利用できる工房がありません。右上の設定から工房を登録してください。';return;}
 const id=projectActionTarget.id;$('#project-actions-dialog').close();openLauncher('project:'+id,id);
};
$('#project-actions-delete').onclick=()=>action($('#project-actions-dialog'),()=>openProjectDeletion(projectActionTarget.id,$('#project-actions-dialog')));
$('#project-actions-dialog').addEventListener('close',()=>{
 const id=projectActionTarget?.id;
 requestAnimationFrame(()=>{if(!document.querySelector('dialog[open]'))[...document.querySelectorAll('[data-add]')].find(b=>b.dataset.add==='project:'+id)?.focus({preventScroll:true});});
});
$('#suspended-list').onclick=$('#places').onclick;
try{$('#suspended-projects').open=localStorage.getItem('village-suspended-open')==='true'||(isProject(selectedPlace)&&(state?.projects||[]).some(p=>p.suspended&&'project:'+p.id===selectedPlace));}catch{}
$('#suspended-projects').addEventListener('toggle',()=>{try{localStorage.setItem('village-suspended-open',String($('#suspended-projects').open));}catch{}});

bindRequestComposition({state:()=>state,api,refresh,newId:newRequestId});

$('#terminal-links-form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget;action(f,async()=>{await api('/terminal-links',{mode:f.elements.mode.value},'PUT');delete f.dataset.edited;$('#terminal-links-saved').textContent='保存しました';});};
$('#manage').addEventListener('click',()=>{delete $('#terminal-links-form').dataset.edited;$('#terminal-links-form').elements.mode.value=state?.terminalLinkSettings?.mode||'ip';});

$('#terminal-links-form select').onchange=()=>{$('#terminal-links-form').dataset.edited='true';$('#terminal-links-saved').textContent='';};
