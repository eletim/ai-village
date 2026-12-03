import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {distributionFingerprint} from '../server/self-check-distribution.mjs';
test('distribution bounds and cancellation fail closed without changing stable fingerprint',async t=>{
 const root=await mkdtemp(join(tmpdir(),'self-check-dist-'));t.after(()=>rm(root,{recursive:true,force:true}));
 for(const dir of ['server','scripts','src'])await mkdir(join(root,dir));
 for(const file of ['index.html','agents.html','server/a.mjs'])await writeFile(join(root,file),'test');
 const hash=await distributionFingerprint(root);assert.equal(await distributionFingerprint(root),hash);
 await assert.rejects(distributionFingerprint(root,{signal:AbortSignal.abort()}),{name:'AbortError'});
 await assert.rejects(distributionFingerprint(root,{maxFileBytes:3}),/容量/);
 await assert.rejects(distributionFingerprint(root,{maxBytes:8}),/容量/);
 await assert.rejects(distributionFingerprint(root,{maxFiles:2}),/file上限/);
});
