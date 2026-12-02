import test from 'node:test';
import assert from 'node:assert/strict';
import {subscribeChanges} from '../src/change-stream.js';
test('visibility and successful GET are not evidence of SSE reconnect; shared stream propagates open',async()=>{
 let source,visible,opens=0,disconnects=0,reads=0;
 class Source{constructor(){source=this;this.readyState=0;}close(){}}
 const doc={hidden:false,addEventListener:(event,fn)=>{visible=fn;},removeEventListener(){}};
 const stop=subscribeChanges(async()=>{reads++;},{EventSourceClass:Source,documentObject:doc,onConnect:()=>opens++,onDisconnect:()=>disconnects++});
 source.onerror();visible();await new Promise(resolve=>setImmediate(resolve));assert.equal(disconnects,1);assert.equal(reads,1);assert.equal(opens,0);
 source.readyState=1;source.onopen();assert.equal(opens,1);
 let second=0;const stopSecond=subscribeChanges(async()=>{}, {EventSourceClass:Source,documentObject:doc,onConnect:()=>second++});assert.equal(second,1);stopSecond();stop();
});
