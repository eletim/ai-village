import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {VillageNotifier} from '../server/notifier.mjs';
import {fixture} from './inbox-fixture.js';
import {reconcileDiagnosticReservation} from '../server/self-check-reservation.mjs';
import {diagnosticReports} from '../server/diagnostic-reports.mjs';
import {conversationNotification} from '../server/conversation-notification.mjs';
const handle=(s,r)=>s.flow.respond({humanRequestId:r.humanRequestId,workId:r.workId,runId:r.id,operationId:randomUUID(),inputs:s.flow.inputs(r.humanRequestId,r.workId).filter(i=>!i.handledBy&&!i.retiredBy&&i.attempts.includes(r.id)).map(i=>i.id),results:[]});
const bad=()=>({id:'connection',root:'owned-host',state:'abnormal',observedAt:Date.now()});
async function setup(t,{wait=true}={}){
 const f=await fixture(t,{commonRequests:true}),s=f.service,p=await s.putProject({requestId:randomUUID(),name:'診断'});for(const a of f.agents)a.projectId=p.id;await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id,externalNotifications:false},p.id);assert.equal(s.data.projects.find(x=>x.id===p.id).externalNotifications,false);
 const human=await s.send(f.agents[0].id,{mode:'conversation',instruction:'村を読取診断し報告する仕事を進めて',requestId:randomUUID()});await f.submit(human);
 const receipt=await s.conversations.job({conversationId:human.conversationId,actorRunId:human.id,operationId:randomUUID(),instruction:'村の診断・読取・報告だけ',diagnostic:true,authorization:{runId:human.id,quote:human.instruction}});
 const r=s.flow.run(receipt.runId);await s.tick();await f.submit(r);const q=s.flow.root(r.humanRequestId),w=s.flow.work(q,r.workId);const arm=run=>s.flow.selfResume({humanRequestId:q.id,workId:w.id,actorRunId:run.id,operationId:randomUUID(),expectedVersion:w.selfResume?.version||0,event:'self-check',at:null,text:'村の診断だけを確認'});await arm(r);if(wait){await handle(s,r);await f.complete(r);}return {...f,s,r,q,w,arm,human};
}

