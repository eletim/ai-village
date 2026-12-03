import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {inspectSnapshot} from '../server/self-check-snapshot.mjs';
async function database(t){const dir=await mkdtemp('/tmp/self-check-snapshot-');t.after(()=>rm(dir,{recursive:true,force:true}));const db=new DatabaseSync(dir+'/village.sqlite');t.after(()=>db.close());db.exec('CREATE TABLE records(kind TEXT,id TEXT,body TEXT,PRIMARY KEY(kind,id))');return {dir,db};}
test('snapshot integrity detects orphan references without changing the live database',async t=>{
 const {dir,db}=await database(t);db.prepare('INSERT INTO records VALUES(?,?,?)').run('runs','r',JSON.stringify({projectId:'missing'}));const result=await inspectSnapshot(dir);assert.equal(result.integrity,true);assert.equal(result.missingReferences,1);assert.equal(db.prepare('select count(*) as n from records').get().n,1);assert(!(await readdir(dir)).some(n=>n.startsWith('.self-check-')));
});
test('locked source timeout kills worker and removes snapshot; cancellation does not accumulate workers',async t=>{
 const {dir,db}=await database(t);db.exec('BEGIN EXCLUSIVE');try{await assert.rejects(inspectSnapshot(dir,{timeout:100}));}finally{db.exec('ROLLBACK');}assert(!(await readdir(dir)).some(n=>n.startsWith('.self-check-')));const c=new AbortController();c.abort();await assert.rejects(inspectSnapshot(dir,{signal:c.signal}));assert(!(await readdir(dir)).some(n=>n.startsWith('.self-check-')));assert.equal((await inspectSnapshot(dir)).integrity,true);
});
