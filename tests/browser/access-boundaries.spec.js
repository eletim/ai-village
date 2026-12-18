import {test,expect} from '@playwright/test';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {createServer as httpsServer} from 'node:https';
import {request as httpRequest} from 'node:http';
for(const mode of ['PC','mobile','HTTPS'])test(`real human API and browser controls (${mode})`,async({browser})=>{
 const mobile=mode==='mobile';
 const dir=await mkdtemp(join(tmpdir(),'human-browser-'));let child,context,proxy;
 try{
  const id=randomUUID(),sid=randomUUID(),agent={id,name:'検証Agent',provider:'codex',location:'mayor',connection:{connectionType:'local'},workspaceId:'fixture',tabId:'fixture',cwd:dir,state:'busy'};
  const requests=['complete','cancel','retry','queued'].map(name=>({id:randomUUID(),rootWorkId:randomUUID(),instruction:name,revision:0,status:'active',reportMode:false,works:[]}));
  const runs=requests.map(q=>{const r={id:randomUUID(),humanRequestId:q.id,workId:q.rootWorkId,agentId:id,origin:'human',instruction:q.instruction,state:q.instruction==='queued'?'queued':'failed'};q.initialRunId=r.id;q.works=[{id:q.rootWorkId,agentId:id,parentWorkId:null,runIds:[r.id],currentRunId:r.id}];return r;});
  await writeFile(join(dir,'direct.json'),JSON.stringify({version:1,workshops:[],agents:[agent],runs,requests}));
  await mkdir(join(dir,'sessions'));await writeFile(join(dir,'sessions',sid+'.jsonl'),JSON.stringify({type:'event_msg',payload:{type:'task_started',turn_id:'external'}})+'\n');
  const bin=join(dir,'pmux');await writeFile(bin,'#!/bin/sh\nprintf \'%s\\n\' \''+JSON.stringify({alive:true,cliState:'busy',agentSessionId:sid})+'\'\n',{mode:0o700});
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));let base=`http://127.0.0.1:${port}`,publicOrigin='',authFile='';
  if(mode==='HTTPS'){
   const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
   proxy=httpsServer({key:await readFile(key),cert:await readFile(cert)},(req,res)=>{const upstream=httpRequest({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},reply=>{res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);});upstream.on('error',()=>res.destroy());req.pipe(upstream);});
   proxy.listen(0,'127.0.0.1');await once(proxy,'listening');base=publicOrigin=`https://127.0.0.1:${proxy.address().port}`;authFile=join(dir,'auth');await writeFile(authFile,'mayor:test-password-long-enough');
  }
  child=spawn(process.execPath,['scripts/dev.mjs','--port',String(port)],{env:{...process.env,VILLAGE_STATE_DIR:dir,VILLAGE_PMUX_BIN:bin,VILLAGE_VPN_ADDRESS:'',VILLAGE_PUBLIC_ORIGIN:publicOrigin,VILLAGE_AUTH_FILE:authFile,VILLAGE_NOTIFICATIONS:'false',VILLAGE_RATE_LIMITS_FILE:join(dir,'no-rate-limits.json'),CODEX_HOME:dir,VILLAGE_NATIVE_CACHE_DIR:join(dir,'native-cache')},stdio:['ignore','pipe','pipe']});
  await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('startup timeout')),10000);child.once('exit',()=>{clearTimeout(timer);no(Error('server exited'));});child.stdout.on('data',b=>{if(b.toString().includes('AI村 →')){clearTimeout(timer);ok();}});});
  context=await browser.newContext({viewport:{width:mobile?390:1440,height:900},isMobile:mobile,hasTouch:mobile,ignoreHTTPSErrors:true,...(mode==='HTTPS'?{httpCredentials:{username:'mayor',password:'test-password-long-enough'}}:{})});const page=await context.newPage();await page.goto(base+'/agents');page.on('dialog',d=>d.accept());
  const cookie=(await context.cookies(base+'/api/direct/human/requests/complete')).find(c=>c.name==='village-human-ui');expect(cookie.httpOnly).toBe(true);expect(cookie.secure).toBe(mode==='HTTPS');
  for(const action of ['complete','cancel','retry','resume','cancel-queued'])expect((await context.request.post(base+'/api/direct/human/requests/'+action,{data:{}})).status()).toBe(403);
  expect((await context.request.post(base+'/api/direct/requests/get',{data:{humanRequestId:requests[0].id}})).status()).toBe(200);
  const help=await (await context.request.post(base+'/api/village',{data:{argv:['help']}})).json();
  for(const action of ['retry','resume','cancel','complete','cancel-queued'])expect(JSON.stringify(help)).not.toContain('requests '+action);
  const responses=[];page.on('response',r=>{if(r.url().includes('/human/requests/'))responses.push(r);});
  await expect(page.locator('#run-recovery-inbox')).toHaveCount(0);
  await expect(page.locator('.agent-panel .agent-recovery')).toHaveCount(0);
  await page.locator('[data-profile-agent]').click();await page.locator('.profile-management summary').click();
  await page.locator(`[data-recovery-complete="${requests[0].id}"]`).click();
  await expect.poll(()=>responses.length).toBe(1);expect(responses[0].status()).toBe(200);
  await page.locator(`[data-recovery-cancel="${requests[1].id}"]`).click();
  await expect.poll(()=>responses.length).toBe(2);expect(responses[1].status()).toBe(200);
  const beforeRetry=await (await context.request.get(base+'/api/direct')).json();
  await page.locator(`[data-recovery-retry="${requests[2].id}"]`).click();
  await expect.poll(()=>responses.length).toBe(3);expect(responses[2].status()).toBe(409);expect((await responses[2].json()).error).toMatch(/旧形式|閲覧専用/);
  const afterRetry=await (await context.request.get(base+'/api/direct')).json();expect(afterRetry.runs.map(r=>r.id)).toEqual(beforeRetry.runs.map(r=>r.id));expect(afterRetry.requests.find(q=>q.id===requests[2].id).requestGraph).toEqual(beforeRetry.requests.find(q=>q.id===requests[2].id).requestGraph);await expect(page.locator('#agent-profile-dialog .dialog-error')).toContainText('旧形式');
  await page.locator('#agent-profile-dialog [data-close]').click();
  // Imported graphless queued work is quarantined, not a sendable queue.
  await expect(page.locator(`[data-cancel-queued="${runs[3].id}"]`)).toHaveCount(0);
  expect(afterRetry.runs.find(r=>r.id===runs[3].id).runModel.state.kind).toBe('ended');
 }finally{if(child?.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}try{await context?.close();}finally{if(proxy){proxy.closeAllConnections();await new Promise(r=>proxy.close(r));}await rm(dir,{recursive:true,force:true});}}
});

