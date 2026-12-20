import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
import{reconcileScope,registerWait,resolveWait,cancelScope}from'../server/state/work-contract.ts';
import{newRun,transitionRun}from'../server/state/run.ts';
const node=(state={kind:'active',review:[]})=>({id:'w',replyContract:6,parentId:null,state,runIds:['r'],currentRunId:'r',inbox:[],submissions:[],decisions:[],waits:[]});
const run=(kind='normal')=>({id:'r',stateContract:6,state:kind==='unconfirmed'?{kind,reason:'timeout'}:kind==='running'?{kind,sessionId:'s',turnId:'t',inputId:'i'}:{kind:'ended',outcome:kind,reason:'native-terminal'},facts:[{type:'input',at:1,sessionId:'s',turnId:'t',inputId:'i'},...(kind==='normal'||kind==='failed'?[{type:'terminal',at:2,sessionId:'s',turnId:'t',outcome:kind}]:[])],decisions:[],retryBudget:{count:0,firstFailureAt:null}});
const wait={id:'wait',reason:'計算結果待ち',target:'job-1',resumeOn:'result-arrived',createdAt:1,checkAt:100,source:'agent'};
const apply=(n,r=run(),at=10,children=[])=>reconcileScope(n,{nodes:[n,...children]},[{ownerId:'w',run:r}],at);
const edges=new Set();function observed(n,r,at,children){const next=apply(n,r,at,children);if(n.state.kind!==next.state.kind)edges.add(n.state.kind+'>'+next.state.kind);return next;}
const graphEdges=doc=>new Set([...doc.split('## 実行')[0].matchAll(/^\s*(\w+) --> (\w+):/gm)].map(m=>m[1]+'>'+m[2]));
test('work graph matches executable transitions, guard violations and diagram-only mutations fail',()=>{
 const done=observed(node(),run());assert.equal(done.state.kind,'completed');assert.equal(done.resultDelivery.status,'pending');assert.equal(done.submissions.length,1);
 let n=registerWait(node(),wait).value;n=observed(n,run());assert.equal(n.state.kind,'waiting');
 const due=observed(n,run(),100);assert.equal(due.state.kind,'review');const reconfirmed=registerWait(resolveWait(due,'wait',110,'状況を再確認し次の確認時刻を設定').value,{...wait,id:'wait-next',createdAt:110,checkAt:200}).value;assert.equal(observed(reconfirmed,run(),120).state.kind,'waiting');
 n=resolveWait(n,'wait',20,'結果を照合').value;n=observed(n,run(),20);assert.equal(n.state.kind,'active');
 let review=observed(node(),run('unconfirmed'));assert.equal(review.state.kind,'review');assert.equal(observed(review,run('running')).state.kind,'active');
 for(const kind of ['active','waiting','review']){const n=node(kind==='waiting'?{kind,waitIds:['wait']}:{kind,review:[]});const end=cancelScope(n,'範囲中止').value;edges.add(kind+'>'+end.state.kind);assert.equal(end.state.kind,'withdrawn');}
 const doc=readFileSync(new URL('../docs/work-state-contract.md',import.meta.url),'utf8');assert.deepEqual(edges,graphEdges(doc));
 assert.throws(()=>assert.deepEqual(edges,graphEdges(doc.replace('active --> completed','review --> completed'))));
 assert.throws(()=>assert.deepEqual(new Set([...edges,'completed>active']),graphEdges(doc)));
 for(const kind of ['completed','withdrawn']){const n=node({kind,reason:'closed'});assert.deepEqual(apply(n,run('running')),n);assert.equal(registerWait(n,wait).ok,false);assert.equal(cancelScope(n,'again').ok,false);}
 for(const field of ['reason','target','resumeOn'])assert.equal(registerWait(node(),{...wait,[field]:''}).ok,false);
 assert.equal(registerWait(node(),{...wait,checkAt:0}).ok,false);
});
test('completion requires actual normal evidence, processed inputs and child responses; unknown is sticky across newer runs',()=>{
 const n=node();n.inbox=[{id:'new',attempts:[]}];assert.equal(apply(n).state.kind,'active');
 const c={...node({kind:'completed',by:'program',reason:'normal-and-clear'}),id:'child',parentId:'w',currentRunId:'cr',submissions:[{id:'cr',version:1,runId:'cr',outcome:'normal'}]};
 assert.equal(apply(node(),run(),10,[c]).state.kind,'waiting');
 const parent=node();parent.inbox=[{id:'result',handledBy:'r',result:{resultId:'cr',version:1}}];assert.equal(apply(parent,run(),10,[c]).state.kind,'completed');
 const unproven=run();unproven.facts=[];assert.equal(apply(node(),unproven).state.kind,'active');
 const g={nodes:[node()]};const next=reconcileScope(g.nodes[0],g,[{ownerId:'w',run:run()},{ownerId:'w',run:{...run('unconfirmed'),id:'old'}}],10);assert.equal(next.state.kind,'review');
});
test('new run unknown is nonterminal evidence correction; old run outcome and forbidden edges preserved',()=>{
 const base={...newRun('r','q','human').value,stateContract:6};const sent=transitionRun(base,{type:'dispatch',actor:'program',at:1,sessionId:'s',agentIdle:true}).value;
 const unknown=transitionRun(sent,{type:'lost',actor:'program',at:2,reason:'timeout'}).value;assert.equal(unknown.state.kind,'unconfirmed');
 assert.equal(transitionRun(unknown,{type:'dispatch',actor:'program',at:3,sessionId:'s',agentIdle:true}).ok,false);
 const input={type:'input',actor:'program',at:4,sessionId:'s',turnId:'t',inputId:'i',text:'',matchedRunId:'r',competing:false};
 assert.equal(transitionRun(unknown,{...input,sessionId:'other'}).ok,false);
 const running=transitionRun(unknown,input).value;assert.equal(running.state.kind,'running');assert.ok(running.facts.some(f=>f.type==='lost'));
 const lost=transitionRun(running,{type:'lost',actor:'program',at:5,reason:'timeout'}).value;
 const terminal={type:'terminal',actor:'program',at:6,sessionId:'s',turnId:'t',outcome:'normal'};
 assert.equal(transitionRun(lost,{...terminal,turnId:'other'}).ok,false);
 const ended=transitionRun(lost,terminal).value;assert.equal(ended.state.kind,'ended');assert.equal(transitionRun(ended,input).ok,false);
 assert.equal(transitionRun(base,{type:'dispatch-blocked',actor:'program',at:2,reason:'agent-missing'}).value.state.outcome,'failed');
 const legacy={...sent};delete legacy.stateContract;assert.equal(transitionRun(legacy,{type:'lost',actor:'program',at:2,reason:'timeout'}).value.state.outcome,'unconfirmed');
});
test('real implementation mutations allow forbidden transitions and are detected by guard assertions',async()=>{
 const{writeFile,unlink}=await import('node:fs/promises');const{randomUUID}=await import('node:crypto');
 const location=new URL('../server/state/.work-mutant-'+randomUUID()+'.ts',import.meta.url);
 const source=readFileSync(new URL('../server/state/work-contract.ts',import.meta.url),'utf8');
 try{await writeFile(location,source.replace("if(n.replyContract!==6||!scopeOpen(n))return n;","if(n.replyContract!==6)return n;"));const mutant=await import(location.href);const closed=node({kind:'completed',by:'program',reason:'done'});assert.throws(()=>assert.deepEqual(mutant.reconcileScope(closed,{nodes:[closed]},[{ownerId:'w',run:run('running')}],10),closed));}finally{await unlink(location).catch(()=>{});}
});
test('run diagram edge coverage is observed from the real reducer, including rejection and correction guards',()=>{
 const edges=new Set(),step=(r,e)=>{const result=transitionRun(r,e);assert(result.ok,result.reason);if(r.state.kind!==result.value.state.kind)edges.add(r.state.kind+'>'+result.value.state.kind);return result.value;};
 const base={...newRun('r','q','human').value,stateContract:6};const sent=step(base,{type:'dispatch',actor:'program',at:1,sessionId:'s',agentIdle:true});
 step(base,{type:'cancel',actor:'human'});step(base,{type:'dispatch-blocked',actor:'program',at:1,reason:'agent-missing'});step(sent,{type:'prelaunch-rejected',actor:'program',at:2,operationId:'r'});
 const input={type:'input',actor:'program',at:2,sessionId:'s',turnId:'t',inputId:'i',matchedRunId:'r',text:'',competing:false};const running=step(sent,input);const end={type:'terminal',actor:'program',at:4,sessionId:'s',turnId:'t',outcome:'normal'};step(running,end);
 const lost={type:'lost',actor:'program',at:3,reason:'timeout'};const unknownSent=step(sent,lost);step(unknownSent,input);const unknown=step(running,lost);step(unknown,end);
 const doc=readFileSync(new URL('../docs/work-state-contract.md',import.meta.url),'utf8').split('## 実行')[1].split('## 保存')[0];const expected=new Set([...doc.matchAll(/^\s*(\w+) --> (\w+):/gm)].map(m=>m[1]+'>'+m[2]));assert.deepEqual(edges,expected);
});
test('failed attempts stay review across pending-input and wait combinations until a formal continuation run exists',()=>{
 for(const outcome of ['failed','interrupted'])for(const input of ['delivered','fresh','both','handled','none'])for(const due of [false,true]){
  const n=node(),r=run(outcome);n.inbox=input==='none'?[]:input==='handled'?[{id:'old',attempts:['r'],handledBy:'r'}]:[...(input!=='fresh'?[{id:'old',attempts:['r']}]:[]),...(input!=='delivered'?[{id:'new',attempts:[]}]:[])];
  if(due)n.waits=[{...wait,checkedAt:100}];const before=structuredClone(n),next=apply(n,r,110);
  assert.equal(next.state.kind,'review',JSON.stringify({outcome,input,due}));assert.ok(next.state.review.includes('run-failed:r'));if(due)assert.ok(next.state.review.includes('wait-due:wait'));assert.deepEqual(next.inbox,before.inbox);assert.deepEqual(n,before);
 }
 const rejected={...run('failed'),facts:[{type:'prelaunch-rejected',at:2,operationId:'r'}]};assert.equal(apply({...node(),inbox:[{id:'old',attempts:['r']}]},rejected).state.kind,'review');
 const n={...node({kind:'review',review:['run-failed:old']}),currentRunId:'r',runIds:['old','r'],inbox:[{id:'old-input',attempts:['old','r']},{id:'continue',attempts:['r']}]};
 assert.equal(apply(n,{...run('running'),state:{kind:'queued'}}).state.kind,'active');
});
test('all work state/run/input/wait/review combinations obey guards and only documented edges',()=>{
 const permitted=graphEdges(readFileSync(new URL('../docs/work-state-contract.md',import.meta.url),'utf8'));
 const declared=readFileSync(new URL('../server/state/work-contract.ts',import.meta.url),'utf8').split('export type ScopeState=')[1].split('export type ResultDelivery')[0];assert.deepEqual([...declared.matchAll(/kind:'([^']+)'/g)].map(m=>m[1]).sort(),['active','waiting','review','completed','withdrawn'].sort());
 let cases=0;
 for(const state of ['active','waiting','review','completed','withdrawn'])for(const outcome of ['normal','failed','interrupted','unconfirmed','queued','sent','running'])for(const input of ['none','attempted','fresh','handled'])for(const waiting of ['none','future','due','resolved'])for(const blocked of [false,true]){
  const n=node(state==='waiting'?{kind:state,waitIds:['wait']}:state==='completed'||state==='withdrawn'?{kind:state,reason:'closed'}:{kind:state,review:blocked?['ownership-review']:[]});
  n.inbox=input==='none'?[]:[{id:'i',attempts:input==='fresh'?[]:['r'],...(input==='handled'?{handledBy:'r'}:{})}];
  if(waiting!=='none')n.waits=[{...wait,...(waiting==='due'?{checkedAt:100}:waiting==='resolved'?{resolvedAt:5,resolution:'verified'}:{})}];
  const r=['queued','sent'].includes(outcome)?{...run(),state:{kind:outcome}}:run(outcome);
  const next=apply(n,r,10),pendingInput=['fresh','attempted'].includes(input),openWait=['future','due'].includes(waiting);
  let expected;
  if(['completed','withdrawn'].includes(state))expected=state;
  else if(['failed','interrupted','unconfirmed'].includes(outcome)||blocked&&state!=='waiting')expected='review';
  else if(input==='fresh')expected='active';
  else if(waiting==='due')expected='review';
  else if(['queued','sent','running'].includes(outcome)||pendingInput)expected='active';
  else if(openWait)expected='waiting';
  else expected=state==='active'?'completed':'active';
  const label=JSON.stringify({state,outcome,input,waiting,blocked});assert.equal(next.state.kind,expected,label);
  if(state!==next.state.kind)assert.ok(permitted.has(state+'>'+next.state.kind),label+' undocumented transition');
  assert.deepEqual(next.inbox,n.inbox,label+' inputs changed');cases++;
 }
 assert.equal(cases,1120);
});
test('every declared run event is checked against every reachable state and forbidden actor',async()=>{
 const{runAuthorities}=await import('../server/state/run.ts');
 const events={
  'input-conflict':{actor:'program',at:9},'reconcile-observation':{actor:'program',at:9,operationId:'proof',sessionId:'s',turnId:'t',inputId:'i'},
  dispatch:{actor:'program',at:9,sessionId:'s',agentIdle:true},'transport-ack':{actor:'program',at:9},input:{actor:'program',at:9,sessionId:'s',turnId:'t',inputId:'i',text:'',matchedRunId:'r',competing:false},terminal:{actor:'program',at:9,sessionId:'s',turnId:'t',outcome:'normal'},lost:{actor:'program',at:9,reason:'timeout'},'prelaunch-rejected':{actor:'program',at:9,operationId:'r'},'dispatch-blocked':{actor:'program',at:9,reason:'missing'},supersede:{actor:'human',successorId:'new'},restore:{actor:'human',successorId:'new'},'cancel-result-reservation':{actor:'program',resultId:'result',reason:'handled'},'cancel-conversation-job':{actor:'agent',requestId:'q'},'cancel-decision-reminder':{actor:'program'},'cancel-inbox-reservation':{actor:'program'},'cancel-report-reservation':{actor:'program'},cancel:{actor:'human'},'close-tracking':{actor:'human',reason:'test'}
 };
 // A new production event cannot silently evade this matrix.
 assert.deepEqual(Object.keys(events).sort(),Object.keys(runAuthorities).sort());
 const source=readFileSync(new URL('../server/state/run.ts',import.meta.url),'utf8').split('export type RunEvent =')[1].split('export const runAuthorities')[0];
 assert.deepEqual([...source.matchAll(/Command<'([^']+)'/g)].map(m=>m[1]).sort(),Object.keys(events).sort());
 const q={...newRun('r','q','human').value,stateContract:6};const s=transitionRun(q,{type:'dispatch',...events.dispatch}).value;const r=transitionRun(s,{type:'input',...events.input}).value;const u=transitionRun(r,{type:'lost',...events.lost}).value;
 const states=[q,s,r,u,transitionRun(r,{type:'terminal',...events.terminal}).value,transitionRun(q,{type:'cancel',...events.cancel}).value];
 const declaredStates=readFileSync(new URL('../server/state/run.ts',import.meta.url),'utf8').split('export type RunState =')[1].split('export type Fact')[0];assert.deepEqual([...declaredStates.matchAll(/kind:'([^']+)'/g)].map(m=>m[1]).sort(),states.map(r=>r.state.kind).sort());
 const allows={queued:['dispatch','dispatch-blocked','cancel-conversation-job','cancel'],sent:['transport-ack','input','lost','prelaunch-rejected','close-tracking'],running:['input-conflict','terminal','lost','supersede','close-tracking'],unconfirmed:['reconcile-observation','terminal'],ended:[],cancelled:[]};
 const doc=readFileSync(new URL('../docs/work-state-contract.md',import.meta.url),'utf8').split('## 実行')[1].split('## 保存')[0],edges=new Set([...doc.matchAll(/^\s*(\w+) --> (\w+):/gm)].map(m=>m[1]+'>'+m[2]));
 for(const state of states)for(const[type,value]of Object.entries(events)){
  const before=structuredClone(state),result=transitionRun(state,{type,...value}),label=state.state.kind+'/'+type;
  assert.equal(result.ok,allows[state.state.kind].includes(type),label);assert.deepEqual(state,before,label);
  if(result.ok&&state.state.kind!==result.value.state.kind)assert.ok(edges.has(state.state.kind+'>'+result.value.state.kind),label);
  for(const actor of ['human','program','agent'].filter(a=>a!==value.actor))assert.equal(transitionRun(state,{type,...value,actor}).ok,false,label+'/'+actor);
 }
});
