import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {purposeFixture} from './purpose-fixture.js';
import {inputContext as recoveryBinding} from '../server/conversation-input-scope.mjs';
import {inputScopesIntact} from '../server/conversation-input-scope.mjs';
import {VillageNotifier} from '../server/notifier.mjs';
async function setup(t,{instruction=true}={}){
 const x=await purposeFixture(t),{f,first,human}=x,s=f.service;
 for(const p of [...s.data.projects])await s.putProject({revision:p.revision,externalNotifications:false},p.id);
 const p=await s.putProject({requestId:randomUUID(),name:'Recovery OFF'});await s.putProject({revision:p.revision,externalNotifications:false,leaderAgentId:null},p.id);
 assert(s.data.projects.every(p=>p.externalNotifications===false));
 f.agents[1].projectId=p.id;f.agents[3].projectId=p.id;
 const source=await s.send(f.agents[1].id,{mode:'conversation',requestId:randomUUID(),instruction:'対象Projectの基盤不整合を調査し元秘書へ復旧情報を届けてください'});await f.submit(source);
 const origin=await s.secretaryCommands.order(source.id,'基盤読取',f.agents[3].id);await f.complete(source);await s.tick();const wr=s.flow.run(origin.runId);await f.submit(wr);await s.flow.finish({humanRequestId:wr.humanRequestId,workId:wr.workId,runId:wr.id,operationId:randomUUID(),inputs:s.flow.inputs(wr.humanRequestId,wr.workId).filter(i=>!i.handledBy).map(i=>i.id),results:[]});await f.complete(wr);
 const c=s.conversations.record(source.conversationId),event=c.deliveries.find(e=>e.humanRequestId===origin.humanRequestId),actor=s.flow.run(event.runId);await f.submit(actor);
 const target={action:'inform',projectId:s.flow.root(first.humanRequestId).projectId,workId:first.workId,quote:source.instruction};
 const input={conversationId:c.id,actorRunId:actor.id,operationId:randomUUID(),instruction:'継続境界の確認結果です。元の人間指示と後着を自分で確認してください。',target};
 return {...x,s,source,origin,c,actor,input};
}
test('report uses existing queue once, OFF reply, ordinary followup preserves recipient permission',async t=>{
 const {f,s,first,actor,input}=await setup(t);const prior=s.flow.run(first.runId);await f.submit(prior);await f.complete(prior,'interrupted');
 // Clear the ordinary attention delivery before the information report.
 const attention=s.data.conversations.flatMap(c=>c.deliveries).find(e=>e.humanRequestId===first.humanRequestId&&e.kind==='attention');if(attention){const r=s.flow.run(attention.runId);await f.submit(r);await f.complete(r);}
 const auth=JSON.stringify(s.flow.root(first.humanRequestId).requestedBy.authorization);
 const sent=await s.conversations.input(input);assert.deepEqual(await s.conversations.input({...input,operationId:randomUUID()}),sent);
 const r=s.flow.run(sent.runId);assert(recoveryBinding(s,r));await f.complete(actor);await s.tick();await f.submit(r);
 for(const fn of [()=>s.secretaryCommands.order(r.id,'new'),()=>s.secretaryCommands.withdraw(r.id,undefined,'cancel'),()=>s.secretaryCommands.accept(r.id,'accept'),()=>s.conversations.input({...input,actorRunId:r.id,conversationId:r.conversationId,operationId:randomUUID()})])await assert.rejects(fn,/情報入力|許可|対象|正式配送済み成果/);
 const next=await s.secretaryCommands.followup(r.id,undefined,'元人間依頼の未完了分だけ続ける');assert.equal(next.workId,first.workId);assert.equal(JSON.stringify(s.flow.root(first.humanRequestId).requestedBy.authorization),auth);
 const n=new VillageNotifier({dir:s.dir,environment:{VILLAGE_OFFICE_URL:'http://village.test/agents'}});await n.init();n.deliveryGate=s.notifier.deliveryGate;let sends=0;n.send=async()=>{sends++;throw Error('禁止');};s.notifier=n;
 await f.complete(r);assert(r.notificationSuppressed||r.notification?.reason==='project-external-notifications-disabled');
assert.equal(sends,0);assert(s.conversations.get(input.conversationId).addressedInputs.find(x=>x.runId===r.id)?.answer);
 await s.tick();await f.submit(s.flow.run(next.runId));assert.equal(s.flow.run(next.runId).runModel.state.kind,'running');
 await f.restart();const fresh=f.service;assert.deepEqual(await fresh.conversations.input(input),sent);await assert.rejects(fresh.conversations.input({...input,operationId:randomUUID()}),/実行中/);
 assert.equal(fresh.data.runs.filter(e=>e.conversationSource?.kind==='agent').length,1);
});
test('material arrival does not freeze recipient authority; receipt, permission, cancellation and pending input fail closed',async t=>{
 const {f,s,first,actor,input}=await setup(t,{instruction:false});const sent=await s.conversations.input(input),r=s.flow.run(sent.runId);
 assert(inputScopesIntact(s,r));await f.complete(actor);await s.tick();await f.submit(r);
 // Receiver permission is no longer selected by sender.
 const q=s.flow.root(first.humanRequestId),old=q.requestedBy.authorization.quote;q.requestedBy.authorization.quote+='変更';assert(inputScopesIntact(s,r));q.requestedBy.authorization.quote=old;
 const from=s.conversations.record(input.conversationId),op=from.operations.find(o=>o.id===input.operationId);op.resolution.material.targetWorkId='other';assert(!inputScopesIntact(s,r));op.resolution.material.targetWorkId=first.workId;
 const origin=s.flow.root(op.resolution.material.originId),w=origin.requestGraph.nodes[0],state=w.state;w.state={kind:'withdrawn'};assert(!inputScopesIntact(s,r));w.state=state;
 await s.send(actor.agentId,{mode:'conversation',requestId:randomUUID(),instruction:'新しい判断が必要です'});assert(!inputScopesIntact(s,r));
});
test('source human, forged quote and arbitrary actions cannot authorize report forwarding',async t=>{
 const {s,source,input}=await setup(t);
 await assert.rejects(s.conversations.input({...input,actorRunId:source.id}),/実行中/);
 await assert.rejects(s.conversations.input({...input,target:{...input.target,quote:'偽の許可'}}),/連絡指示/);
 await assert.rejects(s.conversations.input({...input,target:{...input.target,actions:['continue']}}),/引数/);
});

