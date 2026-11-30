import test from 'node:test';
import assert from 'node:assert/strict';
import {DirectAgents} from '../server/direct.mjs';

test('stopped Agent closes only unobservable superseded tracking as unconfirmed',()=>{
 const old={id:'old',agentId:'agent',runModel:{phase:'conversation',state:{kind:'running'},supersededBy:'next',facts:[],decisions:[]}};
 const waiting={id:'waiting',agentId:'agent',runModel:{phase:'conversation',state:{kind:'running'},supersededBy:'queued',facts:[],decisions:[]}};
 const next={id:'next',agentId:'agent',runModel:{phase:'conversation',state:{kind:'ended',outcome:'normal'},facts:[],decisions:[]}};
 const queued={id:'queued',agentId:'agent',runModel:{phase:'conversation',state:{kind:'queued'},facts:[],decisions:[]}};
 const service={data:{runs:[old,waiting,next,queued],requests:[]},agent:()=>({terminatedAt:'2026-11-30T00:00:00Z'})};
 DirectAgents.prototype.settleUnobservableRuns.call(service,'agent');
 assert.deepEqual(old.runModel.state,{kind:'ended',outcome:'unconfirmed',reason:'human-closed-tracking'});
 assert.equal(old.agentTerminatedAt,'2026-11-30T00:00:00Z');
 assert.equal(waiting.runModel.state.kind,'running');
 assert.equal(next.runModel.state.outcome,'normal');
 assert.equal(queued.runModel.state.kind,'queued');
});
