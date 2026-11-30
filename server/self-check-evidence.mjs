import {statfs} from 'node:fs/promises';
import {distributionFingerprint} from './self-check-distribution.mjs';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {inspectSnapshot} from './self-check-snapshot.mjs';
export class CheckEvidence {
 constructor(d){this.d=d;this.values=new Map();this.delay=monitorEventLoopDelay({resolution:20});this.delay.enable();this.abort=new AbortController();this.baseline=distributionFingerprint().catch(()=>null);}
 close(){this.abort.abort();this.delay.disable();}
 record(key,value){this.values.set(key,{at:Date.now(),value});}
 async local(){
  const space=await statfs(this.d.dir);this.record('resources',{free:space.bavail*space.bsize,rss:process.memoryUsage().rss,loopMs:this.delay.percentile(99)/1e6});this.delay.reset();

 }
 async distribution(){const original=await this.baseline;try{const current=await distributionFingerprint();this.record('distribution',original?{present:current===original}:undefined);}catch{this.record('distribution',undefined);}}
 pause(){this.abort.abort();}
 snapshot({signal}={}){if(this.abort.signal.aborted)this.abort=new AbortController();if(this.snapshotPending)return this.snapshotPending;this.snapshotPending=inspectSnapshot(this.d.dir,{signal:signal?AbortSignal.any([signal,this.abort.signal]):this.abort.signal}).then(v=>this.record('storage',v)).catch(()=>this.record('storage',undefined)).finally(()=>{this.snapshotPending=null;});return this.snapshotPending;}
}
