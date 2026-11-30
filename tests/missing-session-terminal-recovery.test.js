import test from 'node:test';
import assert from 'node:assert/strict';
import {DirectAgents} from '../server/direct.mjs';

test('a missing PurpleMux session ID reads the saved session only while its run is tracked',async()=>{
  const calls=[];
  const agent={id:'agent',observedSessionId:'saved-session'};
  const service={data:{runs:[{agentId:'agent',sessionId:'saved-session',runModel:{state:{kind:'running'}}}]},runtimeReader:{read:async(_agent,status)=>{calls.push(status.agentSessionId);return {available:true};}},observationCommand:()=>{}};
  await DirectAgents.prototype.runtime.call(service,agent,{agentSessionId:null});
  service.data.runs[0].runModel.state={kind:'ended',outcome:'interrupted'};
  await DirectAgents.prototype.runtime.call(service,agent,{agentSessionId:null});
  await DirectAgents.prototype.runtime.call(service,agent,{agentSessionId:'new-session'});
  assert.deepEqual(calls,['saved-session',null,'new-session']);
});
