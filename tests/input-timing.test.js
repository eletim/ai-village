import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {InputTiming as ServerTiming} from '../server/input-timing.mjs';
import {InputTiming as BrowserTiming} from '../src/input-timing.js';
test('input timing records bounded metadata, not text, and cannot alter or resend saved input',async()=>{
 const r={id:'run-id',agentId:'agent-id',requestId:'request-id',conversationId:'conversation',conversationSource:{kind:'human'},instruction:'PRIVATE TEXT',output:'PRIVATE ANSWER'},before=structuredClone(r),rows=[];
 const timing=new ServerTiming({data:{runs:[r]}},{write:async x=>rows.push(x),clock:()=>1000});
 const event={requestId:r.requestId,agentId:r.agentId,event:'input-render-frame',elapsedMs:12.25};
 await timing.browser(event);await timing.browser(event);assert.equal(rows.length,1);assert.deepEqual(rows[0],{at:'1970-01-01T00:00:01.000Z',runId:r.id,agentId:r.agentId,event:'input-render-frame',browserElapsedMs:12});assert.deepEqual(r,before);
 for(const x of [{...event,text:'secret'},{...event,requestId:'missing'},{...event,agentId:'other'},{...event,elapsedMs:Infinity},{...event,event:'native-accepted'}])await assert.rejects(timing.browser(x));
 const res=new EventEmitter();res.statusCode=200;timing.response(res,r,performance.now());assert.equal(rows.length,1);res.emit('finish');await new Promise(setImmediate);assert.equal(rows[1].event,'http-response-finished');assert(!JSON.stringify(rows).includes('PRIVATE'));
});
test('browser observation tolerates render before HTTP, reports once, never retries failures',async()=>{
 let now=10;const rows=[],t=new BrowserTiming({clock:()=>now,report:x=>{rows.push(x);return Promise.reject(Error('offline'));}});
 t.begin('a','r');now=15;t.rendered('a',()=>false);assert.equal(rows.length,0);t.rendered('a',()=>true);t.rendered('a',()=>true);now=20;t.event('r','http-response-observed');t.event('r','http-response-observed');await new Promise(setImmediate);assert.deepEqual(rows.map(x=>[x.event,x.elapsedMs]),[['input-render-frame',5],['http-response-observed',10]]);assert.equal(t.pending.size,0);
});
