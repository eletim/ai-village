import {applyExecutionObservation} from '../server/agent-lifecycle.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {executionVerdict,SelfCheck,reconcileEpisodes} from '../server/self-check.mjs';
const now=100000,host={ready:true,generation:'g'};
const agent=()=>({id:'a',tabId:'tab',lastCheckedAt:new Date(now).toISOString(),agentModel:{observation:{connected:true,process:'alive',activity:'idle'}},runtime:{agentSessionId:null},executionObservation:{at:now,sessionId:null,generation:'g',available:false}});
test('idle registration is out of scope, current work without native evidence stays unknown',()=>{
 const a=agent();assert.equal(executionVerdict(a,host,false,now).state,'not-applicable');
 let row=executionVerdict(a,host,true,now);assert.equal(row.state,'unconfirmed');assert.match(row.impact,/不足/);assert.doesNotMatch(row.impact,/食い違/);
 a.observedSessionId='s';assert.equal(executionVerdict(a,host,false,now).state,'unconfirmed');
 a.initialInput={};assert.equal(executionVerdict(a,host,true,now).state,'not-applicable');delete a.initialInput;
 applyExecutionObservation(a,{available:true,sessionId:'s',turns:[{id:'t',state:'completed',completionOffset:2}],inputs:[]},{alive:true,cliState:'busy',agentSessionId:'s'},{host});
 row=executionVerdict(a,host,false,now);assert.equal(row.state,'abnormal');assert.match(row.impact,/食い違/);
 assert.equal(executionVerdict(a,{...host,generation:'next'},true,now).state,'unconfirmed');
 assert.equal(executionVerdict(a,{...host,ready:false},true,now).state,'unconfirmed');
 a.executionObservation.staleBusy=false;assert.equal(executionVerdict(a,host,true,now).state,'healthy');
});
test('request change index preserves other active owners and drops closed work without scanning history',()=>{
 const c=Object.create(SelfCheck.prototype);c.currentWorkByRequest=new Map();c.currentWorkAgents=new Map();c.activeRuns=new Map();
 const q=id=>({id,requestGraph:{nodes:[{assignee:'a',currentRunId:'r',state:{kind:'active'}}]}});
 c.updateRuns(['q1','q2'].map(id=>({kind:'requests',id,body:JSON.stringify(q(id))})));assert.equal(c.currentWorkAgents.get('a'),2);
 c.updateRuns([{kind:'requests',id:'q1',body:null}]);assert.equal(c.currentWorkAgents.get('a'),1);
 const closed=q('q2');closed.requestGraph.nodes[0].state.kind='completed';c.updateWork(closed);assert.equal(c.currentWorkAgents.has('a'),false);
});
test('out of scope does not erase or falsely resolve old episodes or create a new one',()=>{
 const row=executionVerdict(agent(),host,false,now),old={a:{key:'a',number:1,openedAt:1,checks:['execution-boundary:a'],deliveryId:'delivered'}};
 assert.deepEqual(reconcileEpisodes(old,[row],now),old);assert.deepEqual(reconcileEpisodes({},[row],now),{});
});
