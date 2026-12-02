import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPage,checkPageQuery} from '../server/self-check-page.mjs';
test('saved pages expose omission, exact warning keys beyond 256 and disappeared keys without probes',()=>{
 const rows=Array.from({length:300},(_,i)=>({id:'runtime',subject:'a'+i,state:'unconfirmed',observedAt:null})),saved=JSON.stringify(rows);
 const first=checkPage(rows,123);assert.equal(first.checks.length,256);assert.equal(first.omittedChecks,44);assert.equal(first.issueCount,300);
 const last=checkPage(rows,123,{offset:first.nextOffset,at:first.snapshotAt});assert.equal(last.checks.length,44);assert.equal(last.nextOffset,null);
 const target=checkPage(rows,123,{keys:['runtime:a299','runtime:deleted']});assert.deepEqual(target.checks,[rows[299]]);assert.deepEqual(target.missingKeys,['runtime:deleted']);assert.equal(target.matchedChecks,1);
 assert.throws(()=>checkPage(rows,124,{offset:256,at:123}),{status:409});assert.equal(JSON.stringify(rows),saved);
});
test('HTTP and CLI selectors share bounded validation',()=>{
 const q=checkPageQuery(new URLSearchParams({keys:JSON.stringify(['runtime:a']),limit:'1',offset:'0',at:'123'}));assert.equal(checkPage([{id:'runtime',subject:'a'}],123,q).checks.length,1);
 for(const o of [{limit:257},{offset:-1},{keys:['x'.repeat(301)]},{keys:'all'},{evil:true}])assert.throws(()=>checkPage([],123,o),{status:400});
 assert.throws(()=>checkPageQuery(new URLSearchParams('keys=x')),{status:400});assert.throws(()=>checkPageQuery(new URLSearchParams('limit=1&limit=2')),{status:400});
});