test('report does not satisfy humanAfter, raw mutation is restricted, target status is bounded',async t=>{
 const {f,s,first,completeJob,actor,input}=await setup(t);
 const result=await completeJob(first);await s.secretaryCommands.accept(result.delivery.id,'完了確認');await f.complete(result.delivery);
 const sent=await s.conversations.input(input);await f.complete(actor);await s.tick();const r=s.flow.run(sent.runId);await f.submit(r);
 await assert.rejects(s.secretaryCommands.followup(r.id,undefined,'reportを新指示と扱う'),/判断より後/);
 const raw={conversationId:r.conversationId,actorRunId:r.id,operationId:randomUUID(),humanRequestId:first.humanRequestId,authorization:s.flow.root(first.humanRequestId).requestedBy.authorization,instruction:'操作'};
 await assert.rejects(s.conversations.amend(raw),/情報入力|許可|対象|正式配送済み成果/);await assert.rejects(s.conversations.job(raw),/情報入力|許可|対象|正式配送済み成果/);
 await assert.rejects(s.conversations.decide({...raw,decision:'accept',reason:'採用'}),/情報入力|許可|対象|正式配送済み成果/);
 const status=await s.secretaryCommands.status(r.id);assert.equal(status.purposes.length,1);assert.equal(status.purposes[0].id,first.humanRequestId);

});

test('queued continuation rechecks source cancellation and recipient permission',async t=>{
 const {f,s,first,actor,input}=await setup(t),prior=s.flow.run(first.runId);await f.submit(prior);await f.complete(prior,'interrupted');
 const att=s.data.conversations.flatMap(c=>c.deliveries).find(e=>e.humanRequestId===first.humanRequestId&&e.kind==='attention');if(att){const r=s.flow.run(att.runId);await f.submit(r);await f.complete(r);}
 const sent=await s.conversations.input(input);await f.complete(actor);await s.tick();const r=s.flow.run(sent.runId);await f.submit(r);
 const next=await s.secretaryCommands.followup(r.id,undefined,'既存人間指示の未完了分');
 const g=s.conversations.record(input.conversationId).operations.find(o=>o.id===input.operationId).resolution.material;
 const origin=s.flow.root(g.originId);origin.requestGraph.nodes[0].state={kind:'withdrawn'};
 await f.complete(r);await s.tick();const queued=s.flow.run(next.runId);assert.equal(queued.runModel.state.reason,'dispatch-boundary-changed');assert(!queued.runModel.facts.some(f=>f.type==='input'));
});

