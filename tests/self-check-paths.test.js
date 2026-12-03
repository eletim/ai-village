import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
test('effective PurpleMux executable does not require an unsupported version flag; missing executable stays unavailable',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'self-check-cli-'));t.after(()=>rm(dir,{recursive:true,force:true}));const cli=join(dir,'pmux');await writeFile(cli,'#!/bin/sh\nexit 1\n',{mode:0o700});
 for(const [path,expected] of [[cli,true],[join(dir,'absent'),false]]){
  const {stdout}=await run('python3',['server/self-check-paths.py',new URL('../scripts/village.mjs',import.meta.url).pathname,'http://127.0.0.1:1','node',path]);const v=JSON.parse(stdout);assert.equal(v.purplemux.available,expected);assert.equal(v.purplemux.versionAvailable,undefined);assert.equal(v.network.reachable,false);
 }
});
