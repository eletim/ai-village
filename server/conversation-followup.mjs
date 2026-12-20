import {addressedScope,inputContext,followupHuman,requireFollowupHuman} from './conversation-input-scope.mjs';
import {continuationBasis} from './state/run.ts';
import {purposeId,purposeView,purposeLeaf} from './conversation-purpose.mjs';
import {rootNode} from './unified-requests.mjs';
import {accepted,runState} from './run-lifecycle.mjs';
const fail=m=>{throw Object.assign(Error(m),{status:409});};
// Resolve once while the caller owns request-graph. No text/permission inference.
export function resolveFollowup(conversations,c,actor,x){
 if(Object.keys(x).some(k=>!['conversationId','actorRunId','operationId','purposeId','instruction','repair'].includes(k)))fail('追加指示は目的IDと残作業を指定してください。追加権限は新規依頼で扱います');
 const context=inputContext(conversations.d,actor,{action:'followup',purpose:x.purposeId});
 const data=conversations.d.data,original=data.requests.find(q=>q.id===x.purposeId&&purposeId(q)===q.id&&q.conversationId===c.id);
 if(!original)fail('この会話の目的IDを指定してください');
 const source=data.runs.find(r=>r.id===original.requestedBy?.actorRunId);
 if(!source||source.conversationId!==c.id||source.conversationSequence>actor.conversationSequence)fail('未配送の目的は指定できません');
 if(data.runs.some(r=>r.conversationId===c.id&&r.conversationSource?.kind==='human'&&!r.queueCancelledAt&&r.conversationSequence>actor.conversationSequence))fail('後着の人間入力があります。配送後に追加指示してください');
 const q=purposeLeaf(data,original);
 if(q.integrity||original.integrity)fail('目的の参照を検証できません');
 const w=rootNode(q),view=purposeView(data,q),decision=view.decision,current=data.runs.find(r=>r.id===w.currentRunId);
 if(w.state.kind==='withdrawn'||w.state.kind==='completed'&&w.state.by==='human')fail('取り下げ・人間による終了済みの目的は自動再開できません');
 const stopped=current&&['failed','interrupted','terminated'].includes(runState(current));
 if(stopped&&!continuationBasis(current.runModel))fail('実行権限の閉鎖が未確認です。村のstatusで未解決項目と接続再観測の案内を確認してください。入力は再送しません');
 if(decision?.state==='pending')fail('前の秘書判断の正常終了を待ってください');
 let humanAfter=followupHuman(conversations.d,actor,q,{enforce:false}).human;
 if(decision&&actor.conversationSource?.kind==='agent'&&!context?.materialOnly){const bound=addressedScope(conversations.d,actor,'continue',w.id);if(bound.targetDecisionId===decision.id)humanAfter=bound.human;}
 requireFollowupHuman(decision,humanAfter);
 if(x.repair!==undefined&&!(w.replyContract===6&&w.state.kind==='completed'))fail('修正範囲の指定は新契約の完了仕事にだけ使えます');
 if(w.replyContract===6&&w.state.kind==='completed'){
  if(x.repair!==undefined){
   if(typeof x.instruction!=='string'||!x.instruction.trim())fail('確認した不足と元要件内の修正指示が必要です');
   const b=x.repair,event=c.deliveries.find(e=>e.kind==='result'&&e.humanRequestId===q.id&&e.runId===actor.id);
   const exact=(text,quote)=>typeof quote==='string'&&!!quote.trim()&&typeof text==='string'&&text.includes(quote);
   if(!b||Object.keys(b).some(k=>!['authorization','resultId','requirementQuote','scope'].includes(k))||b.scope!=='original-requirements-only')fail('元依頼の未達修正だけを明示してください。範囲外は新しい人間入力が必要です');
   if(!event||!accepted(actor)||!current||!continuationBasis(current.runModel)||b.resultId!==w.resultDelivery?.resultId||b.resultId!==current.id)fail('現在正式配送された完了結果との一致が必要です');
   if(!b.authorization||b.authorization.runId!==original.requestedBy.authorization.runId||b.authorization.quote!==original.requestedBy.authorization.quote||Object.keys(b.authorization).some(k=>!['runId','quote'].includes(k))||!exact(original.instruction,b.requirementQuote))fail('元許可と元仕事の要件の正確な参照が必要です。範囲外の要件は許可されません');
   if(data.runs.some(r=>r.conversationId===c.id&&r.conversationSource?.kind==='human'&&!r.queueCancelledAt&&r.conversationSequence>source.conversationSequence))fail('元依頼より後の人間入力があります。現在の許可を確認してください');
   conversations.authorize(c,actor,b.authorization);
   const reference={requestId:q.id,workId:w.id,resultId:b.resultId,authorizationInherited:false,repair:{deliveryId:event.id,actorRunId:actor.id,binding:structuredClone(b)}};
   const instruction='元依頼の未達修正です。新しい業務や範囲拡張の許可ではありません。元許可: '+b.authorization.quote+'\n対象要件: '+b.requirementQuote+'\n元仕事/結果: '+q.id+'/'+b.resultId+'\n秘書が確認した不足と修正指示: '+x.instruction+'\n元要件内であることを確認し、不一致や曖昧さがあれば実行せず依頼元へ報告してください。過去の入力・外部操作は再送しない。';
   return {action:'job',input:{conversationId:c.id,actorRunId:actor.id,operationId:x.operationId,instruction,assigneeAgentId:w.assignee,authorization:b.authorization,reference}};
  }
  // New scopes have no legacy accept decision. Locate actual newer human
  // authority directly; never synthesize it from a result or an Agent reply.
  humanAfter ||= data.runs.findLast(r=>r.conversationId===c.id&&r.conversationSource?.kind==='human'&&!r.queueCancelledAt&&accepted(r)&&r.conversationSequence>source.conversationSequence&&r.conversationSequence<=actor.conversationSequence);
  if(!humanAfter||humanAfter.id===original.requestedBy?.authorization?.runId||humanAfter.conversationSequence<=source.conversationSequence)fail('完了後の新仕事には新しい人間入力の許可が必要です。旧許可を引き継ぎません');
  return {action:'job',input:{conversationId:c.id,actorRunId:actor.id,operationId:x.operationId,instruction:x.instruction,assigneeAgentId:w.assignee,authorization:{runId:humanAfter.id,quote:humanAfter.instruction},reference:{requestId:q.id,workId:w.id,resultId:w.resultDelivery?.resultId||null,authorizationInherited:false}}};
 }
 const base={conversationId:c.id,actorRunId:actor.id,operationId:x.operationId,instruction:x.instruction,authorization:original.requestedBy.authorization};
 if(stopped)return {action:'continue-purpose',input:{...base,humanRequestId:q.id,workId:w.id,previousRunId:current.id,revision:q.revision}};
 if(['active','waiting','review','submitted'].includes(w.state.kind))return {action:'amend',input:{...base,humanRequestId:q.id}};
 const event=c.deliveries.findLast(e=>e.humanRequestId===q.id&&e.kind==='result'&&data.runs.some(r=>r.id===e.runId&&accepted(r)&&r.conversationSequence<=actor.conversationSequence));
 if(!event)fail('保存成果の正式配送を待っています。配送後に同じ目的へ追加指示してください');

 if(!current||!continuationBasis(current.runModel))fail('成果後の実行終端を確認できません。入力は再送しません');
 return {action:'continue-purpose',input:{...base,humanRequestId:q.id,workId:w.id,previousRunId:current.id,revision:q.revision,deliveryId:event.id}};
}
