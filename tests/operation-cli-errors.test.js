import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
test('CLI preserves domain rejection and partial-effect receipt on non-2xx, without resend',async t=>{
 let calls=0;const body={ok:false,operation:'agents adopt-runtime',error:'candidate contract mismatch; inspect instructions, do not resend',result:{state:'unknown',candidate:{id:'retained'}}};
 const server=createServer((req,res)=>{calls++;res.writeHead(409,{'Content-Type':'application/json'});res.end(JSON.stringify(body));});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 let failure;try{await promisify(execFile)(process.execPath,['scripts/village.mjs','agents','adopt-runtime','a','{}'],{env:{...process.env,VILLAGE_URL:'http://127.0.0.1:'+server.address().port,VILLAGE_AUTH_FILE:'',VILLAGE_PUBLIC_ORIGIN:''}});}catch(e){failure=e;}
 assert.equal(failure.code,1);assert.deepEqual(JSON.parse(failure.stdout),body);assert.equal(calls,1);
});
