import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once,EventEmitter} from 'node:events';
import {HostEvents} from '../server/host-events.mjs';
import {EventMonitor} from '../server/event-monitor.mjs';
test('host watches native files, ignores layout timestamps, and multiplexes commands without reconnecting',async t=>{
 const keepAlive=setTimeout(()=>{},10000);t.after(()=>clearTimeout(keepAlive));
 const home=await mkdtemp(join(tmpdir(),'village-host-events-'));t.after(()=>rm(home,{recursive:true,force:true}));
 const layout=join(home,'.purplemux/workspaces/ws-test/layout.json');await mkdir(join(home,'.purplemux/workspaces/ws-test'),{recursive:true});
 const log=join(home,'.codex/sessions/test.jsonl');await mkdir(join(home,'.codex/sessions'),{recursive:true});
 await writeFile(layout,JSON.stringify({root:{tabs:[{id:'t',agentSessionId:'s'}]},updatedAt:1}));
 let starts=0;const host=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,options)=>{starts++;return spawn(cmd,args,{...options,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex')}});}});t.after(()=>host.close());
 const ready=once(host,'ready');host.start();await ready;
 const events=[];host.on('changed',e=>events.push(e));
 assert.equal(await host.execute(['python3','-c','print("first")']),'first\n');
 await writeFile(layout,JSON.stringify({root:{tabs:[{id:'t',agentSessionId:'s'}]},updatedAt:2}));
 const changed=once(host,'changed');await writeFile(log,'{}\n');await changed;
 assert(events.some(e=>e.paths.includes(log)));
 assert.equal(await host.execute(['python3','-c','print("barrier")']),'barrier\n');
 assert(!events.some(e=>e.paths.includes(layout)));assert.equal(starts,1);
 const reconnect=once(host,'ready');host.child.kill();await reconnect;assert.equal(starts,2);
 assert.equal(await host.execute(['python3','-c','print("resynced")']),'resynced\n');
});
test('monitor reconciles on connection/events only, coalesces bursts and preserves changes during a read',async t=>{
 class Host extends EventEmitter{start(){this.ready=true;this.emit('ready');}send(){}close(){}}
 const host=new Host(),a={id:'a',tabId:'t',sessionName:'s',connection:{connectionType:'local'},runtime:{agentSessionId:'native'}};
 let reads=0,release,first=true;
 const d={localBin:'purplemux',data:{agents:[a],runs:[]},locked:(_,fn)=>fn(),progress:async()=>{},observe:async()=>{reads++;if(first){first=false;await new Promise(r=>{release=r;});}return {changed:false};}};
 const m=new EventMonitor(d,{hostFactory:()=>host});t.after(()=>m.close());m.start();
 await new Promise(resolve=>setTimeout(resolve,120));assert.equal(reads,1);
 host.emit('changed',{paths:['/sessions/native.jsonl']});host.emit('changed',{paths:['/sessions/native.jsonl']});release();
 await new Promise(resolve=>setImmediate(resolve));assert.equal(reads,2);
 m.update();host.emit('changed',{paths:['/sessions/other.jsonl']});
 await new Promise(resolve=>setTimeout(resolve,150));assert.equal(reads,2);
});
test('process exit without a final log record wakes the observer through pidfd',async t=>{
 const home=await mkdtemp(join(tmpdir(),'village-process-event-'));t.after(()=>rm(home,{recursive:true,force:true}));
 const agent=spawn('bash',['-c','exec -a codex sleep 60']);t.after(()=>agent.kill());
 const bin=join(home,'bin');await mkdir(bin);await writeFile(join(bin,'tmux'),'#!/bin/sh\necho '+agent.pid+'\n',{mode:0o700});
 const host=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,options)=>spawn(cmd,args,{...options,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),PATH:bin+':'+process.env.PATH}})});t.after(()=>host.close());
 const ready=once(host,'ready');host.start();await ready;
 assert.equal((await host.inspect({id:'a',sessionName:'test'})).agentAlive,true);
 const changed=once(host,'changed');agent.kill();const [event]=await changed;
 assert.deepEqual(event.agentIds,['a']);assert.equal((await host.inspect({id:'a',sessionName:'test'})).agentAlive,false);
});
test('host queues bursts beyond old limit and drains without another event',async t=>{
 const home=await mkdtemp(join(tmpdir(),'village-host-queue-'));t.after(()=>rm(home,{recursive:true,force:true}));
 const host=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,options)=>spawn(cmd,args,{...options,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex')}})});t.after(()=>host.close());
 const ready=once(host,'ready');host.start();await ready;
 const tasks=Array.from({length:40},(_,i)=>host.execute(['python3','-c','print('+i+')']));
 assert.equal(host.pending.size,2);assert.equal(host.waiting.length,38);
 assert.deepEqual(await Promise.all(tasks),Array.from({length:40},(_,i)=>i+'\n'));
 assert.equal(host.pending.size,0);assert.equal(host.waiting.length,0);
});
test('attachment retry wakes on its saved time with no host changes, and is not repeated',async t=>{
 let wakes=0;
 const run={id:'transfer',agentId:'a',runModel:{state:{kind:'queued'}},nextTransferAt:Date.now()+30};
 const d={units:{agent:(id,fn)=>{assert.equal(id,'a');return fn();}},data:{agents:[],runs:[run]},persist:fn=>fn(),save:async()=>{},releaseStuckRuns:()=>{},progress:async()=>{wakes++;}};
 const m=new EventMonitor(d);t.after(()=>m.close());m.reserveRecovery();
 await new Promise(r=>setTimeout(r,100));assert.equal(wakes,1);
 m.reserveRecovery();await new Promise(r=>setTimeout(r,50));assert.equal(wakes,1);
 // A subsequent failed transfer reserves a new attempt.
 run.nextTransferAt=Date.now()+20;m.reserveRecovery();
 await new Promise(r=>setTimeout(r,80));assert.equal(wakes,2);
});

test('HTTP port rewrite invalidates observation generation without reconnecting host or reading secrets',async t=>{
 const home=await mkdtemp(join(tmpdir(),'village-observer-events-'));t.after(()=>rm(home,{recursive:true,force:true}));
 await mkdir(join(home,'.purplemux'),{recursive:true});const port=join(home,'.purplemux/port');await writeFile(port,'8022');
 const host=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,options)=>spawn(cmd,args,{...options,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex')}})});t.after(()=>host.close());
 const ready=once(host,'ready');host.start();await ready;const connection=host.generation,observer=host.observationGeneration;
 const changed=once(host,'observer-changed');await writeFile(port,'8022');await changed;
 assert.equal(host.generation,connection);assert.notEqual(host.observationGeneration,observer);
 const removed=once(host,'observer-changed');await rm(port);await removed;assert.equal(host.ready,true);
});
test('stationary agents reobserve on HTTP change; expiry backstop admits all due reads',async t=>{
 class Host extends EventEmitter{start(){this.ready=true;this.emit('ready');}close(){}}
 const host=new Host(),agents=Array.from({length:3},(_,i)=>({id:String(i),tabId:'t'+i,connection:{connectionType:'local'},lastCheckedAt:new Date(1000+i).toISOString()}));let reads=[];
 const d={data:{agents,runs:[]},locked:(_,fn)=>fn(),observe:async a=>{reads.push(a.id);return {};},progress:async()=>{}};
 const m=new EventMonitor(d,{hostFactory:()=>host});t.after(()=>m.close());m.start();await new Promise(r=>setTimeout(r,120));reads=[];
 host.emit('observer-changed');await new Promise(r=>setTimeout(r,120));assert.deepEqual(reads.sort(),['0','1','2']);reads=[];
 m.refreshExpired(100000);await new Promise(r=>setTimeout(r,120));assert.equal(reads.length,0);
 m.refreshExpired(300000);await new Promise(r=>setTimeout(r,120));assert.deepEqual(reads,['0','1','2']);
 host.ready=false;reads=[];m.refreshExpired(600000);await new Promise(r=>setTimeout(r,120));assert.equal(reads.length,0);
});
test('late data from disconnected child cannot change new observation generation',async t=>{
 const {PassThrough}=await import('node:stream');const children=[];
 const host=new HostEvents({connectionType:'local'},{spawnProcess:()=>{const c=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.stderr=new PassThrough();c.kill=()=>{};children.push(c);return c;}});t.after(()=>host.close());
 host.start();children[0].stdout.write(JSON.stringify({seq:1,type:'ready',protocol:1})+'\n');children[0].emit('close');clearTimeout(host.retry);host.start();
 children[1].stdout.write(JSON.stringify({seq:1,type:'ready',protocol:1})+'\n');const generation=host.observationGeneration;
 children[0].stdout.write(JSON.stringify({seq:2,type:'observer-changed'})+'\n');assert.equal(host.observationGeneration,generation);assert.equal(host.ready,true);
});

test('packaged Claude executable is alive while unrelated claude.exe is not',async t=>{
 const home=await mkdtemp(join(tmpdir(),'village-packaged-claude-'));t.after(()=>rm(home,{recursive:true,force:true}));
 for(const suffix of ['@anthropic-ai/claude-code/bin/claude.exe','other/claude.exe']){
  const executable=join(home,suffix);await mkdir(join(executable,'..'),{recursive:true});await copyFile('/bin/sleep',executable);
  const agent=spawn(executable,['60']);t.after(()=>agent.kill());await once(agent,'spawn');
  const bin=join(home,'bin');await mkdir(bin,{recursive:true});await writeFile(join(bin,'tmux'),'#!/bin/sh\necho '+agent.pid+'\n',{mode:0o700});
  const host=new HostEvents({connectionType:'local'},{spawnProcess:(cmd,args,options)=>spawn(cmd,args,{...options,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),PATH:bin+':'+process.env.PATH}})});t.after(()=>host.close());
  const ready=once(host,'ready');host.start();await ready;assert.equal((await host.inspect({id:'a',sessionName:'test'})).agentAlive,suffix.startsWith('@anthropic-ai/'));host.close();agent.kill();
 }
});
