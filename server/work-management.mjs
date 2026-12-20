import {createHash} from 'node:crypto';
import {agentControls} from './agent-lifecycle.mjs';
import {applyGraph,validateGraph} from './unified-requests.mjs';
import {recordedNodes} from './request-integrity.mjs';
const fail=m=>{throw Object.assign(Error(m),{status:409});};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const live=r=>['queued','sent','running'].includes(r.runModel?.state.kind);
function source(d,id){const a=d.agent(id);d.writableProject(a.projectId);if(a.deletedAt||a.location==='mayor'||d.data.projects.some(p=>!p.deletedAt&&p.leaderAgentId===id))fail('停止した非秘書・非現リーダーを指定してください');return a;}
function stopped(d,a){if(agentControls(a).state!=='terminated'||a.processVerification?.remainingOwned!==0||d.data.runs.some(r=>r.agentId===a.id&&live(r)))fail('正式停止・所有process終了と追跡/予約runなしを確認してください');}
async function authority(d,a,runId){
 const r=d.flow.run(runId),p=d.data.projects.find(p=>p.id===a.projectId);
 if(!r?.humanRequestId||r.agentId!==p?.leaderAgentId||r.runModel.state.kind!=='running')fail('同Projectの受付済み現リーダーが必要です');
 const q=d.flow.root(r.humanRequestId),w=d.flow.work(q,r.workId);if(q.projectId!==a.projectId)fail('管理依頼Project不一致');await d.flow.actor(q,w,r.id);
 return {actorRunId:r.id,humanRequestId:q.id,workId:w.id,inputIds:[...(r.inboxBatch||[])]};
}
function input(x,keys){if(!x||typeof x.operationId!=='string'||!/^[-\w]{8,100}$/.test(x.operationId)||typeof x.planHash!=='string'||typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>4000||Object.keys(x).some(k=>!keys.includes(k)))fail('operationId/planHash/actorRunId/reasonと対象を指定してください');}
function prior(d,x){const old=d.data.requests.flatMap(q=>q.requestGraph?.operations||[]).find(o=>o.id===x.operationId);if(old){if(old.payload!==JSON.stringify(x))fail('operationIdの再利用です');return structuredClone(old.receipt);}return null;}
export function transferWorkPlan(d,id,targetId){
 const a=source(d,id),b=d.writableAgent(d.agent(targetId));
 if(id===targetId||a.projectId!==b.projectId||b.location!=='workshop'||['terminated','stopping'].includes(agentControls(b).state))fail('同Projectの稼働工房担当を指定してください');
 const quarantined=d.data.requests.filter(q=>q.integrity&&recordedNodes(q).some(n=>n?.assignee===id)).map(q=>q.id);
 const works=d.data.requests.filter(q=>!q.integrity).flatMap(q=>q.requestGraph.nodes.filter(w=>w.assignee===id&&['active','waiting','review','submitted'].includes(w.state.kind)).map(w=>({humanRequestId:q.id,workId:w.id,projectId:q.projectId,revision:q.revision,parentId:w.parentId,state:w.state,currentRunId:w.currentRunId,reservation:w.selfResume?.current?.status||null,planned:w.planned,graphDigest:hash(q.requestGraph)})));
 const plan={sourceAgentId:id,targetAgentId:targetId,sourceRevision:a.metadataRevision||0,targetRevision:b.metadataRevision||0,works,quarantined,runs:d.data.runs.filter(r=>r.agentId===id).map(r=>({id:r.id,state:r.runModel.state})),note:'担当責任だけを移す。旧run/入力/成果/許可は保持し、実行・再送しない。新担当による明示継続まで保留。'};
 return {...plan,planHash:hash(plan)};
}
export async function transferWork(d,id,x){return d.locked('projects',()=>d.locked('request-graph',()=>d.persist(async()=>{
 input(x,['operationId','planHash','actorRunId','reason','targetAgentId']);const old=prior(d,x);if(old)return old;
 const a=source(d,id),auth=await authority(d,a,x.actorRunId),plan=transferWorkPlan(d,id,x.targetAgentId);stopped(d,a);
 if(plan.planHash!==x.planHash||plan.quarantined.length)fail('対象変更または隔離記録。planを確認してください');
 if(!plan.works.length)fail('移管する仕事がありません');
 for(const item of plan.works){const q=d.flow.root(item.humanRequestId),w=d.flow.work(q,item.workId),r=d.flow.run(w.currentRunId);if(q.projectId!==a.projectId||w.planned||w.selfResume?.current?.status==='scheduled'||!r||!['ended','cancelled'].includes(r.runModel.state.kind))fail('予約・未終端・別Projectの仕事は移管できません');}
 const receipt={operationId:x.operationId,kind:'work-transfer',sourceAgentId:id,targetAgentId:x.targetAgentId,...auth,reason:x.reason,plan,at:new Date().toISOString(),execution:'not-started'};
 for(const item of plan.works){const q=d.flow.root(item.humanRequestId);applyGraph(d.data,q,{type:'transfer',actor:'program',requestId:item.workId,agentId:x.targetAgentId,operationId:x.operationId});if(item.workId===q.rootWorkId)q.finalAgentId=x.targetAgentId;q.revision++;}
 // Receipt lives in the existing operation registry, not a new handover ledger.
 const q=d.flow.root(plan.works[0].humanRequestId);q.requestGraph.operations.push({id:x.operationId,payload:JSON.stringify(x),receipt});
 for(const id of new Set(plan.works.map(w=>w.humanRequestId)))validateGraph(d.data,d.flow.root(id));
 a.metadataRevision=(a.metadataRevision||0)+1;await d.save();return structuredClone(receipt);
})));}
export function endMonitorPlan(d,requestId){
 const q=d.flow.root(requestId),w=d.flow.work(q,q.rootWorkId),a=source(d,w.assignee);
 if(q.integrity||!w.metadata?.diagnosticPurpose||q.projectId!==a.projectId||q.requestGraph.nodes.some(n=>n.assignee!==a.id))fail('同Projectの常設診断だけが対象です');
 const plan={humanRequestId:q.id,agentId:a.id,revision:q.revision,graphDigest:hash(q.requestGraph),reservation:w.selfResume?.current||null,runs:d.data.runs.filter(r=>r.humanRequestId===q.id).map(r=>({id:r.id,state:r.runModel.state})),reports:(q.reports||[]).map(r=>r.id),note:'監視終了による取り下げ。達成認定や過去報告の再送ではありません。'};
 return {...plan,planHash:hash(plan)};
}
export async function endMonitor(d,requestId,x){return d.locked('projects',()=>d.locked('request-graph',()=>d.persist(async()=>{
 input(x,['operationId','planHash','actorRunId','reason']);const old=prior(d,x);if(old)return old;
 const plan=endMonitorPlan(d,requestId),q=d.flow.root(requestId),a=source(d,plan.agentId),auth=await authority(d,a,x.actorRunId);stopped(d,a);
 if(plan.planHash!==x.planHash)fail('監視状態が変わりました');
 if(d.data.runs.some(r=>r.humanRequestId===q.id&&live(r)))fail('診断実行・受付を先に照合してください');
 applyGraph(d.data,q,{type:'end-monitor',actor:'program',requestId:q.rootWorkId,reason:'管理操作による監視終了: '+x.reason});
 q.cancelledAt=new Date().toISOString();q.revision++;
 const receipt={operationId:x.operationId,kind:'monitor-ended',...auth,humanRequestId:q.id,agentId:a.id,reason:x.reason,plan,at:q.cancelledAt,outcome:'withdrawn',originalPermission:'preserved'};
 q.requestGraph.operations.push({id:x.operationId,payload:JSON.stringify(x),receipt});validateGraph(d.data,q);await d.save();return structuredClone(receipt);
})));}
