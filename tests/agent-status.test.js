import test from 'node:test';import assert from 'node:assert/strict';
import {agentStatus} from '../src/agent-status.js';import {villageModel} from '../src/village-model.js';import {mapSnapshot} from '../server/map-view.mjs';
test('idle, live stopping, failed deletion and absent observation are distinct without changing records',()=>{
 const a={id:'a',projectId:'p',state:'stopping',connectionState:'unknown',agentModel:{intent:'stop',observation:null}};
 assert.equal(agentStatus({state:'idle'}).state,'idle');assert.equal(agentStatus(a).state,'stopping');
 assert.equal(agentStatus({...a,error:'stop failed'}).state,'stop_unknown');
 const p={id:'p',deletion:{status:'partial',remaining:[{id:'a',error:'tab missing'}]}};const before=JSON.stringify([a,p]);
 const s=agentStatus(a,[],[p]);assert.equal(s.state,'delete_failed');assert.match(s.detail,/tab missing/);assert.equal(JSON.stringify([a,p]),before);
 assert.equal(agentStatus({...a,state:'unknown',agentModel:{intent:null}}).state,'unknown');
 assert.equal(agentStatus({...a,state:'send_unknown',connectionState:'connected',agentModel:{intent:null}}).state,'send_unknown');
});
test('failure overrides previous completed native turn and review colour input; map transports preserve diagnosis',()=>{
 const a={id:'a',location:'mayor',state:'stopping',error:'failure',agentModel:{intent:'stop'},answerComplete:true};
 const v={agents:[a],projects:[],workshops:[],runs:[],reviews:{a:{attention:true}}};
 assert.equal(villageModel(v).residents[0].status,'stop_unknown');
 const full=villageModel(v).residents[0],lean=villageModel(mapSnapshot(v)).residents[0];assert.equal(full.status,lean.status);assert.equal(full.detail,lean.detail);
 const failed={state:'idle',observedSessionId:'new',nativeTurns:[{id:'old',sessionId:'old',state:'completed'},{id:'new',sessionId:'new',state:'failed'}]};assert.equal(agentStatus(failed).state,'failed');
});