test('saved later normal conversation does not permanently revoke provenance',async t=>{
 const {f,s,source,actor,input}=await setup(t,{instruction:false});const sent=await s.conversations.input(input);await f.complete(actor);const r=s.flow.run(sent.runId);
 // Pure saved-provenance check, not a second live model execution.
 const h=structuredClone(source);h.id=randomUUID();h.conversationSequence=actor.conversationSequence+1;h.runModel.state={kind:'running'};s.data.runs.push(h);
 assert.throws(()=>recoveryBinding(s,r),/未処理/);h.runModel.state=structuredClone(source.runModel.state);assert(recoveryBinding(s,r));s.data.runs.pop();
 const n=new VillageNotifier({dir:s.dir,environment:{VILLAGE_OFFICE_URL:'http://village.test/agents'}});await n.init();n.deliveryGate=s.notifier.deliveryGate;let sends=0;n.send=async()=>{sends++;throw Error('禁止');};s.notifier=n;
 await s.tick();await f.submit(r);await f.complete(r);assert(s.conversations.get(r.conversationId).runs.find(x=>x.id===r.id).humanAnswer);assert.equal(r.notification.reason,'project-external-notifications-disabled');assert.equal(sends,0);
});

test('decision changes while information is queued preserve arrival, never grant humanAfter',async t=>{
 const {f,s,first,actor,input,completeJob}=await setup(t);
 const result=await completeJob(first),sent=await s.secretaryCommands.order(actor.id,input.instruction,undefined,input.target);
 const r=s.flow.run(sent.runId);await s.secretaryCommands.accept(result.delivery.id,'採用');await f.complete(result.delivery);
 assert(inputScopesIntact(s,r));await f.complete(actor);await s.tick();await f.submit(r);
 await assert.rejects(s.secretaryCommands.followup(r.id,undefined,'新指示ではない'),/判断より後/);
 // The same rule applies before the stopped/active fast paths, not only completed.
 const w=s.flow.root(first.humanRequestId).requestGraph.nodes[0],saved=w.state;w.state={kind:'active',review:[]};
 await assert.rejects(s.secretaryCommands.followup(r.id,undefined,'activeを口実に継続'),/判断より後/);w.state=saved;
});
test('withdrawn recipient work keeps queued information but cannot be reopened by it',async t=>{
 const {f,s,first,actor,input,human}=await setup(t);
 const cancelling=await s.send(human.agentId,{mode:'conversation',requestId:randomUUID(),instruction:'この仕事を取り下げます'});await f.submit(cancelling);
 const sent=await s.conversations.input(input),r=s.flow.run(sent.runId);
 await s.secretaryCommands.withdraw(cancelling.id,first.humanRequestId,'対象業務を取消');await f.complete(cancelling);
 assert(inputScopesIntact(s,r));await f.complete(actor);await s.tick();await f.submit(r);
 await assert.rejects(s.secretaryCommands.followup(r.id,undefined,'再開'),/取り下げ|終了済み/);
});
test('queued information detects payload, origin permission and destination changes before any send',async t=>{
 const {s,input}=await setup(t),sent=await s.conversations.input(input),r=s.flow.run(sent.runId),c=s.conversations.record(input.conversationId),op=c.operations.find(o=>o.id===input.operationId);
 const payload=op.payload;const changed=JSON.parse(payload);changed.input.instruction+='偽装';op.payload=JSON.stringify(changed);assert(!inputScopesIntact(s,r));op.payload=payload;
 const origin=s.flow.root(op.resolution.material.originId),instruction=origin.instruction;origin.instruction+='別目的';assert(!inputScopesIntact(s,r));origin.instruction=instruction;
 const to=s.conversations.record(r.conversationId),agent=to.agentId;to.agentId=randomUUID();assert(!inputScopesIntact(s,r));to.agentId=agent;
 assert(inputScopesIntact(s,r));
});
test('current human can send information; arbitrary program and received information cannot',async t=>{
 const {f,first}=await purposeFixture(t),s=f.service;
 for(const p of [...s.data.projects])await s.putProject({revision:p.revision,externalNotifications:false},p.id);
 const p=await s.putProject({requestId:randomUUID(),name:'Information OFF'});await s.putProject({revision:p.revision,externalNotifications:false},p.id);assert.equal(s.data.projects.find(x=>x.id===p.id).externalNotifications,false);f.agents[1].projectId=p.id;
 const human=await s.send(f.agents[1].id,{mode:'conversation',requestId:randomUUID(),instruction:'この対象仕事の秘書へ調査結果を知らせてください'});await f.submit(human);
 const target={action:'inform',projectId:s.flow.root(first.humanRequestId).projectId,workId:first.workId,quote:human.instruction},input={conversationId:human.conversationId,actorRunId:human.id,operationId:randomUUID(),instruction:'資料',target};
 const sent=await s.secretaryCommands.order(human.id,'資料',undefined,target);assert(sent.runId);assert.equal(sent.workId,input.target.workId);
 const kind=human.conversationSource.kind;human.conversationSource.kind='program';
 await assert.rejects(s.conversations.input({...input,actorRunId:human.id,target,operationId:randomUUID()}),/正式結果配送/);human.conversationSource.kind=kind;
});
