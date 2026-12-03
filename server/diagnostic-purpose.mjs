import {createHash} from 'node:crypto';
import {deliveryOf,purposeId} from './conversation-purpose.mjs';
import {conversationRunOwner,conversationRequestOwner} from './conversation-request-owner.mjs';
import {accepted} from './run-lifecycle.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const permission=q=>hash([q.instruction,q.requestedBy,q.purposeId]);
// Meaning is the registered secretary's responsibility. This checks saved provenance.
function savedRegistration(d,c,actor,authorization){
 const source=d.flow.run(authorization.runId);
 if(!source||source.conversationId!==c.id||source.conversationSource?.kind!=='human'||source.conversationSource.scope||!accepted(source))throw Error('診断の保存元humanを確認できません');
 let origin;
 if(actor.id!==source.id){
  const e=deliveryOf(c,actor);origin=e&&d.data.requests.find(q=>q.id===e.humanRequestId);
  if(!origin||origin.integrity||origin.conversationId!==c.id||!conversationRequestOwner(d.data,c,origin,origin.requestGraph?.nodes.find(w=>w.parentId===null))||JSON.stringify(origin.requestedBy.authorization)!==JSON.stringify(authorization)||origin.requestGraph?.nodes.filter(w=>w.parentId===null&&w.state.kind!=='withdrawn').length!==1)throw Error('現在の正式結果配送と元目的の診断許可が一致しません');
 }
 return {kind:'village-read-report',humanRunId:source.id,registrationRunId:actor.id,quote:authorization.quote,sourceHash:hash(source.instruction),...(origin?{originRequestId:origin.id,originPurposeId:purposeId(origin),originPermission:permission(origin),deliveryId:actor.conversationSource.deliveryId}:{})};
}
export function diagnosticRegistration(d,c,actor,authorization){
 if(d.data.runs.some(r=>r.conversationId===c.id&&r.conversationSource?.kind==='human'&&!r.queueCancelledAt&&r.conversationSequence>actor.conversationSequence))throw Error('後着の人間入力を確認して診断許可を解決してください');
 return savedRegistration(d,c,actor,authorization);
}
export function diagnosticRegistrationIntact(d,q,g){
 const c=d.data.conversations.find(c=>c.id===q.conversationId),actor=d.flow.run(g.registrationRunId||g.humanRunId),source=d.flow.run(g.humanRunId);
 if(!c||!actor||!conversationRunOwner(d.data,c,actor)||q.requestedBy.actorRunId!==actor.id||!accepted(actor)||!source)return false;
 // Old direct-human registrations used the raw instruction digest.
 const sourceHash=g.registrationRunId?hash(source.instruction):createHash('sha256').update(source.instruction).digest('hex');
 if(g.sourceHash!==sourceHash)return false;
 const receipt=c.operations.find(o=>o.receipt?.humanRequestId===q.id&&o.receipt?.workId===q.requestGraph.nodes.find(w=>w.parentId===null)?.id);
 if(!receipt)return false;
 try{const p=JSON.parse(receipt.payload);if(p.action!=='job'||p.input.diagnostic!==true||p.input.actorRunId!==actor.id||p.input.instruction!==q.instruction||JSON.stringify(p.input.authorization)!==JSON.stringify(q.requestedBy.authorization))return false;}catch{return false;}
 try{const now=savedRegistration(d,c,actor,q.requestedBy.authorization);return now.humanRunId===g.humanRunId&&now.originRequestId===g.originRequestId&&now.originPurposeId===g.originPurposeId&&now.originPermission===g.originPermission&&now.deliveryId===g.deliveryId;}catch{return false;}
}
