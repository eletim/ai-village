import {verifyLegacyWorkspacesAbsent} from './project-migration.mjs';
import {verifyUnstartedCancellation} from './unstarted-cancellation.mjs';
import {modelOf} from './run-lifecycle.mjs';
import {projectManaged,managedProjectDeletion} from './project-workspaces.mjs';
import {agentControls} from './agent-lifecycle.mjs';
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const now=()=>new Date().toISOString();
const key=members=>JSON.stringify(members.map(m=>({id:m.id,revision:m.revision})).sort((a,b)=>a.id.localeCompare(b.id)));
export function deletionPlan(d,id){
 const p=d.project(id),members=d.data.agents.filter(a=>a.projectId===id).map(a=>({id:a.id,revision:a.metadataRevision||0,name:a.name,state:agentControls(a).state}));
 return structuredClone({projectId:id,name:p.name,revision:p.deletion?.revision??p.revision,members:p.deletion?.members||members,deletion:p.deletion||null,workspaceBindings:p.workspaceBindings||[]});
}
export async function deleteProject(d,id,input){return d.locked('projects',async()=>{
 const p=d.project(id);
 if(!input||typeof input!=='object'||Array.isArray(input))fail('削除操作のJSONが必要です',400);
 if(typeof input.operationId!=='string'||!/^[\w-]{8,100}$/.test(input.operationId)||!Number.isInteger(input.revision)||!Array.isArray(input.members)||input.members.some(m=>!m||typeof m.id!=='string'||!Number.isInteger(m.revision)))fail('operationId、revision、確認したmembersが必要です',400);
 if(input.cancelUnstarted!==undefined&&(!Array.isArray(input.cancelUnstarted)||input.cancelUnstarted.some(id=>typeof id!=='string'||!input.members.some(m=>m.id===id))))fail('cancelUnstartedは確認した未起動登録IDの配列にしてください',400);
 const existing=p.deletion;
 if(existing){
  if(existing.operationId!==input.operationId||existing.revision!==input.revision||key(existing.members)!==key(input.members))fail('削除操作が更新されています。削除予定を再取得して確認してください');
  if(existing.status==='deleted')return structuredClone(existing);
 }else{
  const plan=deletionPlan(d,id);
  if(p.revision!==input.revision||key(plan.members)!==key(input.members))fail('Projectまたは所属が更新されています。削除予定を再取得して確認してください');
  await d.persist(async()=>{
  p.deletion={operationId:input.operationId,revision:input.revision,members:plan.members,status:'running',startedAt:now(),remaining:plan.members.map(m=>({id:m.id,name:m.name,error:'終了未確認'}))};
  for(const m of plan.members)d.updateAvailability(d.agent(m.id));
  // Durable intent before stopping anything. No rollback after a remote side effect.
  await d.save();
  });
 }
 await d.persist(async()=>{p.deletion.status='running';await d.save();});
 if(projectManaged(p)){const unresolved=d.data.runs.filter(r=>p.deletion.members.some(m=>m.id===r.agentId)&&(modelOf(r).state.outcome==='unconfirmed'||modelOf(r).state.kind==='sent'));if(unresolved.length){p.deletion.status='partial';p.deletion.workspaceError='未確認実行が残っています。停止前に照合してください: '+unresolved.map(r=>r.id).join(', ');await d.save();return structuredClone(p.deletion);}}
 if(projectManaged(p)){try{await managedProjectDeletion(d,p,'fence');}catch(e){p.deletion.status='partial';p.deletion.workspaceError=e.message;await d.save();return structuredClone(p.deletion);}}
 for(const member of p.deletion.members){
  const a=d.agent(member.id);let error=null;
  try{if(input.cancelUnstarted?.includes(a.id)){await d.locked(a.id,async()=>{if(!a.unstartedCancellation){const proof=await verifyUnstartedCancellation(d,a);await d.persist(async()=>{a.unstartedCancellation={...proof,operationId:input.operationId};await d.save();});}});}else {await d.stop(a.id,{requireProcessEvidence:true});if(agentControls(a).state!=='terminated')throw Error(a.error||'終了を確認できません');}}
  catch(e){if(e.persistenceFailure)throw e;error=e.message||'接続・終了結果不明';}
  await d.persist(async()=>{
   p.deletion.remaining=p.deletion.remaining.filter(m=>m.id!==a.id);
   if(error)p.deletion.remaining.push({id:a.id,name:a.name,error});
   else{a.deletedAt ||= now();a.deletedByProject=id;}
   await d.save();
  });
 }
 let workspaceError=null;
 if(projectManaged(p)&&!p.deletion.remaining.length){try{await verifyLegacyWorkspacesAbsent(d,p);await managedProjectDeletion(d,p,'delete');}catch(e){workspaceError=e.message;}}
 return d.persist(async()=>{
 p.deletion.workspaceError=workspaceError;
 p.deletion.status=p.deletion.remaining.length||workspaceError?'partial':'deleted';p.deletion.updatedAt=now();
 if(p.deletion.status==='deleted'){p.deletedAt=now();p.revision++;}
 await d.save();
 return structuredClone(p.deletion);
 });
});}
