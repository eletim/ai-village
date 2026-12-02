import {test,expect} from '@playwright/test';
test('health view is quiet normally, identifies problems, survives disconnect and does not probe on reads',async({page},info)=>{
 let probes=0,paused=false,state={lastCompleted:Date.now(),checks:[],totalChecks:0,issueCount:0,notices:[],investigations:[{name:'診断担当',text:'診断のイベント待ち'}],limitation:'村が停止している間は自己報告できません。'};
 await page.route('**/api/direct/self-check',route=>route.fulfill({json:{...state,paused}}));
 await page.route('**/api/direct/human/self-check',route=>{const {action}=route.request().postDataJSON();if(action==='check')probes++;if(action==='pause')paused=true;if(action==='resume')paused=false;return route.fulfill({json:{...state,paused}});});
 await page.goto('/agents');const box=page.locator('#self-check');await expect(box.locator('summary')).toHaveText('村の状態');expect(probes).toBe(0);await box.locator('summary').click();await expect(box).toHaveAttribute('open','');
 state.checks=[{state:'abnormal',target:'調査工房',impact:'Agentの実体を確認できません',next:'担当が保存された所有情報と実接続先を照合してください'}];await box.getByRole('button',{name:'再検査',exact:true}).click();await expect(box).toContainText('調査工房 [abnormal] Agentの実体を確認できません');expect(probes).toBe(1);await expect(box).toHaveAttribute('open','');
 await box.getByRole('button',{name:'定期検査を一時停止'}).click();await expect(page.locator('#self-check-notices')).toContainText('定期検査は一時停止中');expect(probes).toBe(1);await page.screenshot({path:info.outputPath('problem-paused.png')});
 await page.reload();await expect(page.locator('#self-check-notices')).toContainText('定期検査は一時停止中');expect(probes).toBe(1);
 await page.unroute('**/api/direct/self-check');await page.route('**/api/direct/self-check',route=>route.abort());await page.reload();await expect(page.locator('#self-check-notices')).toContainText('村の検査情報を取得できません');await page.screenshot({path:info.outputPath('unavailable.png')});
});

test('saved diagnostic pages show omission and reject mixed snapshots without starting a probe',async({page},info)=>{
 let reads=0,probes=0,at=123;
 await page.route('**/api/direct/self-check**',r=>{reads++;const u=new URL(r.request().url()),offset=Number(u.searchParams.get('offset')||0),expected=u.searchParams.get('at');
  if(expected&&Number(expected)!==at)return r.fulfill({status:409,json:{error:'updated'}});
  return r.fulfill({json:{lastCompleted:at,snapshotAt:at,totalChecks:300,issueCount:300,offset,omittedChecks:offset?256:44,nextOffset:offset?null:256,checks:Array.from({length:offset?44:256},(_,i)=>({state:'unconfirmed',target:'項目'+(offset+i),impact:'未確認',next:'保存証拠を確認'}))}});
 });
 await page.route('**/api/direct/human/self-check',r=>{probes++;return r.fulfill({json:{}});});
 await page.goto('/agents');const box=page.locator('#self-check');await box.locator('summary').click();await expect(box).toContainText('全 300件中 1〜256件');
 await box.getByRole('button',{name:'次の検査項目'}).click();await expect(box).toContainText('項目299');await expect(box.locator('summary')).toHaveText('村の状態');await expect(page.locator('#self-check-notices')).toBeEmpty();expect(probes).toBe(0);
 await page.screenshot({path:info.outputPath('saved-page-two.png')});
 await box.getByRole('button',{name:'先頭へ'}).click();at=124;await box.getByRole('button',{name:'次の検査項目'}).click();await expect(box).toContainText('検査が更新されました');await box.getByRole('button',{name:'最新の一覧'}).click();await expect(box).toContainText('全 300件中 1〜256件');expect(probes).toBe(0);expect(reads).toBeLessThan(10);
});

test('human notices have real questions and links, ordinary uncertainty stays in details; no diagnostic write',async({page},info)=>{
 let writes=0;
 await page.route('**/api/direct/human/self-check',r=>{writes++;return r.fulfill({json:{}});});
 const snapshot={lastCompleted:Date.now(),totalChecks:2,issueCount:2,checks:[{target:'保持中の旧担当',state:'unconfirmed',impact:'削除証拠未確認',next:'削除時に照合',observedAt:null},{target:'接続',state:'unconfirmed',impact:'初回観測待ち',next:'取得待ち',refreshPending:true}],notices:[],investigations:[]};
 await page.route('**/api/direct/self-check**',r=>r.fulfill({json:snapshot}));await page.goto('/agents');
 await expect(page.locator('#self-check summary')).toHaveText('村の状態');await expect(page.locator('#self-check-notices')).toBeEmpty();
 await page.locator('#self-check summary').click();await expect(page.locator('#self-check')).toContainText('削除証拠未確認');await expect(page.locator('#self-check')).toContainText('未確認');
 snapshot.notices=[{kind:'question',text:'公開日を指定してください',context:'お知らせの公開',agentId:'11111111-1111-4111-8111-111111111111',conversationId:'c'}];await page.reload();
 await expect(page.locator('#self-check-notices')).toContainText('公開日を指定してください');await expect(page.locator('#self-check-notices a')).toHaveAttribute('href','/agents#agent-11111111-1111-4111-8111-111111111111');await page.screenshot({path:info.outputPath('human-question.png')});
 snapshot.notices=[{kind:'reporting',text:'自動の診断報告を確認できません。'}];await page.reload();await expect(page.locator('#self-check-notices')).toContainText('診断報告を確認できません');expect(writes).toBe(0);
});
test('initial observation and connection recovery never assert health or ask for replay',async({page})=>{
 await page.route('**/api/direct/self-check**',r=>r.fulfill({json:{lastCompleted:null,totalChecks:0,issueCount:0,checks:[],notices:[],investigations:[]}}));await page.goto('/agents');
 await expect(page.locator('#self-check summary')).toContainText('初回観測待ち');await expect(page.locator('#self-check-notices')).toBeEmpty();
 await page.evaluate(async()=>{const {selfCheckView}=await import('/src/self-check.js');document.querySelector('#self-check').remove();document.querySelector('#self-check-notices').remove();window.testHealth=selfCheckView();await window.testHealth.update();window.testHealth.disconnected();});
 await expect(page.locator('#self-check-notices')).toContainText('更新接続を確認できません');await page.evaluate(()=>window.testHealth.update());await expect(page.locator('#self-check-notices')).toContainText('更新接続');await page.evaluate(()=>window.testHealth.connected());await expect(page.locator('#self-check-notices')).toBeEmpty();
});
