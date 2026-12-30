import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {readFile} from 'node:fs/promises';import {join} from 'node:path';
import {fixture} from './inbox-fixture.js';import {AttachmentStore} from '../server/attachments.mjs';import {recoveryRead,recoveryWrite,recoveryList} from '../server/result-recovery.mjs';import {changeRun} from '../server/run-lifecycle.mjs';
const exec=promisify(execFile);
async function setup(t){
 const f=await fixture(t,{workContract:6});const p=await f.service.putProject({requestId:randomUUID(),name:'Recovery fixture'});for(const a of f.agents)a.projectId=p.id;
 const started=await f.service.flow.start(f.agents[0].id,{requestId:randomUUID(),instruction:'Create exactly one external artifact'});await f.service.tick();const root=f.service.flow.run(started.id);await f.submit(root);
 const task=await f.delegate(root,f.agents[2]);await f.service.tick();const old=f.service.flow.run(task.currentRunId);await f.submit(old);
 const file=join(f.options.dir,'external-artifact.json'),count=join(f.options.dir,'external-count.txt');
 await exec('python3',['-c',"import sys,json;open(sys.argv[1],'x').write(json.dumps({'result':42}));open(sys.argv[2],'x').write('1')",file,count]);
 // External operation committed; its response is lost before the Village result save.
 changeRun(old,{type:'lost',actor:'program',at:Date.now(),reason:'transport-lost'});await f.service.save();await f.restart();
 const d=f.service;d.agent(f.agents[0].id).deletedAt=new Date().toISOString();d.agent(f.agents[2].id).deletedAt=new Date().toISOString();
 const next=await d.send(f.agents[1].id,{mode:'conversation',requestId:randomUUID(),instruction:'Recover prior evidence without executing again'});await d.tick();const secretary=d.flow.run(next.id);await f.submit(secretary);
 const attachments=new AttachmentStore(f.options.dir);await attachments.init();d.attachments=attachments;const artifact=await attachments.save(await readFile(file),'artifact.json','application/json');await d.save();
 const target={humanRequestId:old.humanRequestId,workId:old.workId,targetRunId:old.id};
 const input=extra=>{const v=recoveryRead(f.service,target);return {...target,actorRunId:secretary.id,operationId:randomUUID(),revision:v.revision,boundary:v.boundary,identityHash:v.identityHash,...extra};};
 return {f,p,old,root,secretary,target,input,artifact,file,count,attachments};
}
test('external effect once, restart + successor secretary + reversed/duplicate late reports preserve evidence only',async t=>{
 const x=await setup(t),{f}=x;const runs=JSON.stringify(f.service.data.runs),sent=f.sent.length,notifications=f.notifications.length;const q=f.service.flow.root(x.target.humanRequestId),workBefore=JSON.stringify(q.requestGraph);
 assert(recoveryList(f.service,{projectId:x.p.id}).items.some(r=>r.targetRunId===x.old.id&&r.agentDeleted));
 const artifact=await recoveryWrite(f.service,'append',x.input({source:'artifact',attachmentId:x.artifact.id,note:'Read external artifact created before response loss'}));
 const report=await recoveryWrite(f.service,'append',x.input({source:'report',reportedByRunId:x.old.id,note:'Late completion report 2 arrived before report 1'}));
 await recoveryWrite(f.service,'append',x.input({source:'report',reportedByRunId:x.old.id,note:'Earlier completion report 1 arrives later'}));
 const dup=await recoveryWrite(f.service,'append',x.input({source:'report',reportedByRunId:x.old.id,note:'Late completion report 2 arrived before report 1'}));assert(dup.duplicate);assert.equal(dup.eventId,report.eventId);
 assert.equal(JSON.parse(await x.attachments.content(x.artifact.id)).result,42);
 const decision=x.input({candidateIds:[artifact.eventId],assessment:'confirmed',reason:'Artifact value 42 satisfies reviewed output requirement',verified:['artifact result is 42'],missing:[]});const receipt=await recoveryWrite(f.service,'decide',decision);assert.deepEqual(await recoveryWrite(f.service,'decide',decision),receipt);
 assert.equal(JSON.stringify(f.service.data.runs),runs);assert.equal(JSON.stringify(q.requestGraph),workBefore);assert.equal(f.sent.length,sent);assert.equal(f.notifications.length,notifications);
 await f.restart();f.service.attachments=x.attachments;const view=recoveryRead(f.service,x.target);assert.equal(view.events.length,4);assert.equal(view.events.at(-1).assessment,'confirmed');assert.equal(view.events.at(-1).appliesToCurrent,false);assert.equal(await readFile(x.count,'utf8'),'1');assert.equal(view.runState.kind,x.old.runModel.state.kind);
});
test('withdrawal and reassignment remain authoritative; stale versions, wrong actors and missing proof never restore authority',async t=>{
 const x=await setup(t),{f}=x,q=f.service.flow.root(x.target.humanRequestId),w=f.service.flow.work(q,x.target.workId);
 const stale=x.input({source:'report',note:'old report'});w.state={kind:'withdrawn',reason:'human'};w.assignee=f.agents[3].id;await f.service.save();await assert.rejects(recoveryWrite(f.service,'append',stale));
 const p=await recoveryWrite(f.service,'append',x.input({source:'report',note:'I finished everything',identityHash:'wrong-generation'}));
 const d=await recoveryWrite(f.service,'decide',x.input({candidateIds:[p.eventId],assessment:'confirmed',reason:'Unverified late claim',verified:['claim'],missing:[]}));
 const view=recoveryRead(f.service,x.target);assert.equal(view.events.find(e=>e.id===d.eventId).assessment,'unknown');assert.equal(w.state.kind,'withdrawn');assert.equal(w.assignee,f.agents[3].id);
 await assert.rejects(recoveryWrite(f.service,'append',x.input({actorRunId:x.old.id,source:'report',note:'old worker cannot self authorize'})));
 await assert.rejects(recoveryWrite(f.service,'append',x.input({actorRunId:x.root.id,source:'report',note:'old secretary cannot self authorize'})));
});
test('concurrent CAS, failed save rollback and restart leave prior receipts formally readable',async t=>{
 const x=await setup(t),{f}=x;
 const a=x.input({source:'report',note:'candidate A'}),b={...a,operationId:randomUUID(),note:'candidate B'};
 const results=await Promise.allSettled([recoveryWrite(f.service,'append',a),recoveryWrite(f.service,'append',b)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const before=recoveryRead(f.service,x.target),write=f.service.store.write;
 f.service.store.write=async()=>{throw Error('disk failure');};await assert.rejects(recoveryWrite(f.service,'append',x.input({source:'artifact',attachmentId:x.artifact.id,note:'save failure'})),/disk failure/);f.service.store.write=write;
 assert.deepEqual(recoveryRead(f.service,x.target),before);await f.restart();f.service.attachments=x.attachments;assert.deepEqual(recoveryRead(f.service,x.target),before);
 assert.equal(await readFile(x.count,'utf8'),'1');
});
test('absent artifact and normal native exit are not achievement or proof of nonexecution',async t=>{
 const x=await setup(t);const c=await recoveryWrite(x.f.service,'append',x.input({source:'native-record',note:'native termination observation'}));
 await recoveryWrite(x.f.service,'decide',x.input({candidateIds:[c.eventId],assessment:'not-performed',reason:'No success report',verified:[],missing:['independent evidence']}));
 const a=await recoveryWrite(x.f.service,'append',x.input({source:'artifact',attachmentId:randomUUID(),note:'missing attachment'}));
 const v=recoveryRead(x.f.service,x.target);assert.equal(v.events.find(e=>e.id===a.eventId).status,'unconfirmed');assert.equal(v.events.find(e=>e.kind==='decide').assessment,'unknown');
});
test('current permission and target generation rechecked after asynchronous evidence reads',async t=>{
 const x=await setup(t),d=x.f.service,a=d.agent(x.secretary.agentId),content=x.attachments.content.bind(x.attachments);
 const prior=recoveryRead(d,x.target);
 x.attachments.content=async id=>{const bytes=await content(id);a.metadataRevision=(a.metadataRevision||0)+1;return bytes;};
 await assert.rejects(recoveryWrite(d,'append',x.input({source:'artifact',attachmentId:x.artifact.id,note:'authority changes while reading'})),/権限/);
 assert.deepEqual(recoveryRead(d,x.target),prior);
 x.attachments.content=content;a.projectId='foreign-project';await assert.rejects(recoveryWrite(d,'append',x.input({source:'report',note:'wrong Project'})),/同Project/);
});
test('partial assessment retains deficits; invalid coverage becomes unknown; no event overwritten',async t=>{
 const x=await setup(t),d=x.f.service;
 const a=await recoveryWrite(d,'append',x.input({source:'artifact',attachmentId:x.artifact.id,note:'Partial output'}));
 await recoveryWrite(d,'decide',x.input({candidateIds:[a.eventId],assessment:'partial',reason:'Only output verified',verified:['output value'],missing:['delivery confirmation']}));
 await recoveryWrite(d,'decide',x.input({candidateIds:[a.eventId],assessment:'confirmed',reason:'Insufficient claim',verified:['output value'],missing:['delivery confirmation']}));
 const decisions=recoveryRead(d,x.target).events.filter(e=>e.kind==='decide');assert.deepEqual(decisions.map(e=>e.assessment),['partial','unknown']);assert.deepEqual(decisions[0].missing,['delivery confirmation']);
});
test('restart during evidence read exposes only committed records and recovery commits exactly once',async t=>{
 const x=await setup(t),before=recoveryRead(x.f.service,x.target),read=x.attachments.content.bind(x.attachments);let entered;
 const started=new Promise(resolve=>entered=resolve);
 x.attachments.content=async()=>{entered();return new Promise(()=>{});};
 const input=x.input({source:'artifact',attachmentId:x.artifact.id,note:'Interrupted read'});
 // A terminated process cannot continue this pending I/O or save its judgment.
 void recoveryWrite(x.f.service,'append',input);
 await started;await x.f.restart();x.attachments.content=read;x.f.service.attachments=x.attachments;
 assert.deepEqual(recoveryRead(x.f.service,x.target),before);
 const receipt=await recoveryWrite(x.f.service,'append',input);assert.equal(recoveryRead(x.f.service,x.target).events.length,1);
 assert.deepEqual(await recoveryWrite(x.f.service,'append',input),receipt);assert.equal(await readFile(x.count,'utf8'),'1');
});


test('main operation routes expose recovery help, instructions and read/write receipts without execution',async t=>{
 const {VillageOperations}=await import('../server/operations.mjs');
 const x=await setup(t),d=x.f.service,api=new VillageOperations({dir:d.dir},null,{direct:d});
 const help=await api.execute(['help']);assert.match(JSON.stringify(help),/requests recovery-decide/);
 const instructions=await api.execute(['agents','instructions',x.secretary.agentId]);assert.equal(instructions.ok,true);assert.match(instructions.result.recoveryGuidance,/recovery-list/);
 const sent=x.f.sent.length;
 const list=await api.execute(['requests','recovery-list',JSON.stringify({humanRequestId:x.target.humanRequestId})]);assert.equal(list.ok,true);assert(list.result.items.some(v=>v.targetRunId===x.old.id));
 const read=await api.execute(['requests','recovery-read',JSON.stringify(x.target)]);assert.equal(read.ok,true);assert.equal(read.result.identityComplete,true);
 const append=await api.execute(['requests','recovery-append',JSON.stringify(x.input({source:'artifact',attachmentId:x.artifact.id,note:'route evidence'}))]);assert.equal(append.ok,true);
 const decide=await api.execute(['requests','recovery-decide',JSON.stringify(x.input({candidateIds:[append.result.eventId],assessment:'confirmed',reason:'fixture artifact result 42',verified:['42'],missing:[]}))]);assert.equal(decide.ok,true);
 const reread=await api.execute(['requests','recovery-read',JSON.stringify(x.target)]);assert.equal(reread.result.receipts.length,2);assert.equal(x.f.sent.length,sent);
});
