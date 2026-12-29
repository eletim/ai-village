import test from 'node:test';import assert from 'node:assert/strict';import {spawn,execFile} from 'node:child_process';import {once} from 'node:events';import {promisify} from 'node:util';import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {captureProcessesScript} from '../server/processes.mjs';
const run=promisify(execFile);
test('isolated capture gets execution-host boot, survives persistence; failed boot read is fatal',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'village-boot-fixture-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const p=spawn('sleep',['60']);await once(p,'spawn');t.after(()=>p.kill('SIGKILL'));
 await writeFile(path.join(dir,'tmux'),'#!/bin/sh\nprintf "%s\\n" '+p.pid+'\n',{mode:0o700});
 const env={...process.env,PATH:dir+':'+process.env.PATH};
 const raw=(await run('python3',['-c',captureProcessesScript,'fixture-only'],{env})).stdout;await writeFile(path.join(dir,'record.json'),raw);const records=JSON.parse(await readFile(path.join(dir,'record.json'),'utf8'));
 assert.equal(records[0].pid,p.pid);assert.equal(records[0].bootId,(await readFile('/proc/sys/kernel/random/boot_id','utf8')).trim());assert(records[0].start);
 await assert.rejects(run('python3',['-c',captureProcessesScript.replaceAll('/proc/sys/kernel/random/boot_id',dir+'/missing-boot'),'fixture-only'],{env}));
});