// Pair the imported-history refusal above with current work whose native boundary
// is observable. Transport/native events are fixtures, not real-model success.
test('current failed work retries through human UI once; queued cancellation never sends',async({page})=>{
 const {completionHTTPFixture}=await import('../helpers/completion-http-fixture.mjs');
 const f=await completionHTTPFixture(16585);
 try{
  const a=f.agents[1];
  const created=await f.post('/agents/'+a.id+'/runs',{requestId:randomUUID(),instruction:'current retry boundary'});expect(created.status).toBe(200);
  const r=await f.submit(created.body);
  await f.native(a,[{type:'event_msg',payload:{type:'task_complete',turn_id:r.turnId,last_agent_message:null,error:{message:'Selected model is at capacity.',codex_error_info:'server_overloaded'}}}]);
  await f.until(async()=>(await f.run(r.id)).state==='failed');
  const before=(await f.lines(f.capture)).length;
  await page.goto(f.base+'/agents');page.on('dialog',d=>d.accept());
  await page.locator(`#agent-${a.id} [data-profile-agent]`).click();await page.locator('.profile-management summary').click();
  const response=page.waitForResponse(x=>x.url().endsWith('/human/requests/retry'));
  await page.locator(`[data-recovery-retry="${r.humanRequestId}"]`).click();expect((await response).status()).toBe(200);
  await f.until(async()=>(await f.lines(f.capture)).length===before+1);
  const snapshot=await f.get(),next=snapshot.runs.find(x=>x.runModel?.retryOf===r.id);expect(next).toBeTruthy();expect(snapshot.runs.find(x=>x.id===r.id).runModel.state.outcome).toBe('failed');
  await f.submit(next);
  const queued=(await f.post('/agents/'+a.id+'/runs',{requestId:randomUUID(),instruction:'cancel only this never-sent input'})).body;expect(queued.state).toBe('queued');
  await page.locator('#agent-profile-dialog [data-close]').click();
  const cancel=page.waitForResponse(x=>x.url().endsWith('/human/requests/cancel-queued'));
  await page.locator(`[data-cancel-queued="${queued.id}"]`).click();expect((await cancel).status()).toBe(200);
  expect((await f.lines(f.capture)).length).toBe(before+1);expect((await f.run(queued.id)).runModel.state.outcome).not.toBe('normal');
  await f.restart();expect((await f.lines(f.capture)).length).toBe(before+1);
 }finally{await f.close();}
});
