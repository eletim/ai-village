import test from 'node:test';
import assert from 'node:assert/strict';
import {ongoingWork} from '../server/icon-activity.mjs';
const agent=id=>({id,state:'idle',inputEnvelope:{mode:'startup-v2'}});
function fixture(){
 const a=agent('worker'),s=agent('secretary');
 const r={id:'r',agentId:a.id,runModel:{state:{kind:'ended',outcome:'normal'}}};
 const w={id:'w',assignee:a.id,parentId:null,currentRunId:r.id,state:{kind:'active',review:[]}};
 const q={id:'q',conversationId:'c',status:'active',requestGraph:{nodes:[w]},waiting:{w:null}};
 return {a,s,r,w,q,data:{agents:[a,s],runs:[r],requests:[q],conversations:[{id:'c',agentId:s.id}]}};
}
test('stalled active/submitted and old question labels cannot sustain either participant',()=>{
 const {data,a,s,w}=fixture();a.conversationWork={jobs:[{code:'pending'}]};s.conversationWork={jobs:[{code:'question'}]};
 for(const kind of ['active','submitted']){w.state.kind=kind;assert.equal(ongoingWork(data,a),false);assert.equal(ongoingWork(data,s),false);}
});
test('current running/queued work sustains secretary; terminal response immediately removes that basis',()=>{
 const {data,a,s,r}=fixture();
 for(const kind of ['queued','running']){r.runModel.state={kind};assert.equal(ongoingWork(data,a),true);assert.equal(ongoingWork(data,s),true);}
 for(const outcome of ['normal','failed','unconfirmed','interrupted']){r.runModel.state={kind:'ended',outcome};assert.equal(ongoingWork(data,a),false);assert.equal(ongoingWork(data,s),false);}
});
test('scheduled continuation, pending accepted input and deliverable result are positive evidence, not consumed reservations',()=>{
 const {data,a,s,q,w,r}=fixture();
 for(const reason of ['self-resume','input-pending','result-delivery']){q.waiting.w=reason;assert.equal(ongoingWork(data,a),true);assert.equal(ongoingWork(data,s),true);}
 for(const reason of [null,'conversation-answer','children-planned','awaiting-input']){q.waiting.w=reason;assert.equal(ongoingWork(data,a),false);}
 w.selfResume={current:{status:'consumed'}};assert.equal(ongoingWork(data,a),false);
 q.waiting.w='input-pending';r.runModel.state.outcome='unconfirmed';assert.equal(ongoingWork(data,a),false);
 r.runModel.state.outcome='normal';w.state.review=['run-needs-review'];assert.equal(ongoingWork(data,a),false);
});
test('dependencies require actual child execution or scheduling, not a stalled open child',()=>{
 const {data,a,s,q}=fixture();const child={id:'child',assignee:'child',parentId:'w',state:{kind:'active',review:[]},currentRunId:'cr'};
 data.agents.push(agent('child'));q.requestGraph.nodes.push(child);q.waiting.w='dependencies';
 const r={id:'cr',agentId:'child',runModel:{state:{kind:'running'}}};data.runs.push(r);
 assert.equal(ongoingWork(data,a),true);assert.equal(ongoingWork(data,s),true);
 r.runModel.state={kind:'ended',outcome:'normal'};assert.equal(ongoingWork(data,a),false);
 q.waiting.child='self-resume';assert.equal(ongoingWork(data,a),true);
});
test('unavailable runtimes, cancelled queues and superseded purposes do not imply continuation; projection does not mutate',()=>{
 const {data,a,s,r,q}=fixture();r.runModel.state={kind:'queued'};
 r.queueCancelledAt='now';assert.equal(ongoingWork(data,a),false);delete r.queueCancelledAt;
 a.authenticationRequired=true;assert.equal(ongoingWork(data,a),false);assert.equal(ongoingWork(data,s),false);delete a.authenticationRequired;
 data.requests.push({...q,id:'next',continuesRequestId:q.id,purposeId:q.id,requestGraph:{nodes:[]}});
 assert.equal(ongoingWork(data,s),false);
 const before=JSON.stringify(data);ongoingWork(data,a);assert.equal(JSON.stringify(data),before);
});
