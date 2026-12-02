import {selfCheckPresentation} from '../server/self-check-presentation.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {verdict,capabilityVerdict,reconcileEpisodes} from '../server/self-check.mjs';
import {reconcileDiagnosticReservation,diagnosticInputsIntact} from '../server/self-check-reservation.mjs';
import {fixture} from './inbox-fixture.js';
const handle=(s,r)=>s.flow.respond({humanRequestId:r.humanRequestId,workId:r.workId,runId:r.id,operationId:randomUUID(),inputs:s.flow.inputs(r.humanRequestId,r.workId).filter(i=>!i.handledBy&&!i.retiredBy&&i.attempts.includes(r.id)).map(i=>i.id),results:[]});
const bad=(at=100)=>({id:'connection',root:'host',state:'abnormal',observedAt:at});
test('four verdicts, expiry, required feature and no version-only compatibility',()=>{
 const v={id:'x',subject:'host',at:100,value:true,ok:Boolean};assert.equal(verdict(v,101).state,'healthy');assert.equal(verdict({...v,value:false},101).state,'abnormal');assert.equal(verdict({...v,value:undefined},101).state,'unconfirmed');assert.equal(verdict({...v,applicable:false},101).state,'not-applicable');assert.equal(verdict(v,100000).state,'unconfirmed');assert.equal(capabilityVerdict({subject:'host',at:100,value:{version:100}},'initialCodexLaunch',100).state,'abnormal');
});
test('root aggregation, cache reread cannot resolve, recurrence does not consume old report',()=>{
 let e=reconcileEpisodes({},[bad(),{...bad(),id:'runtime'}],100);assert.equal(Object.keys(e).length,1);e.host.deliveryId='old';
 const good=at=>({...bad(at),state:'healthy'});e=reconcileEpisodes(e,[good(101),{...good(101),id:'runtime'}],101);e=reconcileEpisodes(e,[good(101)],40000);assert(!e.host.resolvedAt);e=reconcileEpisodes(e,[good(40000),{...good(40000),id:'runtime'}],40000);assert(e.host.resolvedAt);e=reconcileEpisodes(e,[bad(50000)],50000);assert.equal(e.host.number,2);assert.equal(e.host.deliveryId,undefined);
});
async function setup(t,{wait=true}={}){
 const f=await fixture(t,{commonRequests:true}),s=f.service,p=await s.putProject({requestId:randomUUID(),name:'診断'});for(const a of f.agents)a.projectId=p.id;await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id},p.id);
 const human=await s.send(f.agents[0].id,{mode:'conversation',instruction:'村を読取診断し報告する仕事を進めて',requestId:randomUUID()});await f.submit(human);
 const receipt=await s.conversations.job({conversationId:human.conversationId,actorRunId:human.id,operationId:randomUUID(),instruction:'村の診断・読取・報告だけ',diagnostic:true,authorization:{runId:human.id,quote:human.instruction}});
 const r=s.flow.run(receipt.runId);await s.tick();await f.submit(r);const q=s.flow.root(r.humanRequestId),w=s.flow.work(q,r.workId);const arm=run=>s.flow.selfResume({humanRequestId:q.id,workId:w.id,actorRunId:run.id,operationId:randomUUID(),expectedVersion:w.selfResume?.version||0,event:'self-check',at:null,text:'村の診断だけを確認'});await arm(r);if(wait){await handle(s,r);await f.complete(r);}return {...f,s,r,q,w,arm,human};
}
test('normal means zero model starts; duplicate event has one program input and rearm retains monitoring',async t=>{
 const {s,r,q,w,arm,...f}=await setup(t);const count=f.sent.length;await s.flow.reporting.expire();assert.equal(f.sent.length,count);
 await Promise.all([reconcileDiagnosticReservation(s,q,w,[bad()],Date.now()),reconcileDiagnosticReservation(s,q,w,[bad()],Date.now())]);assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);assert.equal(w.inbox.find(i=>i.diagnostic).source.actor,'program');await s.tick();const next=s.flow.run(w.currentRunId);assert.notEqual(next.id,r.id);await f.submit(next);
 await assert.rejects(handle(s,next),/イベント待ち/);await arm(next);await handle(s,next);await f.complete(next);assert.equal(w.state.kind,'active');assert.equal(w.selfResume.current.status,'scheduled');await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);
});
test('failed save rolls back claim and input; retry observes one durable input',async t=>{
 const {s,q,w}=await setup(t),save=s.store.save.bind(s.store);s.store.save=async()=>{throw Error('disk');};await assert.rejects(reconcileDiagnosticReservation(s,q,w,[bad()],Date.now()));assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);s.store.save=save;await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);
});
test('permission changed after event and assignee change both reject before dispatch',async t=>{
 const {s,q,w}=await setup(t);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());const input=w.inbox.find(i=>i.diagnostic),r={humanRequestId:q.id,workId:w.id,inboxBatch:[input.id]};assert(diagnosticInputsIntact(s,r));q.instruction+=' changed';assert(!diagnosticInputsIntact(s,r));
});
test('unhandled normal diagnostic report is not automatically redelivered',async t=>{
 const {s,q,w,...f}=await setup(t);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);const count=f.sent.length;await f.complete(r);await s.tick();assert.equal(f.sent.length,count);assert.equal(w.inbox.find(i=>i.diagnostic).attempts.length,1);
 await assert.rejects(s.flow.withdrawChild({humanRequestId:q.id,workId:'unrelated',actorRunId:r.id,operationId:randomUUID()}),/読取/);
 await assert.rejects(s.flow.finish({humanRequestId:q.id,workId:w.id,runId:r.id,operationId:randomUUID(),inputs:[],results:[{requestId:'child'}]}),/読取/);
});

