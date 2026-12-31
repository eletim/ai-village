import {test,expect} from './helpers/change-events.js';
for(const lost of [false,true])test('management-end UI '+(lost?'lost response reads receipt without resend':'plan approval and honest result'),async({page})=>{
 const state={projects:[{id:'p',name:'Fixture',revision:0}],workshops:[],agents:[{id:'a',name:'観測不能Agent',projectId:'p',location:'mayor',state:'unknown',tabId:null,connection:{}}],runs:[],notification:{}};
 let writes=0,receipt;const calls=[];
 await page.route('**/api/direct**',r=>r.fulfill({json:state}));
 await page.route('**/api/village',async r=>{
  const argv=r.request().postDataJSON().argv;calls.push(argv[1]);let result;
  if(argv[1]==='unregister-plan')result={agentId:'a',name:'観測不能Agent',projectId:'p',revision:0,canRetire:true,retirePlanHash:'fixture-plan',warning:'停止未確認',retirement:'仕事を打ち切り',impact:{requests:[{id:'work',works:[{id:'child',agentId:'other'}]}]}};
  else if(argv[1]==='unregister'){writes++;receipt={...JSON.parse(argv[3]),status:'deleted',stopResult:{status:'unconfirmed'}};if(lost)return r.abort();result=receipt;}
  else if(argv[1]==='deletion')result=receipt;
  else throw Error('unexpected operation');
  return r.fulfill({json:{ok:true,result}});
 });
 await page.goto('/agents');await page.locator('[data-manage-agent="a"]').click();
 await expect(page.locator('#stop-form button')).toBeDisabled();await expect(page.locator('#management-end-plan')).toBeEnabled();await expect(page.locator('#management-end-submit')).toBeDisabled();
 await page.locator('#management-end-plan').click();await expect(page.locator('#management-end-impact')).toContainText('other');expect(writes).toBe(0);
 await page.locator('#management-end-form [name=confirm]').check();await page.locator('#management-end-submit').click();
 if(lost){await expect(page.locator('#metadata-dialog .dialog-error')).not.toBeEmpty();await page.locator('#management-end-receipt').click();await expect(page.locator('#management-end-result')).toContainText('保存済み管理終了');}
 else await expect(page.locator('#management-end-result')).toContainText('外部停止は未確認');
 await expect(page.locator('#management-end-submit')).toBeDisabled();expect(writes).toBe(1);expect(calls.every(x=>['unregister-plan','unregister','deletion'].includes(x))).toBe(true);
});
