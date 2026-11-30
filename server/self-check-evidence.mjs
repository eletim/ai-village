import {statfs} from 'node:fs/promises';
import {distributionFingerprint} from './self-check-distribution.mjs';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {inspectSnapshot} from './self-check-snapshot.mjs';
export class CheckEvidence {
 constructor(d,{clock=Date.now}={}){this.d=d;this.clock=clock;this.values=new Map();this.delay=monitorEventLoopDelay({resolution:20});this.delay.enable();this.abort=new AbortController();this.baseline=distributionFingerprint(undefined,{signal:this.abort.signal}).catch(()=>null);}
 close(){this.abort.abort();this.delay.disable();}
 record(key,value){this.values.set(key,{at:this.clock(),value});}
 async local(){
  const space=await statfs(this.d.dir);this.record('resources',{free:space.bavail*space.bsize,rss:process.memoryUsage().rss,loopMs:this.delay.percentile(99)/1e6});this.delay.reset();

 }
 async distribution({signal}={}){if(this.abort.signal.aborted)this.abort=new AbortController();const combined=signal?AbortSignal.any([signal,this.abort.signal]):this.abort.signal;const original=await this.baseline;try{combined.throwIfAborted();const current=await distributionFingerprint(undefined,{signal:combined});this.record('distribution',original?{present:current===original}:undefined);}catch{this.record('distribution',undefined);}}
 pause(){this.abort.abort();}
 snapshot({signal}={}){if(this.abort.signal.aborted)this.abort=new AbortController();if(this.snapshotPending)return this.snapshotPending;this.snapshotPending=inspectSnapshot(this.d.dir,{signal:signal?AbortSignal.any([signal,this.abort.signal]):this.abort.signal}).then(v=>this.record('storage',v)).catch(()=>this.record('storage',undefined)).finally(()=>{this.snapshotPending=null;});return this.snapshotPending;}
}
