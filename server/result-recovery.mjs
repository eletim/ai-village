import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const clone=x=>structuredClone(x);
export const recoveryGuidance='未確認仕事の結果回収は requests recovery-list / recovery-read / recovery-append / recovery-decide を使用します。旧runの証拠と判断を追記するだけで再実行・再送・停止・現在判断の変更は行いません。応答不明は recovery-read のoperation receiptを照合してください。';
function target(d,x){
 const q=d.flow.root(x.humanRequestId),w=d.flow.work(q,x.workId),r=d.flow.run(x.targetRunId);
 if(!r||r.humanRequestId!==q.id||r.workId!==w.id||w.runAgents?.[r.id]!==r.agentId)fail('依頼/work/run/担当の保存対応が一致しません');
 const identity={humanRequestId:q.id,workId:w.id,runId:r.id,agentId:r.agentId,sessionId:r.sessionId||null,turnId:r.turnId||null,inputId:r.inputId||null,fileIdentity:r.baselineRuntime?.fileIdentity||null,inputDigest:r.inputCorrelation?.digest||null};
 return {q,w,r,identity,identityHash:hash(identity)};
}
function boundary(t){return hash({revision:t.q.revision,work:t.w,runModel:t.r.runModel,identity:t.identity});}
async function actor(d,q,id){
 const r=d.flow.run(id);if(!r)fail('現在の秘書runが必要です',403);
 if(r.runModel?.state.kind!=='running')fail('実行中の現行秘書runが必要です',403);
 const ownRequest=d.data.requests.find(q=>q.id===r.humanRequestId),ownWork=ownRequest?.requestGraph?.nodes.find(w=>w.id===r.workId);
 if((r.inboxBatch||[]).some(id=>ownWork?.inbox?.some(i=>i.id===id&&i.diagnostic)))fail('診断入力では証拠判断を変更できません',403);
 const a=d.writableAgent(d.agent(r.agentId));
 if(a.location!=='mayor'||!q.projectId||a.projectId!==q.projectId)fail('同Projectの現役秘書だけが判断を追記できます',403);
 if(r.conversationId){const c=d.data.conversations.find(c=>c.id===r.conversationId);if(!c||d.conversations.actor(c,id).id!==id)fail('現在の会話runを指定してください',403);}
 else {const own=d.flow.root(r.humanRequestId);await d.flow.actor(own,d.flow.work(own,r.workId),id);}
 return clone({runId:id,agentId:a.id,metadataRevision:a.metadataRevision||0,slot:a.managedSlot||null,sessionId:r.sessionId,turnId:r.turnId});
}
export function recoveryList(d,{projectId,humanRequestId,offset=0,limit=50}={}){
 if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)fail('offset/limitが不正です',400);
 const rows=[];
 for(const q of d.data.requests||[]){if(projectId&&q.projectId!==projectId||humanRequestId&&q.id!==humanRequestId)continue;
  for(const w of q.requestGraph?.nodes||[])for(const r of d.data.runs.filter(r=>r.humanRequestId===q.id&&r.workId===w.id))rows.push({humanRequestId:q.id,projectId:q.projectId,workId:w.id,targetRunId:r.id,agentId:r.agentId,agentDeleted:!!d.data.agents.find(a=>a.id===r.agentId)?.deletedAt,workState:w.state,runState:r.runModel?.state,currentRunId:w.currentRunId,events:(q.resultRecovery?.events||[]).filter(e=>e.targetRunId===r.id).length});
 }return {total:rows.length,offset,items:clone(rows.slice(offset,offset+limit)),guidance:recoveryGuidance};
}
export function recoveryRead(d,x){
 const t=target(d,x),{q,w,r}=t;
 return clone({humanRequestId:q.id,workId:w.id,targetRunId:r.id,revision:q.revision,boundary:boundary(t),identity:t.identity,identityHash:t.identityHash,identityComplete:!!(r.sessionId&&r.turnId&&r.inputId),workState:w.state,runState:r.runModel?.state,currentRunId:w.currentRunId,currentAssignee:w.assignee,recordedNativeFacts:r.runModel?.facts||[],recordedOutput:{output:r.output||'',finalOutput:r.finalOutput||'',trust:'recorded report, not achievement proof'},events:(q.resultRecovery?.events||[]).filter(e=>e.targetRunId===r.id),receipts:q.resultRecovery?.receipts||[],guidance:recoveryGuidance});
}
// This ledger never feeds graph transitions, scheduling, result delivery, or acceptance.
export async function recoveryWrite(d,kind,x){
 if(!x||!['append','decide'].includes(kind)||typeof x.operationId!=='string'||!/^[-\w]{8,100}$/.test(x.operationId))fail('operationIdが必要です',400);
 const allowed=['humanRequestId','workId','targetRunId','actorRunId','operationId','revision','boundary','identityHash',...(kind==='append'?['source','attachmentId','note','reportedByRunId']:['candidateIds','assessment','reason','verified','missing'])];
 if(Object.keys(x).some(k=>!allowed.includes(k)))fail('不明な引数です',400);
 return d.units.run(x.humanRequestId,()=>d.locked('request-graph',()=>d.persist(async()=>{
  const t=target(d,x),{q,w,r}=t,authority=await actor(d,q,x.actorRunId),payload=hash({kind,...x});
  const prior=q.resultRecovery?.receipts.find(o=>o.operationId===x.operationId);
  if(prior){if(prior.payload!==payload)fail('operationIdの再利用です');return clone(prior);}
  if(x.revision!==q.revision||x.boundary!==boundary(t))fail('照合中に版/状態/担当が変わりました。recovery-readで再照合してください');
  const ledger=q.resultRecovery||{version:1,events:[],receipts:[]};
  const base={id:x.operationId,kind,targetRunId:r.id,workId:w.id,identity:t.identity,identityHash:t.identityHash,authority,at:new Date().toISOString(),prior:{revision:q.revision,workState:clone(w.state),runState:clone(r.runModel?.state),currentRunId:w.currentRunId,assignee:w.assignee},appliesToCurrent:false};
  let event;
  if(kind==='append'){
   if(!['artifact','report','native-record'].includes(x.source)||typeof x.note!=='string'||!x.note.trim()||x.note.length>16000)fail('sourceと根拠noteが必要です',400);
   const reasons=[];let artifact=null;
   if(x.identityHash!==t.identityHash)reasons.push('execution-identity-mismatch');
   if(!r.sessionId||!r.turnId||!r.inputId)reasons.push('execution-identity-incomplete');
   if(x.reportedByRunId&&x.reportedByRunId!==r.id)reasons.push('reporter-run-mismatch');
   if(x.source==='artifact'){
    try{if(!d.attachments)throw Error('attachment store unavailable');const rec=await d.attachments.get(x.attachmentId),bytes=await d.attachments.content(x.attachmentId);artifact={id:rec.id,name:rec.name,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,verification:'stored bytes integrity only; semantic fulfillment requires review'};}
    catch(e){reasons.push('artifact-unavailable-or-invalid');}
   }else reasons.push(x.source==='report'?'self-report-is-not-proof':'native-exit-is-not-achievement');
   event={...base,source:x.source,note:x.note,reportedByRunId:x.reportedByRunId||null,suppliedIdentityHash:x.identityHash,artifact,reasons,status:reasons.length?'unconfirmed':'verified-artifact-integrity',nativeFacts:x.source==='native-record'?clone(r.runModel?.facts||[]):null};
  }else{
   if(!['confirmed','not-performed','partial','unknown'].includes(x.assessment)||typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>16000||!Array.isArray(x.candidateIds)||!x.candidateIds.length||x.candidateIds.length>32||new Set(x.candidateIds).size!==x.candidateIds.length)fail('判断・理由・重複のない候補IDが必要です',400);
   if(!Array.isArray(x.verified)||!Array.isArray(x.missing)||[...x.verified,...x.missing].some(s=>typeof s!=='string'||!s.trim()||s.length>2000))fail('verified/missingに確認範囲と不足を指定してください',400);
   const candidates=x.candidateIds.map(id=>ledger.events.find(e=>e.id===id&&e.kind==='append'&&e.targetRunId===r.id));
   const reasons=[];
   if(x.identityHash!==t.identityHash)reasons.push('execution-identity-mismatch');
   if(candidates.some(c=>!c))reasons.push('candidate-missing-or-foreign');
   const proofs=candidates.filter(c=>c?.status==='verified-artifact-integrity'&&c.identityHash===t.identityHash);
   if(x.assessment!=='unknown'&&!proofs.length)reasons.push('independent-artifact-evidence-required');
   if(x.assessment==='confirmed'&&(!x.verified.length||x.missing.length))reasons.push('coverage-incomplete');
   if(x.assessment==='partial'&&(!x.verified.length||!x.missing.length))reasons.push('partial-requires-verified-and-missing');
   for(const c of proofs){try{await d.attachments.content(c.artifact.id);}catch{reasons.push('artifact-no-longer-verifiable');}}
   event={...base,candidateIds:x.candidateIds,requestedAssessment:x.assessment,assessment:reasons.length?'unknown':x.assessment,reason:x.reason,verified:x.verified,missing:[...x.missing,...reasons],reasons,meaning:'archival assessment only; no work completion, delivery, adoption or runtime stop'};
  }
  if(hash(await actor(d,q,x.actorRunId))!==hash(authority)||boundary(t)!==x.boundary)fail('証拠読取中に権限/対象が変わりました');
  const key=hash({kind,run:r.id,...(kind==='append'?{source:event.source,note:event.note,artifact:event.artifact,identity:x.identityHash,reportedByRunId:event.reportedByRunId}:{ids:[...x.candidateIds].sort(),assessment:event.requestedAssessment,reason:event.reason,verified:event.verified,missing:event.missing})});
  const duplicate=ledger.events.find(e=>e.key===key);
  if(!duplicate)ledger.events.push({...event,key});
  const receipt={operationId:x.operationId,payload,eventId:duplicate?.id||event.id,duplicate:!!duplicate,revision:q.revision+1,noExecution:true,noDelivery:true};
  ledger.receipts.push(receipt);q.resultRecovery=ledger;q.revision++;await d.save();return clone(receipt);
 })));
}
