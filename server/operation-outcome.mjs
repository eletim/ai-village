import {registrationGuidance} from './registration-guidance.mjs';
// Response-only projections of existing receipts. No new persisted state or retry policy.
import {agentControls} from './agent-lifecycle.mjs';
export function executionReceipt(r){
 if(!r)return null;
 const s=r.runModel?.state,facts=r.runModel?.facts||[],attempted=facts.some(f=>f.type==='dispatch'),acknowledged=facts.some(f=>f.type==='transport-ack'),observed=facts.some(f=>f.type==='input');
 return {runId:r.id,state:s,saved:true,sendAttempted:attempted,transportAcknowledged:acknowledged,nativeInputObserved:observed,sent:observed||acknowledged?true:attempted?null:false,accepted:observed?true:attempted?null:false,reason:r.queuedReason||r.error||s?.reason||null,next:s?.kind==='queued'?'保存済み入力は保持されています。statusで保留理由を確認してください。再送は不要です。':s?.kind==='sent'?'native受付をstatusで確認してください。受付不明の入力は再送しないでください。':s?.kind==='ended'?'正式結果と終端理由を確認してください。正常終端だけでは目的達成を保証しません。':'同じrunの正式結果を確認してください。'};
}
export function operationOutcome(name,v){
 const result=(phase,completed,reason,next,ok=true)=>({ok,phase,completed,reason,next});
 if(name.startsWith('runtime-reset ')&&!['runtime-reset plan','runtime-reset get'].includes(name)){
  const ok=v.state!=='blocked';
  return result(v.state,v.state==='released',v.error||({held:'バックアップと配送保留を保存。強制時は進行中依頼の打ち切りを記録。停止・交換は未実施。',prepared:'対象runtimeを新slotへ採用。providerの実受付・応答は未検証。',released:'新規依頼用runtimeの保留を解除。旧業務の引継ぎ・再送は行いません。実受付は別です。'}[v.state]||'操作状態を確認してください。'),'runtime-reset get '+v.id+' で同じ操作を確認。成否不明の作成や入力を再送しないでください。',ok);
 }
 if(name==='projects prepare-migration'){
  const prepared=v.workspaceMigration?.state==='prepared';
  return result(v.workspaceMigration?.state||'unknown',false,prepared?'ProjectのWorkspace準備を保存しました。既存Agentはまだ移行していません。':v.workspaceError||'Workspace準備を確認できません。','projects listで同じ移行操作を確認してください。既存Agentの停止・採用は別操作です。',prepared);
 }
 if(name==='projects rename'||name==='agents rename'){
  const error=v.nameSyncError||v.workspaceBindings?.map(b=>b.nameError).filter(Boolean).join('; ');
  return result(error?'partial':'renamed',!error,error||'登録名と管理対象の名前同期が完了しました。','同じ対象を再取得し、保存済みrevisionと名前同期の状態を確認してください。',!error);
 }
 if(name==='agents prepare-runtime')return result(v.state,false,'準備状態を保存しました。実セッション交換・入力受付は保証しません。','agents instructionsで阻害理由を確認し、必要な正式stop/adopt-runtime（交換）を行ってください。');
 if(name==='agents adopt-runtime')return v.candidate?result(v.state,false,v.error||'セッション交換の結果を確認できません。','agents instructionsで保存済みcandidateと旧所有を確認してください。新規作成・再送をしないでください。',false):result('adopted',true,'同じAgentへ検証済み新契約と実行先を採用しました。モデル応答・業務完了とは別です。','既存queuedの配送・native受付をstatusで確認してください。');
 if(name==='agents cleanup'){
  const items=v.result?.items||[],plan=v.result?.plan?.items||[];
  const complete=v.state==='received'&&items.length>0&&items.every(i=>i.state==='done'||i.state==='skipped'&&['absent','zombie'].includes(plan.find(p=>p.id===i.id)?.status));
  return result(complete?'cleaned':v.state==='unknown'?'unknown':'partial',complete,complete?'対象ごとの掃除結果を保存しました。履歴・登録解除状態は保持しています。':'掃除には未実施・拒否・不明の対象があります。対象ごとの理由を確認してください。','agents cleanup-receipt AGENT_ID で保存結果を確認。応答不明の掃除を盲目的に再送しないでください。',complete);
 }
 if(name==='agents stop'){
  const complete=agentControls(v).state==='terminated'&&v.processVerification?.remainingOwned===0;
  return result(complete?'stopped':'unknown',complete,complete?'管理対象tabと記録した所有プロセスの停止を確認しました。':v.error||'所有プロセスの停止を確認できません。','agents instructionsで所有記録と停止結果を確認してください。仕事の成功・取消は別です。'+(complete?'':'\n'+registrationGuidance),complete);
 }
 if(name==='projects create'){
  const complete=!v.workspaceError&&(v.workspaceMode!=='project'||v.workspaceBindings?.some(b=>b.state==='ready'&&b.workspaceId));
  return result(complete?'created':'unknown',!!complete,complete?'Projectと要求されたWorkspaceを作成しました。':v.workspaceError||'Project登録済みですがWorkspace作成を確認できません。','projects listで同じ登録とWorkspaceを確認してください。不明な作成を別requestIdで繰り返さないでください。',!!complete);
 }
 if(name==='agents create'){
  const complete=!!(v.workspaceId&&v.tabId&&v.sessionName&&v.inputEnvelope?.mode==='startup-v2'&&!v.error);
  return result(complete?'created':'unknown',complete,complete?'登録・実行先・起動契約を準備しました。native入力受付はまだ保証しません。':v.error||'登録済みですが実行先・起動契約の準備結果を確認できません。','agents instructionsで登録済みAgentを確認してください。応答不明の作成を別IDで繰り返さないでください。',complete);
 }
 if(name==='agents unregister'||(name==='agents delete'&&v.mode==='registration-only'))
  return result('deleted',true,v.retired?'指定されたリーダー解除・打ち切りと登録削除を保存しました。接続先の停止は未確認です。':'村の登録だけ削除しました。プロセスの停止は未確認です。','接続先にプロセスが残っている可能性があります。',true);
 if(name==='agents delete'&&v.managementResult==='retired'){
  return result('deleted',true,v.stopResult?.status==='confirmed'?'管理登録の整理と所有プロセスの停止を確認しました。履歴は保持しています。':'管理登録を整理しました。停止は未確認です。外部プロセスの残存候補を確認してください。','停止の再送はしません。stopResultとresidualCandidateを確認してください。',true);
 }
 if(name==='projects delete'||name==='agents delete'){
  const complete=v.status==='deleted';
  return result(v.status,complete,complete?'対象資源の削除確認と記録保存が完了しました。':v.workspaceError||v.error||v.remaining?.map(m=>`${m.id}: ${m.error}`).join('; ')||'削除未完了です。','正式状態から残存対象と理由を確認してください。保存された同じ操作以外で作り直さないでください。',complete);
 }
 if(['agents runs','order','followup','requests delegate','requests amend','conversations job','conversations followup'].includes(name)){
  return result('accepted',false,'依頼・追加指示の保存を受け付けました。配送・native受付・成果は別途確認します。','statusで担当・入力・正式結果を確認してください。');
 }
 if(['finish','requests finish'].includes(name))return result('recorded',false,'提出申告を保存しました。native正常終端・結果配送・目的達成は別です。','通常返答を終えてください。受け手が正式結果を確認します。');
 return null;
}
export function operationResponse(name,value){
 const outcome=operationOutcome(name,value);
 return outcome?{...value,ok:outcome.ok,outcome,...(!outcome.ok?{error:outcome.reason}:{})}:value;
}
