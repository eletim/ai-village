import {test,expect} from '@playwright/test';
for(const width of [1440,390])test(`通常画面は診断の下部DOMも専用取得も作らない ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});const reads=[];
 page.on('request',r=>{if(r.url().includes('/api/direct/self-check')||r.url().includes('/api/direct/human/self-check')||r.url().endsWith('/src/self-check.js'))reads.push(r.url());});
 await page.goto('/agents');await expect(page.locator('body')).toBeVisible();
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.reload();
 await expect(page.locator('#self-check,#self-check-notices')).toHaveCount(0);
 expect(reads).toEqual([]);
 // The formal diagnostic reader remains available independently of the UI.
 const response=await page.request.get('/api/direct/self-check');expect(response.ok()).toBe(true);expect(await response.json()).toHaveProperty('checks');
});
