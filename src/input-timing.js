// Elapsed browser observations, not wall-clock synchronization or a native receipt.
export class InputTiming {
 constructor({report,clock=()=>performance.now()}={}){this.report=report;this.clock=clock;this.pending=new Map();}
 begin(agentId,requestId){this.pending.set(requestId,{agentId,at:this.clock(),events:new Set()});if(this.pending.size>100)this.pending.delete(this.pending.keys().next().value);}
 event(requestId,event){const x=this.pending.get(requestId);if(!x||x.events.has(event))return;x.events.add(event);const elapsedMs=this.clock()-x.at;if(elapsedMs<=3600000)void Promise.resolve(this.report({requestId,agentId:x.agentId,event,elapsedMs})).catch(()=>{});if(x.events.size===2||elapsedMs>3600000)this.pending.delete(requestId);}
 rendered(agentId,hasRendered){for(const [id,x] of this.pending)if(x.agentId===agentId&&hasRendered(id))this.event(id,'input-render-frame');}
}