test('permission revocation after receipt cannot be rebound by rearming',async t=>{
 const {s,q,w,arm,...f}=await setup(t);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);q.instruction='診断許可を撤回';await assert.rejects(arm(r),/元許可/);
});
test('pause rechecked inside transaction prevents a queued diagnostic claim',async t=>{
 const {s,q,w}=await setup(t);s.selfCheck={paused:true};await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);delete s.selfCheck;
});
test('pending different root stays visible during investigation; rearm delivers it once',async t=>{
 const {s,q,w,arm,...f}=await setup(t);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);
 await reconcileDiagnosticReservation(s,q,w,[bad(),{...bad(),root:'other-host'}],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);assert.equal(w.selfResume.diagnostics.episodes['other-host'].deliveryId,undefined);
 await arm(r);await handle(s,r);await f.complete(r);await reconcileDiagnosticReservation(s,q,w,[bad(),{...bad(),root:'other-host'}],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,2);assert(w.selfResume.diagnostics.episodes['other-host'].deliveryId);
});
test('hourly cap retains unclaimed evidence for later inspection',async t=>{
 const {s,q,w}=await setup(t),now=Date.now();w.selfResume.diagnostics.deliveries=[now-4,now-3,now-2,now-1];await reconcileDiagnosticReservation(s,q,w,[bad()],now);assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);assert.equal(w.selfResume.diagnostics.episodes.host.deliveryId,undefined);
});
test('rearm receipt is idempotent and own reservation replacement is not permission revocation',async t=>{
 const {s,q,w,...f}=await setup(t);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);
 const x={humanRequestId:q.id,workId:w.id,actorRunId:r.id,operationId:randomUUID(),expectedVersion:w.selfResume.version,event:'self-check',at:null,text:'診断だけ'};
 const one=await s.flow.selfResume(x);assert.deepEqual(await s.flow.selfResume(x),one);await s.flow.selfResume({...x,operationId:randomUUID(),expectedVersion:w.selfResume.version});q.instruction='取消';await assert.rejects(s.flow.selfResume({...x,operationId:randomUUID(),expectedVersion:w.selfResume.version}),/元許可/);
});
test('unchanged healthy tick does not checkpoint or save village history',async t=>{
 const {s,q,w}=await setup(t);let writes=0,checkpoints=0;const persist=s.persist.bind(s),save=s.save.bind(s);
 s.persist=(...args)=>{checkpoints++;return persist(...args);};s.save=(...args)=>{writes++;return save(...args);};
 await reconcileDiagnosticReservation(s,q,w,[],Date.now());await reconcileDiagnosticReservation(s,q,w,[],Date.now());assert.equal(checkpoints,0);assert.equal(writes,0);
});
test('ordinary work cannot self-subscribe even when its text mentions diagnosis or claims a diagnostic flag',async t=>{
 const f=await fixture(t,{commonRequests:true}),s=f.service,r=await s.send(f.agents[2].id,{requestId:randomUUID(),instruction:'村の診断をしたい',diagnostic:true});await f.submit(r);
 await assert.rejects(s.flow.selfResume({humanRequestId:r.humanRequestId,workId:r.workId,actorRunId:r.id,operationId:randomUUID(),expectedVersion:0,event:'self-check',at:null,text:'診断'}),/診断目的の登録/);
 await assert.rejects(s.secretaryCommands.order(r.id,'診断',f.agents[3].id,undefined,true),/処理中の秘書/);
});
test('registered diagnosis is bound to its human source and named root assignee, not inherited by another work',async t=>{
 const {s,q,w,human}=await setup(t);const {diagnosticPurposeValid}=await import('../server/self-check-reservation.mjs');assert(diagnosticPurposeValid(s,q,w));
 assert(!diagnosticPurposeValid(s,q,{...w,parentId:w.id}));assert(!diagnosticPurposeValid(s,q,{...w,assignee:'someone-else'}));
 human.conversationSource={kind:'agent'};assert(!diagnosticPurposeValid(s,q,w));await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);
});
test('normal secretary CLI explicitly registers diagnosis without changing ordinary order semantics',async t=>{
 const {s,human,...f}=await setup(t);const {VillageOperations}=await import('../server/operations.mjs');const cli=new VillageOperations({dir:f.options.dir},null,{direct:s});
 const argv=['order','--run',human.id,'--diagnostic','村の読取調査を登録'];const first=await cli.execute(argv);assert.equal(first.ok,true,first.error);const again=await cli.execute(argv);assert.deepEqual(again.result,first.result);
 const r=s.flow.run(first.result.runId),q=s.flow.root(r.humanRequestId),w=s.flow.work(q,r.workId);assert.equal(w.metadata.diagnosticPurpose.humanRunId,human.id);
 const ordinary=await cli.execute(['order','--run',human.id,'通常の調査']);assert.equal(ordinary.ok,true,ordinary.error);const or=s.flow.run(ordinary.result.runId);assert.equal(s.flow.work(s.flow.root(or.humanRequestId),or.workId).metadata?.diagnosticPurpose,undefined);
});
test('ordinary human conversation preserves waiting, incident delivery and rearm; receipt tampering rejects',async t=>{
 const {s,q,w,arm,...f}=await setup(t);
 for(const instruction of ['ありがとう','別の話'])await s.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction});
 await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);assert(diagnosticInputsIntact(s,r));await arm(r);await handle(s,r);await f.complete(r);assert.equal(w.selfResume.current.status,'scheduled');
 const c=s.conversations.record(q.conversationId),receipt=c.operations.find(o=>o.receipt?.humanRequestId===q.id);receipt.payload=JSON.stringify({...JSON.parse(receipt.payload),input:{diagnostic:false}});const {diagnosticPurposeValid}=await import('../server/self-check-reservation.mjs');assert(!diagnosticPurposeValid(s,q,w));
});
test('formal reservation cancellation prevents firing',async t=>{
 const {s,r,q,w,...f}=await setup(t,{wait:false});await s.flow.selfResume({humanRequestId:q.id,workId:w.id,actorRunId:r.id,operationId:randomUUID(),expectedVersion:w.selfResume.version,at:null});await handle(s,r);await f.complete(r);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);
});
for(const queued of [false,true])test('formal diagnostic withdrawal rejects '+(queued?'queued acceptance':'firing'),async t=>{
 const {s,q,w,human}=await setup(t);if(queued)await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());
 await s.conversations.withdraw({conversationId:q.conversationId,actorRunId:human.id,operationId:randomUUID(),humanRequestId:q.id,instruction:'診断運用を停止',authorization:{runId:human.id,quote:human.instruction}});
 if(queued){const i=w.inbox.find(i=>i.diagnostic);assert(!diagnosticInputsIntact(s,{humanRequestId:q.id,workId:w.id,inboxBatch:[i.id]}));}else{await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());assert.equal(w.inbox.filter(i=>i.diagnostic).length,0);}
});

test('presentation follows actual diagnostic authority and reservation, not old registrations',async t=>{
 const {s,q,w,arm,...f}=await setup(t);const regs=new Map([[q.id,w.id]]),show=()=>selfCheckPresentation(s,regs,[],new Map());
 // The fixture secretary is currently observed; use its existing fresh observation.
 let p=show();assert.equal(p.investigations[0].state,'waiting');assert.equal(p.notices.length,0);
 await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const r=s.flow.run(w.currentRunId);await f.submit(r);
 p=show();assert.equal(p.investigations[0].state,'working');assert.equal(p.notices.length,0);
 const secretary=s.data.agents.find(a=>a.id===s.data.conversations.find(c=>c.id===q.conversationId).agentId);secretary.deletedAt='test-retired';p=show();assert.equal(p.investigations[0].state,'report-unconfirmed');assert.equal(p.notices[0].kind,'reporting');delete secretary.deletedAt;
 q.instruction+=' invalidated';p=show();assert.equal(p.investigations[0].state,'unconfirmed');assert.equal(p.notices[0].kind,'reporting');
});