async function incident(t,rows=[bad()]){const x=await setup(t),{s,q,w}=x;await x.complete(x.human);await reconcileDiagnosticReservation(s,q,w,rows,Date.now());await s.tick();const run=s.flow.run(w.currentRunId);await x.submit(run);return {...x,run};}
const args=(q,w,r)=>({humanRequestId:q.id,workId:w.id,actorRunId:r.id,operationId:randomUUID(),kind:'progress',text:'所有対象の異常を確認。修復せず状況を報告。'});
test('diagnostic progress reaches one normal secretary report delivery; rearm/restart do not repeat',async t=>{
 const x=await incident(t),{s,q,w,run}=x;const n=new VillageNotifier({dir:s.dir,environment:{VILLAGE_OFFICE_URL:'http://village.test/agents'}});await n.init();n.deliveryGate=s.notifier.deliveryGate;let sends=0;n.send=async()=>{sends++;throw Error('外部送信禁止');};s.notifier=n;const a=args(q,w,run);const report=await s.flow.reporting.report(a);assert.deepEqual(await s.flow.reporting.report(a),report);
 await x.arm(run);await handle(s,run);await x.complete(run);
 const c=s.conversations.record(q.conversationId),events=c.deliveries.filter(e=>e.humanRequestId===q.id);assert.equal(events.length,1);assert.equal(events[0].id,'report:'+report.id);assert.equal(events[0].kind,'important-change');assert.equal(events[0].material.diagnostic.episodes.length,1);
 const secretary=s.flow.run(events[0].runId);assert.equal(secretary.requiresPurposeDecision,undefined);assert.equal(secretary.conversationSource.kind,'program');assert.equal(w.state.kind,'active');assert.equal(w.conversationWait,undefined);assert.equal(w.selfResume.current.status,'scheduled');
 await x.submit(secretary);await x.complete(secretary);assert.equal(conversationNotification(s.data,secretary).reason,'work-report');assert.equal(secretary.notification.reason,'project-external-notifications-disabled');assert.equal(sends,0);assert.equal(s.conversations.get(q.conversationId).runs.find(r=>r.id===secretary.id).humanAnswer,'Final '+secretary.id);
 const resumed=await x.restart();await resumed.tick();await resumed.tick();const cq=resumed.conversations.record(q.conversationId);assert.equal(cq.deliveries.filter(e=>e.humanRequestId===q.id).length,1);assert.equal(resumed.flow.root(q.id).requestGraph.nodes[0].selfResume.current.status,'scheduled');
});
test('same incident with another report operation does not double deliver; unrelated human does not erase it',async t=>{
 const x=await incident(t),{s,q,w,run}=x;await s.flow.reporting.report(args(q,w,run));await s.flow.reporting.report({...args(q,w,run),text:'同じ異常の追記'});assert.equal(diagnosticReports(s,q,w).length,1);
 await s.send(x.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'ありがとう'});assert.equal(diagnosticReports(s,q,w).length,1);
});
test('initial waiting/ordinary progress and forged report receipt are not anomaly deliveries',async t=>{
 const x=await setup(t,{wait:false}),{s,q,w,r}=x;await s.flow.reporting.report(args(q,w,r));assert.deepEqual(diagnosticReports(s,q,w),[]);
 await handle(s,r);await x.complete(r);await reconcileDiagnosticReservation(s,q,w,[bad()],Date.now());await s.tick();const run=s.flow.run(w.currentRunId);await x.submit(run);const report=await s.flow.reporting.report(args(q,w,run));assert.equal(diagnosticReports(s,q,w).length,1);
 const operation=q.requestGraph.operations.find(o=>o.receipt?.id===report.id),saved=operation.receipt;operation.receipt={...saved,text:'改変'};assert.deepEqual(diagnosticReports(s,q,w),[]);operation.receipt=saved;
 const registration=w.metadata.diagnosticPurpose;delete w.metadata.diagnosticPurpose;assert.deepEqual(diagnosticReports(s,q,w),[]);w.metadata.diagnosticPurpose=registration;
 q.integrity={reason:'hold'};assert.deepEqual(diagnosticReports(s,q,w),[]);delete q.integrity;w.state={kind:'withdrawn'};assert.deepEqual(diagnosticReports(s,q,w),[]);
});
test('previously persisted report is delivered after upgrade without another diagnostic run; contract3 preserves meaning',async t=>{
 const x=await incident(t),{s,q,w,run}=x;const settle=s.conversations.settle.bind(s.conversations);s.conversations.settle=root=>root.id===q.id?false:settle(root);
 const report=await s.flow.reporting.report(args(q,w,run));await x.arm(run);await handle(s,run);await x.complete(run);
 const c=s.conversations.record(q.conversationId);assert.equal(c.deliveries.filter(e=>e.humanRequestId===q.id).length,0);const count=w.runIds.length;
 const secretaryAgent=s.agent(c.agentId);secretaryAgent.inputEnvelope.contract=3;secretaryAgent.inputEnvelope.hash=createHash('sha256').update(s.startupInstructions(secretaryAgent)).digest('hex');await s.save();
 const upgraded=await x.restart();await upgraded.tick();const events=upgraded.conversations.record(c.id).deliveries.filter(e=>e.humanRequestId===q.id);assert.equal(events.length,1);assert.equal(events[0].id,'report:'+report.id);
 const secretary=upgraded.flow.run(events[0].runId);assert.match(secretary.instruction,/村の異常診断の報告/);assert.match(secretary.instruction,/待機を維持/);assert.doesNotMatch(secretary.instruction,/人間がこの仕事を終了/);assert.equal(secretary.requiresPurposeDecision,undefined);
 assert.equal(upgraded.flow.root(q.id).requestGraph.nodes[0].runIds.length,count);await upgraded.tick();assert.equal(upgraded.conversations.record(c.id).deliveries.filter(e=>e.humanRequestId===q.id).length,1);
});

test('execution-boundary incident reaches secretary humanAnswer through OFF common report path',async t=>{
 const row={id:'execution-boundary',subject:'owned-agent',root:'owned-agent',state:'abnormal',observedAt:Date.now(),facts:{reason:'stale-busy-after-native-terminal'}};
 const x=await incident(t,[row]),{s,q,w,run}=x;
 const n=new VillageNotifier({dir:s.dir,environment:{VILLAGE_OFFICE_URL:'http://village.test/agents'}});await n.init();n.deliveryGate=s.notifier.deliveryGate;let sends=0;n.send=async()=>{sends++;throw Error('禁止');};s.notifier=n;
 const report=await s.flow.reporting.report(args(q,w,run));await x.arm(run);await handle(s,run);await x.complete(run);
 const c=s.conversations.record(q.conversationId),e=c.deliveries.find(e=>e.id==='report:'+report.id);assert(e);assert(e.material.diagnostic.episodes.some(e=>e.key==='owned-agent'));assert(w.selfResume.diagnostics.episodes['owned-agent'].checks.includes('execution-boundary:owned-agent'));
 const secretary=s.flow.run(e.runId);await x.submit(secretary);await x.complete(secretary);assert(s.conversations.get(q.conversationId).runs.find(r=>r.id===secretary.id).humanAnswer);assert.equal(secretary.notification.reason,'project-external-notifications-disabled');assert.equal(sends,0);
 await s.tick();assert.equal(c.deliveries.filter(e=>e.id==='report:'+report.id).length,1);assert.equal(w.state.kind,'active');assert.equal(w.selfResume.current.status,'scheduled');
});
