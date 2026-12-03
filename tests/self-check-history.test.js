import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTrackedHistory} from '../server/tracked-history.mjs';
test('historical terminal evidence cannot adopt or end the current runtime',async()=>{
 const a={id:'a',connection:{connectionType:'local'},runtime:{agentSessionId:'current'}},run={id:'old-run',agentId:'a',sessionId:'old',runModel:{state:{kind:'running'}}};const before=structuredClone({a,run});let received;
 const d={dir:'/tmp',monitor:{hosts:new Map([['local',{ready:true,executeRead:()=>{throw Error('unexpected transport');}}]])},runtimeReader:{read:async(agent,session)=>{received=session;return {available:true,status:'completed'};}}};
 const result=await readTrackedHistory(d,a,run);assert.deepEqual(received,{agentSessionId:'old'});assert.equal(result.kind,'historical-session');assert.equal(result.available,true);assert.deepEqual({a,run},before);
});
test('disconnected historical source is unconfirmed, not missing or successful',async()=>{
 const a={id:'a',connection:{connectionType:'local'}},run={id:'r',agentId:'a',sessionId:'old'};const result=await readTrackedHistory({monitor:{hosts:new Map()}},a,run);assert.equal(result.available,false);assert.equal(result.reason,'connection-unconfirmed');await assert.rejects(readTrackedHistory({},a,{...run,agentId:'other'}),/所属/);
});
