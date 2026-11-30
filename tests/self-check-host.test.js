import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {HostEvents} from '../server/host-events.mjs';
async function isolated(t){const home=await mkdtemp('/tmp/self-check-host-');t.after(()=>rm(home,{recursive:true,force:true}));const h=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,opts)=>spawn(cmd,args,{...opts,env:{...process.env,HOME:home,CODEX_HOME:home+'/.codex'}})});t.after(()=>h.close());await waitReady(h);return h;}
const waitReady=h=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('ready timeout')),5000);h.once('ready',()=>{clearTimeout(t);resolve();});h.start();});
test('diagnostic abort kills only its owned read command, shared observation connection survives',async t=>{
 const h=await isolated(t);const abort=new AbortController();const p=h.executeRead(['python3','-c','import time;time.sleep(30)'],{signal:abort.signal});setTimeout(()=>abort.abort(),30);await assert.rejects(p,/中止/);await new Promise(r=>setTimeout(r,50));assert.equal(h.ready,true);assert.equal((await h.execute(['python3','-c','print("alive")'])).trim(),'alive');
});

test('parent exit cannot leave descendants retaining diagnostic pipes',async t=>{
 const h=await isolated(t),at=Date.now();
 await assert.rejects(h.request('command',{args:['python3','-c',"import subprocess,sys;subprocess.Popen([sys.executable,'-c','import time;time.sleep(30)'])"],diagnostic:true,budgetSeconds:1}),/timed out/);
 assert(Date.now()-at<3000);assert.equal(h.pending.size,0);assert.equal(h.ready,true);assert.equal((await h.execute(['python3','-c','print("alive")'])).trim(),'alive');
});
test('cancel while queued does not launch diagnostic command',async t=>{
 const h=await isolated(t),abort=new AbortController();
 const first=h.execute(['python3','-c','import time;time.sleep(.2)']),second=h.execute(['python3','-c','import time;time.sleep(.2)']);
 const p=h.executeRead(['python3','-c','raise Exception("should not run")'],{signal:abort.signal});abort.abort();await assert.rejects(p,/中止/);await Promise.all([first,second]);assert.equal(h.waiting.length,0);assert.equal(h.pending.size,0);
});
