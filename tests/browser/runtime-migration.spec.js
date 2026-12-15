import {test,expect} from './helpers/change-events.js';
async function fixture(page,mode){
 const a={id:'old',name:'専用担当',location:'mayor',projectId:'p',workshopId:'w',provider:'codex',connection:{connectionType:'local'},workspaceId:'ws-old',tabId:'old-tab',sessionName:'old-pane',metadataRevision:0,terminatedAt:'2026-01-01T00:00:00Z',ownedProcesses:[{pid:123,start:'1'}],processVerification:{remainingOwned:0,trackedProcesses:1},agentModel:{intent:'stop',observation:{connected:true,process:'absent',activity:'unknown'}},inputEnvelope:{mode:'legacy'},state:'terminated'};
 const state={agents:[a],projects:[{id:'p',name:'専用Project'}],workshops:[],runs:[],requests:[],notification:{}},calls=[];
 await page.route('**/api/**',route=>{const r=route.request();if(r.url().endsWith('/api/village'))return route.fulfill({json:{ok:true,result:{available:false}}});if(r.method()==='POST'){
  calls.push(r.postDataJSON());if(mode==='refuse'){mode='success';a.metadataRevision++;return route.fulfill({status:409,json:{error:'Agentが更新されています'}});}
  if(mode==='lost')return route.abort('connectionfailed');
  if(mode==='candidate'){a.runtimeUpgrade={state:'unknown',candidate:{id:'old',workspaceId:'new-ws'}};return route.fulfill({status:409,json:{ok:false,error:'contract verification failed; candidate retained',...a.runtimeUpgrade}});}
  a.runtimeMigrations=[{operationId:calls.at(-1).operationId}];delete a.terminatedAt;delete a.ownedProcesses;delete a.processVerification;a.agentModel={intent:'run',observation:{connected:true,process:'absent',activity:'unknown'}};return route.fulfill({json:{agentId:'old'}});
 }if(mode==='success-get-fails'&&calls.length)return route.abort('connectionfailed');return route.fulfill({json:state});});
 await page.goto('/agents');await page.getByRole('button',{name:'設定',exact:true}).click();await page.getByRole('button',{name:'終了Agent・担当不在の履歴',exact:true}).click();await page.locator('#history-content [data-profile-agent]').click();await page.locator('#agent-profile-dialog').getByRole('button',{name:'セッションの切替',exact:true}).click();const ui=page.locator('#runtime-migration-dialog');await expect(ui).toContainText('同じAgent');return {ui,calls,state};
}
test('same Agent preparation needs no donor, definitive refusal can be corrected after observation',async({page})=>{
 const {ui,calls}=await fixture(page,'refuse');await ui.getByLabel('引継ぎ内容').fill('既存Webを保持し、残作業だけ確認');await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await expect(ui).toContainText('操作は拒否されました');await ui.getByRole('button',{name:'状態を再確認'}).click();await expect(ui.getByLabel('引継ぎ内容')).toHaveValue(/既存Web/);await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await expect(ui).toContainText('セッション交換を確認しました');expect(calls).toHaveLength(2);expect(calls[1].revision).toBe(1);expect(calls[1]).not.toHaveProperty('replacementAgentId');
});
test('unknown response retains draft and operation across reload without creating again',async({page})=>{
 const {ui,calls}=await fixture(page,'lost');await ui.getByLabel('引継ぎ内容').fill('結果不明は再作成しない');await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await expect(ui).toContainText('受付を確定できません');await ui.getByRole('button',{name:'状態を再確認'}).click();expect(calls).toHaveLength(1);await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toBeDisabled();await page.reload();await page.getByRole('button',{name:'設定',exact:true}).click();await page.getByRole('button',{name:'終了Agent・担当不在の履歴',exact:true}).click();await page.locator('#history-content [data-profile-agent]').click();await page.locator('#agent-profile-dialog').getByRole('button',{name:'セッションの切替',exact:true}).click();await expect(ui.getByLabel('引継ぎ内容')).toHaveValue('結果不明は再作成しない');expect(calls).toHaveLength(1);
});

test('successful exchange discards the old stop snapshot and disables another exchange',async({page})=>{const {ui,calls}=await fixture(page,'success');await ui.getByLabel('引継ぎ内容').fill('残成果のみ継続');await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await expect(ui).toContainText('セッション交換を確認しました');await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toBeDisabled();await expect(ui).not.toContainText('管理対象の停止記録があります');expect(calls).toHaveLength(1);});

test('success followed by failed refresh never restores exchange permission',async({page})=>{const {ui,calls}=await fixture(page,'success-get-fails');await ui.getByLabel('引継ぎ内容').fill('保持');await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await expect(ui).toContainText('セッション交換を確認しました');await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toHaveCount(0);await expect(ui).not.toContainText('管理対象の停止記録があります');expect(calls).toHaveLength(1);});

test('prepared state explains held queued input without dispatch or replay',async({page})=>{
 const {ui,calls,state}=await fixture(page,'success');state.agents[0].runtimeUpgrade={state:'prepared'};
 state.runs=[{id:'held',agentId:'old',runModel:{state:{kind:'queued'},facts:[]}}];
 await ui.getByRole('button',{name:'状態を再確認'}).click();await expect(ui).toContainText('prepareだけでは修復されません');await expect(ui).toContainText('同じrunを配送');expect(calls).toHaveLength(0);
});

test('managed remote session is supported; uncertain history still requires operator review',async({page})=>{
 const {ui,calls,state}=await fixture(page,'success');state.agents[0].connection.connectionType='ssh';state.agents[0].managedSlot={id:'slot'};
 await ui.getByRole('button',{name:'状態を再確認'}).click();await expect(ui).not.toContainText('この接続先のセッション交換は未対応');await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toBeEnabled();
 state.runs=[{id:'old-unknown',agentId:'old',runModel:{state:{kind:'ended',outcome:'unconfirmed'}}}];await ui.getByRole('button',{name:'状態を再確認'}).click();await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toBeDisabled();expect(calls).toHaveLength(0);
});

test('409 after candidate allocation retains operation and draft; it is not a pre-effect refusal',async({page})=>{
 const {ui,calls}=await fixture(page,'candidate');await ui.getByLabel('引継ぎ内容').fill('candidate結果を保全');await ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true}).click();await ui.getByRole('button',{name:'状態を再確認'}).click();await expect(ui.getByRole('button',{name:'このAgentのセッションを交換',exact:true})).toBeDisabled();expect(calls).toHaveLength(1);await expect(ui.getByLabel('引継ぎ内容')).toHaveValue('candidate結果を保全');
});
