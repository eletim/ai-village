import {test} from 'node:test';import assert from 'node:assert/strict';
import {executionBoundary} from '../server/runtime-events.mjs';
const status={alive:true,agentSessionId:'session',cliState:'idle'};
test('native reason explains unavailable evidence without granting readiness',()=>{
 for(const [snapshot,reason] of [[{available:false,reason:'session-file-unrecorded'},'session-file-unrecorded'],[{available:true,sessionId:'other'},'session-mismatch'],[{available:true,sessionId:'session',more:true},'native-page-incomplete'],[{available:true,sessionId:'session',incompleteTail:true},'native-incomplete-tail']]){const p=executionBoundary(snapshot,status);assert.equal(p.observationReason,reason);assert.equal(p.ready,false);}
 const p=executionBoundary({available:true,sessionId:'session',inputs:[],turns:[]},{...status,permissionRequest:{}});assert.equal(p.observationReason,'permission-required');assert.equal(p.ready,false);
});
