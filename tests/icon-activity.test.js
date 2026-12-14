import test from 'node:test';
import assert from 'node:assert/strict';
import {iconActivity} from '../src/icon-activity.js';
import {statusIcon,roleSVG} from '../src/status-icon.js';
import {mapSnapshot} from '../server/map-view.mjs';
import {villageModel} from '../src/village-model.js';
const agent={id:'a',state:'idle',location:'workshop',workshopId:'w'};
const request=(kind='active',assignee='a',status='active')=>({status,requestGraph:{nodes:[{assignee,state:{kind}}]}});
test('only the derived continuation flag keeps ended responses blue; historical labels do not',()=>{
 for(const code of ['pending','working','question','human-question','evaluating','returning','queued','attention'])
  assert.equal(iconActivity({...agent,conversationWork:{jobs:[{code}]},replyWait:{automatic:true}},'completed',[request()]),'idle');
 for(const kind of ['active','submitted'])assert.equal(iconActivity(agent,'completed',[request(kind)]),'idle');
 assert.equal(iconActivity({...agent,ongoingWork:true},'completed'),'ongoing');
 assert.equal(iconActivity(agent,'busy'),'running');
});
test('warnings override both ongoing work and old response highlighting without mutations',()=>{
 const a={...agent,answerComplete:true,conversationWork:{jobs:[{code:'pending'}]}},requests=[request()];
 const before=JSON.stringify({a,requests});
 for(const state of ['unknown','send_unknown','stop_unknown','login_required','failed','interrupted','unavailable','stopping','terminated','deleting','delete_failed'])
  assert.equal(iconActivity(a,state,requests),'');
 assert.equal(JSON.stringify({a,requests}),before);
});
test('sidebar, header and map share the classification without changing role shapes or state labels',()=>{
 const a={...agent,ongoingWork:true,nativeTurns:[{id:'t',state:'completed'}]},requests=[request()];
 for(const sidebar of [true,false]){
  const html=statusIcon(a,{mode:'roles',state:'completed',stateLabel:'応答完了',sidebar,requests});
  assert.match(html,/data-icon-activity="ongoing"/);assert.match(html,/data-state="completed"/);
  assert.ok(html.includes(roleSVG(a)));assert.match(html,/応答完了/);
 }
 const model=villageModel({agents:[a],workshops:[{id:'w'}],requests,runs:[]});
 assert.equal(model.residents[0].iconActivity,'ongoing');assert.equal(model.residents[0].status,'completed');
 assert.equal(villageModel({agents:[a],requests,runs:[]},false).residents[0].iconActivity,'');
});

test('lean map carries only the derived work flag, with full-view parity and no source mutation',()=>{
 const a={...agent,ongoingWork:true,nativeTurns:[{id:'t',state:'completed'}]},snapshot={agents:[a],workshops:[{id:'w'}],projects:[],requests:[request()],runs:[]};
 const before=JSON.stringify(snapshot),lean=mapSnapshot(snapshot);
 assert.equal(lean.agents[0].ongoingWork,true);assert.equal(lean.requests,undefined);
 assert.equal(villageModel(lean).residents[0].iconActivity,villageModel(snapshot).residents[0].iconActivity);
 assert.equal(JSON.stringify(snapshot),before);
});
