import {createHash} from 'node:crypto';
import {accepted,runState} from './run-lifecycle.mjs';
import {deliveryOf,purposeId,purposeView,purposeLeaf} from './conversation-purpose.mjs';
import {rootNode} from './unified-requests.mjs';
const fail=m=>{throw Object.assign(Error('復旧連絡: '+m),{status:403});};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const permission=q=>hash([q.instruction,q.requestedBy,q.purposeId]);
const human=(d,c,id,quote)=>{
 const r=d.flow.run(id);
 if(!r||r.conversationId!==c.id||r.agentId!==c.agentId||r.conversationSource?.kind!=='human'||r.conversationSource.scope||!accepted(r)||r.queueCancelledAt||r.runModel.supersededBy||typeof quote!=='string'||!quote.trim()||!r.instruction.includes(quote))fail('保存元人間入力を確認できません');
 return r;
};
const pending=(d,c,sequence)=>d.data.runs.some(r=>r.conversationId===c.id&&r.conversationSource?.kind==='human'&&!r.queueCancelledAt&&r.conversationSequence>sequence&&(!accepted(r)||runState(r)!=='completed'));
const valid=(q)=>{if(!q||q.integrity||rootNode(q).state.kind==='withdrawn'||rootNode(q).state.by==='human')fail('目的は取消済み、または整合性未確認です');};
// One provenance reader, used before sending, at dispatch and at continuation.
// Both permissions remain independent. The report is never a human input.
export function recoveryProvenance(d,g,{receiver,followup=false}={}){
 const from=d.data.conversations.find(c=>c.id===g.sourceConversationId),to=d.data.conversations.find(c=>c.id===g.targetConversationId),sender=d.flow.run(g.sourceRunId);
 if(!from||!to||from.agentId!==g.sourceAgentId||to.agentId!==g.targetAgentId||from.id===to.id||!sender||sender.conversationId!==from.id||sender.agentId!==from.agentId||!accepted(sender)||sender.runModel.supersededBy||!['running','completed'].includes(runState(sender)))fail('送受信の登録または現在actorが一致しません');
 d.writableProject(from.projectId);d.writableProject(to.projectId);d.writableAgent(d.agent(from.agentId));d.writableAgent(d.agent(to.agentId));
 const event=deliveryOf(from,sender),origin=d.data.requests.find(q=>q.id===g.originRequestId),q=d.data.requests.find(q=>q.id===g.targetRequestId);
 valid(origin);valid(q);valid(purposeLeaf(d.data,origin));
 if(!event||event.id!==g.sourceDeliveryId||event.humanRequestId!==origin.id||origin.conversationId!==from.id||origin.requestedBy?.agentId!==from.agentId||permission(origin)!==g.sourcePermission||q.conversationId!==to.id||q.projectId!==to.projectId||permission(q)!==g.targetPermission||rootNode(q).id!==g.targetWorkId||purposeLeaf(d.data,q).id!==q.id)fail('保存された目的・配送・許可が変わりました');
 const h=human(d,from,origin.requestedBy.authorization.runId,g.sourceQuote);
 if(hash(h.instruction)!==g.sourceHumanHash||h.id!==g.sourceHumanId||origin.requestedBy.authorization.quote!==g.sourceQuote||h.conversationSequence>sender.conversationSequence)fail('送信元の人間許可が変わりました');
 const base=human(d,to,q.requestedBy.authorization.runId,q.requestedBy.authorization.quote);
 if(hash(base.instruction)!==g.targetHumanHash||base.id!==g.targetHumanId)fail('受信側の元人間許可が変わりました');
 if(pending(d,from,sender.conversationSequence)||pending(d,to,receiver?.conversationSequence??g.targetSequence))fail('未処理の後着人間入力があります');
 const decision=purposeView(d.data,q).decision;
 const ownResume=receiver&&decision?.kind==='resume'&&decision.actorRunId===receiver.id;
 if(!ownResume&&hash(decision||null)!==g.targetDecision)fail('受信側の判断が変わりました');
 let instructionHuman;
 if(g.recipientHumanId){
  instructionHuman=human(d,to,g.recipientHumanId,g.recipientQuote);
  if(hash(instructionHuman.instruction)!==g.recipientHumanHash||instructionHuman.conversationSequence>g.targetSequence||instructionHuman.conversationSequence<base.conversationSequence)fail('受信側の追加人間指示が変わりました');
 }
 if(followup&&instructionHuman&&decision&&!ownResume&&instructionHuman.conversationSequence<=(d.flow.run(decision.actorRunId)?.conversationSequence??Infinity))fail('対象判断より後の既存人間指示が必要です');
 if(followup&&!instructionHuman)fail('情報説明専用です。受信側の既存人間指示が未照合です');
 return {from,to,sender,origin,q,w:rootNode(q),instructionHuman};
}
export function recoveryTarget(d,c,actor,target){
 if(Object.keys(target).some(k=>!['action','projectId','workId','quote','recipientHumanRunId','recipientQuote'].includes(k))||target.action!=='report-only')fail('情報連絡の対象引数が不正です');
 const e=deliveryOf(c,actor),origin=e&&d.data.requests.find(q=>q.id===e.humanRequestId);
 if(!origin||actor.conversationSource?.recoveryReport||!['program','leader'].includes(actor.conversationSource?.kind))fail('現在の正式結果配送だけが送信できます');
 const matches=d.data.requests.filter(q=>q.projectId===target.projectId&&q.requestGraph.nodes.some(w=>w.id===target.workId));
 if(matches.length!==1)fail('対象仕事を確認できません');
 const q=matches[0],to=d.data.conversations.find(c=>c.id===q.conversationId);
 if(!to||rootNode(q).id!==target.workId||target.quote!==origin.requestedBy?.authorization?.quote)fail('元目的の正確な引用と宛先仕事が必要です');
 const h=human(d,c,origin.requestedBy.authorization.runId,target.quote),base=human(d,to,q.requestedBy.authorization.runId,q.requestedBy.authorization.quote);
 const rh=target.recipientHumanRunId?human(d,to,target.recipientHumanRunId,target.recipientQuote):null;
 if(!rh&&target.recipientQuote!==undefined)fail('受信側human参照がありません');
 const g={sourceConversationId:c.id,sourceAgentId:c.agentId,sourceRunId:actor.id,sourceDeliveryId:e.id,originRequestId:origin.id,sourcePermission:permission(origin),sourceHumanId:h.id,sourceHumanHash:hash(h.instruction),sourceQuote:target.quote,targetConversationId:to.id,targetAgentId:to.agentId,targetRequestId:q.id,targetWorkId:target.workId,targetPermission:permission(q),targetHumanId:base.id,targetHumanHash:hash(base.instruction),targetSequence:to.sequence,targetDecision:hash(purposeView(d.data,q).decision||null),...(rh?{recipientHumanId:rh.id,recipientQuote:target.recipientQuote,recipientHumanHash:hash(rh.instruction)}:{})};
 recoveryProvenance(d,g);return g;
}
export function recoveryBinding(d,r,{followup=false,purpose}={}){
 const material=r?.conversationId&&deliveryOf(d.data.conversations.find(c=>c.id===r.conversationId),r)?.material?.recoveryReport;
 const ref=r?.conversationSource?.recoveryReport;if(!ref){if(material)fail('受信入力のreceipt参照が欠落しています');return null;}
 if(JSON.stringify(ref)!==JSON.stringify(material))fail('受信入力と配送の参照が不一致です');
 const c=d.data.conversations.find(c=>c.id===ref.conversationId),op=c?.operations.find(o=>o.id===ref.operationId),g=op?.recoveryReport;
 if(!g||op.receipt?.runId!==r.id||op.receipt?.sourceRunId!==g.sourceRunId||r.conversationId!==g.targetConversationId||r.agentId!==g.targetAgentId)fail('既存receiptと受信入力が一致しません');
 const payload=JSON.parse(op.payload),target=payload.input.target;
 if(payload.action!=='input'||payload.input.actorRunId!==g.sourceRunId||target.action!=='report-only'||target.projectId!==d.data.conversations.find(c=>c.id===g.targetConversationId)?.projectId||target.workId!==g.targetWorkId||target.quote!==g.sourceQuote||target.recipientHumanRunId!==g.recipientHumanId||target.recipientQuote!==g.recipientQuote)fail('receiptの元操作が変わりました');
 const e=deliveryOf(d.data.conversations.find(c=>c.id===r.conversationId),r);
 if(e?.material?.recoveryReport?.operationId!==op.id||e.material.recoveryReport.conversationId!==c.id||e.humanRequestId!==g.targetRequestId||e.material.text!==payload.input.instruction)fail('正式配送資料が一致しません');
 const b=recoveryProvenance(d,g,{receiver:r,followup});
 if(purpose!==undefined&&purpose!==purposeId(b.q))fail('別目的の操作はできません');
 return {...b,g};
}
export function recoveryCommand(d,r,action,purpose){
 const binding=recoveryBinding(d,r);if(!binding)return null;
 if(!['status','followup'].includes(action))fail('情報連絡から一般order・取消・採用・再転送はできません');
 return recoveryBinding(d,r,{followup:action==='followup',purpose});
}
