import {mapSnapshot} from '../../server/map-view.mjs';
import {test,expect,notifySnapshot} from './helpers/change-events.js';
function fixture(){
 const agents=['running','ongoing','idle','login','error'].map(id=>({id,name:id,ongoingWork:id==='ongoing',location:'workshop',workshopId:'w',connection:{},state:id==='running'?'busy':id==='error'?'unknown':'idle',authenticationRequired:id==='login',canSend:id==='ongoing'||id==='idle',answerComplete:true,nativeTurns:[{id:'t-'+id,state:'completed'}]}));
 return {agents,workshops:[{id:'w',name:'Workshop'}],projects:[],runs:[],requests:[{id:'q',status:'active',requestGraph:{nodes:[{id:'work',assignee:'ongoing',state:{kind:'active'}}]}}],reviews:{},notification:{enabled:false}};
}
for(const theme of ['dark','light','sepia'])test(theme+': all three activities share unchanged icons in sidebar/header/map; warnings survive',async({page})=>{
 const s=fixture();
 await page.addInitScript(theme=>localStorage.setItem('village-display',JSON.stringify({theme,iconMode:'roles'})),theme);
 await page.route('**/api/**',r=>r.fulfill({json:r.request().url().endsWith('/api/village')?{ok:true,result:{enabled:false}}:r.request().url().includes('view=map')?mapSnapshot(s):s}));
 await page.goto('/agents');
 const blue='rgb(102, 158, 255)',grey='rgb(146, 146, 146)';
 for(const prefix of ['[data-place=all] [data-agent-dot=', '.agent-panel .header-status']){
  const icon=id=>prefix.startsWith('[data')?page.locator(prefix+'"'+id+'"]'):page.locator('#agent-'+id+' .header-status');
  await expect(icon('running')).toHaveCSS('color',blue);await expect(icon('running')).toHaveCSS('animation-name','sidebar-working');
  await expect(icon('ongoing')).toHaveCSS('color',blue);await expect(icon('ongoing')).toHaveCSS('animation-name','none');
  await expect(icon('idle')).toHaveCSS('color',grey);await expect(icon('idle')).toHaveCSS('animation-name','none');
  await expect(icon('login')).toHaveCSS('color','rgb(245, 191, 100)');await expect(icon('error')).toHaveCSS('color','rgb(221, 147, 193)');
  expect(await icon('ongoing').innerHTML()).toBe(await icon('idle').innerHTML());
 }
 await page.screenshot({path:'/tmp/village-icons-'+theme+'-agents.png'});
 s.agents.find(a=>a.id==='ongoing').ongoingWork=false;
 await notifySnapshot(page);
 await expect(page.locator('[data-place=all] [data-agent-dot=ongoing]')).toHaveCSS('color',grey);
 s.agents.find(a=>a.id==='ongoing').ongoingWork=true;
 await page.goto('/');
 const portrait=id=>page.locator('.lot-residents [data-resident='+id+'] .villager-portrait');
 const bodyColor=id=>portrait(id).evaluate(e=>getComputedStyle(e,'::after').backgroundColor);
 await expect.poll(()=>bodyColor('running')).toBe(blue);await expect(portrait('running')).toHaveCSS('animation-name','portrait-working');
 await expect.poll(()=>bodyColor('ongoing')).toBe(blue);await expect(portrait('ongoing')).toHaveCSS('animation-name','none');
 await expect.poll(()=>bodyColor('idle')).toBe(grey);
 await page.screenshot({path:'/tmp/village-icons-'+theme+'-map.png'});
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(portrait('running')).toHaveCSS('animation-name','none');
 await page.goto('/agents');await expect(page.locator('#agent-running .header-status')).toHaveCSS('animation-name','none');
});
