import test from 'node:test';
import assert from 'node:assert/strict';
import {correlate} from '../server/runtime-events.mjs';
import {inputCorrelation} from '../server/input-envelope.mjs';
import {initializeRun,changeRun,observeRun,accepted,ownsResponse} from '../server/run-lifecycle.mjs';
const fixture=()=>{
 const text='質問\n<village run="run"/>',r={id:'run',humanRequestId:'purpose',inputCorrelation:inputCorrelation(text,'codex'),dispatchAttemptedAt:'now',baselineRuntime:{sessionId:'s',fileIdentity:'f',cursor:1}};
 initializeRun(r);changeRun(r,{type:'dispatch',actor:'program',at:1,sessionId:'s',agentIdle:true});
 const i={id:'i',offset:2,text,turnId:'t',explicitTurn:true};
 const s={available:true,sessionId:'s',fileIdentity:'f',cursor:10,inputs:[i],turns:[{id:'t',state:'running',offset:2,messages:[],messageOffsets:true}]};
 return {r,s,i};
};
test('unique receipt survives unmanaged later input, without output or actor authority',()=>{
 const {r,s}=fixture();s.inputs.push({id:'foreign',offset:3,text:'追加',turnId:'t'});
 let o=correlate(r,s);assert.equal(o.state,'unknown');assert.equal(o.output,undefined);assert.equal(o.receipt.inputId,'i');
 observeRun(r,o,s);Object.assign(r,o.receipt,{error:o.reason});assert(accepted(r));assert(!ownsResponse(r));r.error='runtime-unavailable';assert(!ownsResponse(r));
 o=correlate(r,s);observeRun(r,o,s);assert.equal(r.runModel.facts.filter(f=>f.type==='input').length,1);
 s.turns[0]={...s.turns[0],state:'completed',completionOffset:9,finalOutput:'他入力への回答'};
 o=correlate(r,s);assert(o.responseBoundary);assert.equal(o.finalOutput,undefined);
 changeRun(r,{type:'lost',actor:'program',at:3,reason:'response-ownership-unconfirmed'});assert(accepted(r));assert.equal(r.runModel.state.outcome,'unconfirmed');
});
test('duplicate, replaced, partial and wrong session never create receipt',()=>{
 for(const mutate of [s=>s.inputs.push({...s.inputs[0],id:'duplicate',offset:3}),s=>s.fileIdentity='other',s=>s.more=true,s=>s.incompleteTail=true,s=>s.sessionId='other']){
  const {r,s}=fixture();mutate(s);const o=correlate(r,s);assert.equal(o.state,'unknown');assert.equal(o.receipt,undefined);observeRun(r,o,s);assert(!accepted(r));
 }
});
test('ordinary managed steering retains prior-input ownership, wrong turn is refused',()=>{
 const {r,s}=fixture();s.inputs.unshift({id:'prior',offset:0,turnId:'t',text:'元入力'});r.steerTarget={sessionId:'s',turnId:'t'};r.priorInputs=[{id:'prior',offset:0}];
 assert.equal(correlate(r,s).state,'running');s.turns[0]={...s.turns[0],state:'completed',completionOffset:9};assert.equal(correlate(r,s).state,'completed');
 r.steerTarget.turnId='other';assert.equal(correlate(r,s).state,'unknown');assert.equal(correlate(r,s).receipt,undefined);
});
test('Codex terminal crossing cannot borrow a matching input from another turn',()=>{
 const {r,s}=fixture();r.steeringProvider='codex';r.steerTarget={sessionId:'s',turnId:'old'};
 s.turns.unshift({id:'old',state:'completed',completionOffset:1},{id:'unrelated',state:'completed',completionOffset:1});s.turns[1]={...s.turns[1],state:'completed',completionOffset:9};
 const o=correlate(r,s);assert.equal(o.reason,'steering-target-changed');assert.equal(o.receipt,undefined);observeRun(r,o,s);assert(!accepted(r));
 changeRun(r,{type:'lost',actor:'program',at:10,reason:'turn-ended-without-marker'});assert.equal(r.runModel.state.outcome,'unconfirmed');assert(!accepted(r));
 const good=fixture();good.r.steeringProvider='codex';good.r.steerTarget={sessionId:'s',turnId:'t'};good.s.turns[0]={...good.s.turns[0],state:'completed',completionOffset:9};assert.equal(correlate(good.r,good.s).state,'completed');
});
