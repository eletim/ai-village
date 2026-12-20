import {test,expect} from '@playwright/test';
test('new work contract renders five states and delivery failure without changing legacy labels',async({page},info)=>{
 await page.goto('/agents');
 for(const [code,label,reason] of [['active','作業中',''],['waiting','待ち','専用結果待ち'],['review','要確認','wait-due:test'],['completed','完了','返答配送: failed（native-terminal）'],['withdrawn','打ち切り','実行停止とは別です。']]){
  await page.evaluate(async({code,label,reason})=>{const{answerJobsHTML}=await import('/src/conversation-status.js');let host=document.getElementById('state-contract-test');if(!host){host=document.createElement('div');host.id='state-contract-test';document.body.append(host);}const{requestProgress}=await import('/src/request-progress.js');const view=requestProgress({requestGraph:{nodes:[{id:'scope',replyContract:6,state:{kind:code,review:[reason]},waits:[{reason}],resultDelivery:code==='completed'?{status:'failed',reason:'native-terminal'}:null}]}},'scope');if(view.label!==label)throw Error('Work detail label mismatch');host.innerHTML=answerJobsHTML({answerJobs:[{id:'scope',contract:6,code,label,reason,next:'証拠を確認。再送しません。',assigneeName:'専用担当'}]});},{code,label,reason});
  const row=page.locator('[data-answer-job="scope"]');await expect(row.locator('strong').first()).toHaveText(label);if(reason)await expect(row).toContainText(reason);await row.scrollIntoViewIfNeeded();await expect(row).toBeVisible();await row.screenshot({path:info.outputPath(code+'.png')});
 }
});
