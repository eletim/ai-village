import {test,expect} from '@playwright/test';
test('health view is quiet normally, identifies problems, survives disconnect and does not probe on reads',async({page},info)=>{
 let probes=0,paused=false,state={lastCompleted:Date.now(),checks:[],investigation:'調査担当: 診断担当 / 異常待ち',limitation:'村が停止している間は自己報告できません。'};
 await page.route('**/api/direct/self-check',route=>route.fulfill({json:{...state,paused}}));
 await page.route('**/api/direct/human/self-check',route=>{const {action}=route.request().postDataJSON();if(action==='check')probes++;if(action==='pause')paused=true;if(action==='resume')paused=false;return route.fulfill({json:{...state,paused}});});
 await page.goto('/agents');const box=page.locator('#self-check');await expect(box.locator('summary')).toHaveText('村の検査で問題は見つかっていません');expect(probes).toBe(0);await box.locator('summary').click();await expect(box).toHaveAttribute('open','');
 state.checks=[{state:'abnormal',target:'調査工房',impact:'Agentの実体を確認できません',next:'担当が保存された所有情報と実接続先を照合してください'}];await box.getByRole('button',{name:'再検査',exact:true}).click();await expect(box).toContainText('調査工房: Agentの実体を確認できません');expect(probes).toBe(1);await expect(box).toHaveAttribute('open','');
 await box.getByRole('button',{name:'定期検査を一時停止'}).click();await expect(box.locator('summary')).toHaveText('村の検査は一時停止中');expect(probes).toBe(1);await page.screenshot({path:info.outputPath('problem-paused.png')});
 await page.reload();await expect(box.locator('summary')).toHaveText('村の検査は一時停止中');expect(probes).toBe(1);
 await page.unroute('**/api/direct/self-check');await page.route('**/api/direct/self-check',route=>route.abort());await page.reload();await expect(box.locator('summary')).toHaveText('村の検査情報を取得できません');await page.screenshot({path:info.outputPath('unavailable.png')});
});
