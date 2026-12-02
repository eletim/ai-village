import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './inbox-fixture.js';
import {purposeFixture,acceptDelivery} from './purpose-fixture.js';
import {agentChange} from '../server/agent-lifecycle.mjs';
import {stopProcessesScript} from '../server/processes.mjs';
import {diagnosticAuthority,reconcileDiagnosticReservation} from '../server/self-check-reservation.mjs';
import {VillageOperations} from '../server/operations.mjs';
for(const fromResult of [false,true])test(`diagnostic authority survives two formal handovers, deletion and restart; result=${fromResult}`,async t=>{
 let f,s,human,actor,receipt;
 if(fromResult){const x=await purposeFixture(t);f=x.f;s=f.service;human=x.human;actor=(await x.completeJob(x.first)).delivery;const cli=new VillageOperations({dir:f.options.dir},null,{direct:s});const v=await cli.execute(['order','--run',actor.id,'--diagnostic','診断運用']);assert(v.ok,v.error);receipt=v.result;}
 else{f=await fixture(t,{commonRequests:true});s=f.service;const p=await s.putProject({requestId:randomUUID(),name:'diagnosis'});for(const a of f.agents)a.projectId=p.id;await s.putProject({revision:p.revision,leaderAgentId:f.agents[2].id},p.id);human=await s.send(f.agents[0].id,{mode:'conversation',requestId:randomUUID(),instruction:'村を診断し報告して'});await f.submit(human);actor=human;receipt=await s.conversations.job({conversationId:human.conversationId,actorRunId:human.id,operationId:randomUUID(),instruction:'診断運用',diagnostic:true,authorization:{runId:human.id,quote:human.instruction}});}
 const r=s.flow.run(receipt.runId);await s.tick();await f.submit(r);let q=s.flow.root(r.humanRequestId),w=s.flow.work(q,r.workId);
 await s.flow.selfResume({humanRequestId:q.id,workId:w.id,actorRunId:r.id,operationId:randomUUID(),expectedVersion:0,event:'self-check',at:null,text:'診断待機'});
 await s.flow.respond({humanRequestId:q.id,workId:w.id,runId:r.id,operationId:randomUUID(),inputs:s.flow.inputs(q.id,w.id).filter(i=>i.attempts.includes(r.id)).map(i=>i.id),results:[]});await f.complete(r);if(fromResult)await acceptDelivery(f,actor);await f.complete(actor);
 const original=JSON.stringify([q.requestedBy,w.metadata.diagnosticPurpose,w.selfResume.diagnostics.binding]);assert(diagnosticAuthority(s,q,w,w.selfResume.diagnostics.binding));
 const leader=f.agents[3],p=s.data.projects.find(p=>p.id===f.agents[0].projectId);await s.putProject({revision:p.revision,leaderAgentId:leader.id},p.id);
 const admin=await s.flow.start(leader.id,{requestId:randomUUID(),instruction:'authorized handover'});await s.flow.dispatchReady();await f.submit(admin);
 const third={...structuredClone(f.agents[1]),id:randomUUID(),workspaceId:'third-'+randomUUID(),name:'Third secretary'};third.agentModel.id=third.id;delete third.executionObservation;s.data.agents.push(third);await s.save();
 for(const [old,target] of [[f.agents[0],f.agents[1]],[f.agents[1],third]]){
  agentChange(old,{type:'stop',actor:'human'});agentChange(old,{type:'observe',actor:'program',observation:{connected:true,process:'absent',activity:'unknown',canSteer:false}});old.processVerification={remainingOwned:0};old.ownedProcesses=[{pid:123,start:'owned-fixture'}];old.terminatedAt=new Date().toISOString();await s.save();
  const plan=s.secretaryHandoverPlan(old.id,target.id);await s.handoverSecretary(old.id,{operationId:randomUUID(),actorRunId:admin.id,targetAgentId:target.id,planHash:plan.planHash,reason:'authorized fixture'});
  assert(diagnosticAuthority(s,q,w,w.selfResume.diagnostics.binding));
  const execute=s.execute.bind(s);s.execute=async(a,args)=>a.id===old.id&&args[0]==='purplemux'&&args[2]==='list'?JSON.stringify({tabs:[]}):a.id===old.id&&args[0]==='python3'&&args[2]===stopProcessesScript?JSON.stringify({remainingOwned:0}):execute(a,args);
  assert.equal((await s.deleteAgent(old.id,{operationId:randomUUID(),revision:old.metadataRevision})).status,'deleted');
 }
 s=await f.restart();q=s.flow.root(q.id);w=s.flow.work(q,w.id);assert.equal(JSON.stringify([q.requestedBy,w.metadata.diagnosticPurpose,w.selfResume.diagnostics.binding]),original);assert(diagnosticAuthority(s,q,w,w.selfResume.diagnostics.binding));
 const c=s.conversations.record(human.conversationId);await assert.rejects(s.conversations.job({conversationId:c.id,actorRunId:actor.id,operationId:randomUUID(),instruction:'forged current actor',diagnostic:true,authorization:q.requestedBy.authorization}));
 for(const mutate of [d=>d.conversations.find(v=>v.id===c.id).handoverHistory[0].historicalRunIds=[],d=>d.agents.find(a=>a.id===third.id).projectId='other',d=>d.conversations.find(v=>v.id===c.id).operations=[],d=>d.requests.find(v=>v.id===q.id).instruction+=' altered',d=>d.requests.find(v=>v.id===q.id).requestGraph.nodes[0].state={kind:'withdrawn'}]){
  const data=structuredClone(s.data);mutate(data);const fake={data,flow:{run:id=>data.runs.find(r=>r.id===id)}},root=data.requests.find(v=>v.id===q.id),work=root.requestGraph.nodes.find(v=>v.id===w.id);assert.equal(diagnosticAuthority(fake,root,work,work.selfResume.diagnostics.binding),false);
 }
 const before=w.inbox.length,bad={id:'connection',root:'host',state:'abnormal',observedAt:Date.now()};await reconcileDiagnosticReservation(s,q,w,[bad],Date.now());await reconcileDiagnosticReservation(s,q,w,[bad],Date.now());assert.equal(w.inbox.length,before+1);assert.equal(w.inbox.filter(i=>i.diagnostic).length,1);
});
