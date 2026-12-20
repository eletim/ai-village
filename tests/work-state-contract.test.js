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
