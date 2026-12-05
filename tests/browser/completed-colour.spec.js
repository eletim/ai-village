import {test,expect,notifySnapshot} from './helpers/change-events.js';
for(const width of [1440,390])test.describe('reply colour '+width,()=>{
 test.use({viewport:{width,height:900}});
 test('completed/read/reload stays grey; waiting and running take precedence; no prior reply is grey',async({page},info)=>{
  const a={id:'a',name:'秘書',location:'mayor',state:'idle',connection:{},canSend:true};const state={agents:[a],projects:[],workshops:[],runs:[],reviews:{a:{revision:'one',unreviewed:false}},notification:{enabled:false}};
  await page.route('**/api/**',r=>{if(r.request().url().endsWith('/view')){state.reviews.a.unreviewed=false;return r.fulfill({json:state.reviews.a});}return r.fulfill({json:state});});await page.goto('/agents');const marker=page.locator('[data-place=all] [data-agent-dot=a]'),header=page.locator('#agent-a .header-status');await expect(marker).toHaveCSS('color','rgb(146, 146, 146)');const shape=await marker.innerHTML();
  state.runs.push({id:'r',agentId:'a',createdAt:'2026-12-05T04:00:00Z',state:'completed',output:'返答',runModel:{state:{kind:'ended',outcome:'normal'}}});state.reviews.a.unreviewed=true;await notifySnapshot(page);await expect(marker).toHaveCSS('color','rgb(146, 146, 146)');await expect(header).toHaveCSS('color','rgb(146, 146, 146)');expect(await marker.innerHTML()).toBe(shape);await page.screenshot({path:info.outputPath('complete.png'),fullPage:true});
  await page.locator('#agent-a').focus();await expect(marker).toHaveAttribute('data-unread','false');await expect(marker).toHaveCSS('color','rgb(146, 146, 146)');await page.reload();await expect(marker).toHaveCSS('color','rgb(146, 146, 146)');
  a.replyWait={automatic:true,pending:true};await notifySnapshot(page);await expect(marker).toHaveCSS('color','rgb(168, 207, 179)');a.state='busy';await notifySnapshot(page);await expect(marker).toHaveCSS('color','rgb(102, 158, 255)');
  a.state='idle';delete a.replyWait;state.runs.push({id:'new',agentId:'a',createdAt:'2026-12-05T04:01:00Z',state:'queued'});await notifySnapshot(page);await expect(marker).toHaveCSS('color','rgb(146, 146, 146)');expect(await marker.innerHTML()).toBe(shape);
 });
});
