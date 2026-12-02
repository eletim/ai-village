import {createHash} from 'node:crypto';
import {accepted,runState} from '../server/run-lifecycle.mjs';
import {deliveryOf,purposeId,purposeView,purposeLeaf} from '../server/conversation-purpose.mjs';
import {rootNode} from '../server/unified-requests.mjs';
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
import {recoveryProvenance} from '../server/recovery-report.mjs';
function recoveryTarget(d,c,actor,target){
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

export async function seedLegacy(s,x){
 const c=s.conversations.record(x.conversationId),actor=s.flow.run(x.actorRunId),g=recoveryTarget(s,c,actor,x.target),to=s.conversations.record(g.targetConversationId),q=s.flow.root(g.targetRequestId),id='recovery-report:'+c.id+':'+g.sourceDeliveryId+':'+g.targetWorkId,ref={conversationId:c.id,operationId:x.operationId};
 s.conversations.deliver(to,q,id,'important-change',{recoveryReport:ref,text:x.instruction});
 const e=to.deliveries.find(e=>e.id===id),r=s.flow.run(e.runId);r.conversationSource.recoveryReport=ref;
 const receipt={conversationId:to.id,runId:r.id,sourceRunId:actor.id,workId:g.targetWorkId,purposeId:purposeId(q),kind:'report-only'};
 c.operations.push({id:x.operationId,payload:JSON.stringify({action:'input',input:x}),receipt,recoveryReport:g,at:new Date().toISOString()});await s.save();return receipt;
}
