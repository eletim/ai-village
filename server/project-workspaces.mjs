import {verifyVillageStartup} from './startup-format.mjs';
import {assertContractIdentity,assertSlotContract} from './contract-identity.mjs';
import {randomUUID,createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
export const projectManaged=p=>p?.workspaceMode==='project';
export async function ensureProjectWorkspace(d,p,a,boundary=()=>{}){return d.locked('project-binding:'+p.id,()=>ensureBinding(d,p,a,boundary));}
async function ensureBinding(d,p,a,boundary){
 boundary();
 const identity=await d.pmux(a,'project-workspace','identity');boundary();
 if(identity.version!==1||!identity.endpointId||!identity.providers?.includes('codex'))throw Error('Project workspace capability unavailable');
 if(!p.workspaceOwner){await d.persist(async()=>{boundary();p.workspaceOwner=randomUUID();p.workspaceBindings=[];await d.save();});}
 let b=p.workspaceBindings.find(b=>b.endpointId===identity.endpointId);
 if(!b){b={endpointId:identity.endpointId,operationId:randomUUID(),connection:structuredClone(a.connection),cwd:a.cwd,state:'preparing'};await d.persist(async()=>{boundary();p.workspaceBindings.push(b);await d.save();});}
 const request={villageId:p.workspaceOwner,projectId:p.id,operationId:b.operationId,cwd:b.cwd,name:p.name};
 let remote;
 boundary();if(b.attemptedAt)remote=await d.pmux(a,'project-workspace','get',JSON.stringify(request));
 else{await d.persist(async()=>{boundary();b.attemptedAt=new Date().toISOString();await d.save();});boundary();remote=await d.pmux(a,'project-workspace','create',JSON.stringify(request));}
 if(remote?.state!=='ready'||!remote.workspaceId){b.state='unknown';await d.save();throw Error('Project workspace creation unresolved; no automatic replay');}
 b.workspaceId=remote.workspaceId;b.state='ready';delete p.workspaceError;await d.save();boundary();return b;
}
export async function prepareProjectAgent(d,a,boundary=()=>{}){
 boundary();
 assertContractIdentity(a);
 const p=d.project(a.projectId);
 const capability=await d.pmux(a,'project-workspace','identity');boundary();
 if(!capability.providers?.includes(a.provider)||a.launchProfile&&!capability.launchProfiles?.includes(a.provider))throw Error('Managed provider/profile capability unavailable; no legacy fallback');
 const body=d.connectionRules(a).startup5(),contractHash=digest(body);
 verifyVillageStartup(body,contractHash);
 const b=await ensureProjectWorkspace(d,p,a,boundary);boundary();
 const slotId=randomUUID();a.managedSlot={id:slotId,generation:slotId,bindingEndpoint:b.endpointId};a.workspaceId=b.workspaceId;
 await d.save();boundary();
 const s=await d.pmux(a,'project-workspace','prepare',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,slotId,agentId:a.id,generation:slotId,provider:a.provider,...(a.launchProfile?{launchProfile:a.launchProfile}:{}),name:a.name,cwd:a.cwd,contract:body,contractHash}));
 assertSlotContract(a,s,contractHash);
 if(s.state!=='ready'||!s.shell)throw Error('Managed slot preparation unresolved');
 a.inputEnvelope={mode:'startup-v2',contract:5,hash:contractHash,installedAt:new Date().toISOString()};
 a.tabId=s.shell.tabId;a.initialTabId=s.shell.tabId;a.sessionName=s.shell.sessionName;a.initialInput={shellTabId:a.tabId,sessionName:a.sessionName};
 const url=new URL(a.connection.baseUrl);url.searchParams.set('workspace',a.workspaceId);url.searchParams.set('tab',a.tabId);a.terminalUrl=url.href;
 await d.save();boundary();return a;
}
export async function releaseProjectShell(d,a){
 if(!a.managedSlot)return;
 const p=d.project(a.projectId);await d.pmux(a,'project-workspace','release-shell',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,slotId:a.managedSlot.id}));
}
export async function managedProjectDeletion(d,p,action){
 for(const b of p.workspaceBindings||[]){
  if(b.state==='deleted')continue;
  const a={connection:b.connection};
  try{
   const i=await d.pmux(a,'project-workspace','identity');if(i.endpointId!==b.endpointId)throw Error('Endpoint identity changed');
   const request={villageId:p.workspaceOwner,projectId:p.id};
   const observed=await d.pmux(a,'project-workspace','get',JSON.stringify(request));
   if(observed?.operationId===b.operationId&&!b.workspaceId)b.workspaceId=observed.workspaceId;
   if(!observed||!b.workspaceId||observed.workspaceId!==b.workspaceId)throw Error('Workspace binding changed');
   const r=observed.state==='deleted'?observed:await d.pmux(a,'project-workspace',action,JSON.stringify(request));
   if(action==='delete'&&r.state!=='deleted')throw Error('Workspace deletion not verified');
   b.state=action==='delete'?'deleted':'deleting';delete b.error;
  }catch(e){b.state='unknown';b.error=e.message;await d.save();throw e;}
  await d.save();
 }
}

export async function syncProjectNames(d,p){
 for(const b of p.workspaceBindings||[]){
  try{const a={connection:b.connection};const identity=await d.pmux(a,'project-workspace','identity');if(identity.endpointId!==b.endpointId)throw Error('Endpoint changed');
   const observed=await d.pmux(a,'project-workspace','get',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id}));
   if(observed?.name!==p.name)await d.pmux(a,'project-workspace','rename',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,name:p.name}));
   delete b.nameError;
  }catch(e){b.nameError=e.message;}await d.save();
 }
}
export async function syncAgentName(d,a){
 if(!a.managedSlot)return;const p=d.project(a.projectId);
 try{await d.pmux(a,'project-workspace','rename-slot',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,slotId:a.managedSlot.id,name:a.name}));delete a.nameSyncError;}
 catch(e){a.nameSyncError=e.message;}await d.save();
}

export async function recordProjectProcesses(d,a){
 if(!a.managedSlot||a.initialInput)return;
 const p=d.project(a.projectId);await d.pmux(a,'project-workspace','record-processes',JSON.stringify({villageId:p.workspaceOwner,projectId:p.id,slotId:a.managedSlot.id,processes:a.ownedProcesses}));
}
