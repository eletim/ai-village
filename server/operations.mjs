import {cleanupReceiptNext} from './cleanup-assessment.mjs';
import {recoveryList,recoveryRead,recoveryWrite,recoveryGuidance} from './result-recovery.mjs';
import {cleanupPlan,cleanupAgent,cleanupGuidance} from './agent-cleanup.mjs';
import {registrationGuidance} from './registration-guidance.mjs';
import {unregisterAgent,unregisterPlan} from './agent-unregister.mjs';
import {operationOutcome,operationResponse} from './operation-outcome.mjs';
import {readTrackedHistory} from './tracked-history.mjs';
import {agentActions,actionUsage,conversationDisplayUsage,conversationDecisionUsage} from './agent-rules.mjs';
import {SECRETARY_COMMANDS_HELP} from './secretary-commands.mjs';
import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const inputError=message=>Object.assign(new Error(message),{status:400});

// The same registry serves the secretary, HTTP and the human CLI. Adding a village
// operation doesn't require adding a new LLM action or teaching a keyword router.
// `--run RUN` (or --run=RUN) may appear anywhere; the rest are the positional arguments.
function secretaryCommand(direct,action,args){
 let run,assignee,target,diagnostic;const rest=[];
 for(let i=0;i<args.length;i++){
  if(args[i]==='--run'){if(run!==undefined||i+1>=args.length)throw inputError('--run RUN を1つ指定してください。');run=args[++i];}
  else if(args[i].startsWith('--run=')){if(run!==undefined)throw inputError('--run RUN を1つ指定してください。');run=args[i].slice(6);}
  else if(args[i]==='--assignee'||args[i].startsWith('--assignee=')){
   if(action!=='order'||assignee!==undefined)throw inputError('--assignee は新規orderで1つだけ指定してください。');
   assignee=args[i]==='--assignee'?args[++i]:args[i].slice(11);
   if(!assignee||assignee.startsWith('--'))throw inputError('--assignee AGENT_ID を指定してください。');
  }
  else if(args[i]==='--target'){if(action!=='order'||target!==undefined)throw inputError('--target JSON はorderだけで1つ指定してください');target=JSON.parse(args[++i]);if(!target||typeof target!=='object'||Array.isArray(target))throw inputError('--target JSON を指定してください');}
  else if(args[i]==='--diagnostic'){if(action!=='order'||diagnostic)throw inputError('--diagnostic は新規診断orderだけです');diagnostic=true;}
  else if(args[i].startsWith('--'))throw inputError('不明なオプションです: '+args[i]);
  else rest.push(args[i]);
 }
 if(run===undefined)throw inputError('--run に発言の末尾の <village run="…"/> の値を指定してください。使い方: village help');
 const c=direct.secretaryCommands,text=value=>{if(typeof value!=='string'||!value.trim())throw inputError('本文を指定してください。使い方: village help');return value;};
 const count=(...allowed)=>{if(!allowed.includes(rest.length))throw inputError(action+' の引数の数が違います。使い方: village help');};
 if(action==='finish'){count(0);return c.finish(run);}
 if(action==='order'){count(1);return c.order(run,text(rest[0]),assignee,target,diagnostic);}
 if(action==='followup'){count(1,2);return rest.length===2?c.followup(run,rest[0],text(rest[1])):c.followup(run,undefined,text(rest[0]));}
 if(action==='accept'){count(1,2);return c.accept(run,text(rest.at(-1)),rest.length===2?rest[0]:undefined);}
 if(action==='ask'){count(1,2);return c.ask(run,text(rest.at(-1)),rest.length===2?rest[0]:undefined);}
 if(action==='withdraw'){count(2);return c.withdraw(run,rest[0],text(rest[1]));}
 count(0);return c.status(run);
}
export class VillageOperations {
  constructor({dir}, notifier, {web, images, todos, prs, direct, travelRegistry} = {}) {
    this.dir = dir;
    const secretaryUsage=SECRETARY_COMMANDS_HELP.split('\n');
    this.commands = [
      // Secretary operations first, so `help` shows them before the detailed registry.
      ...(direct?[['order',0,true],['followup',1,true],['accept',2,true],['ask',3,true],['withdraw',4,true],['status',5,false]].map(([action,line,mutation])=>({name:action,usage:secretaryUsage[line].replace(/^village /,'')+' '+(action==='order'?secretaryUsage.slice(6).join(' '):secretaryUsage[6]),mutation,run:args=>secretaryCommand(direct,action,args)})):[]),
      ...(direct?[{name:'finish',usage:'finish --run RUN (契約5の担当範囲を追加作業・待機なしで提出。品質/達成認定ではない)',mutation:true,run:args=>secretaryCommand(direct,'finish',args)}]:[]),
      ...(travelRegistry?[
        {name:'travel list',usage:'travel list (registered computers and folders; IDs and revision)',run:args=>{if(args.length)throw inputError('引数は不要です');return travelRegistry.snapshot();}},
        {name:'travel update',usage:'travel update JSON {revision,entity:computer|folder,action:add|edit|delete,id?,computerId?,name?,sshHost?,cwd?,notes?}',mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定してください');return travelRegistry.update(JSON.parse(args[0]));}}
      ]:[]),
      ...(direct?[{name:'self-check history',usage:'self-check history RUN_ID (explicit bounded historical read; never adopts current runtime)',run:args=>{if(args.length!==1)throw inputError('RUN_IDを指定してください');const r=direct.flow.run(args[0]);if(!r)throw inputError('runが見つかりません');return readTrackedHistory(direct,direct.agent(r.agentId),r);}},{name:'self-check status',usage:'self-check status [JSON {keys:[checkKey],offset,limit,at}] (saved observations only; missingKeys is not healthy)',run:args=>{if(args.length>1)throw inputError('対象keyまたはページのJSONを一つ指定してください');return direct.selfCheck?.snapshot(args.length?JSON.parse(args[0]):{})||{error:'検査は未起動です',checks:[]};}},{name:'rules get',usage:'rules get work|report [ACTION] (read-only contract or operation help)',run:args=>{let agentId;const at=args.indexOf('--agent');if(at>=0){if(at!==args.length-2)throw inputError('--agent AGENT_ID');agentId=args[at+1];args=args.slice(0,at);}const rules=direct.rulesFor(agentId);if(args.length===2&&args[0]==='work')return rules.action(args[1]);if(args.length!==1)throw inputError('rules get work|report [ACTION]');return rules.specification(args[0]);}},{name:'agents instructions',usage:'agents instructions AGENT_ID (read-only startup contract, migration diagnosis and registrationGuidance)',run:args=>{if(args.length!==1)throw inputError('Agent ID required');return {...direct.instructionStatus(args[0]),recoveryGuidance};}},{name:'agents list',usage:'agents list',run:args=>{if(args.length)throw inputError('usage: agents list');return direct.discovery();}}]:[]),
      ...(direct?[
        {name:'conversations retry-delivery',usage:'conversations retry-delivery JSON {conversationId,actorRunId,operationId,deliveryId} 確定失敗の配送だけ再試行。不明は再送禁止。',mutation:true,run:args=>direct.conversations.retryDelivery(JSON.parse(args[0]))},
        {name:'conversations get',usage:'conversations get CONVERSATION_ID [ACTOR_RUN_ID] (Agent: always pass current run; ordered turn view)',run:args=>{if(![1,2].includes(args.length))throw inputError('CONVERSATION_ID [ACTOR_RUN_ID]');return direct.conversations.read(args[0],args[1]);}},
        {name:'conversations display',usage:conversationDisplayUsage,mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定してください');return direct.conversations.display(JSON.parse(args[0]));}},
        {name:'conversations read',usage:'conversations read CONVERSATION_ID ACTOR_RUN_ID JSON {kind:turn|purpose|delivery|relay,id} or array (1-16 materials)',run:args=>{if(args.length!==3)throw inputError('CONVERSATION_ID ACTOR_RUN_ID JSON');return direct.conversations.material(args[0],args[1],JSON.parse(args[2]));}},
        {name:'conversations followup',usage:'conversations followup JSON {conversationId,actorRunId,operationId,purposeId,instruction} (completed: new referenced work; secretary judges scope, records original or current human permission)',mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定してください');return direct.conversations.followup(JSON.parse(args[0]));}},
        ...['input','job','amend','withdraw','decide'].map(action=>({name:'conversations '+action,usage:action==='input'?'conversations input JSON {conversationId,actorRunId,operationId,instruction} (target? interpreted human reference; otherwise retained human scope)':action==='decide'?conversationDecisionUsage:(action==='job'?'新規依頼の担当指定は assigneeAgentId（省略時Projectリーダー）。継続時は指定不可。 ':'')+'conversations '+action+' JSON {conversationId,actorRunId,operationId,instruction,authorization:{runId,quote},humanRequestId?,deliveryId?,expectedPurposeVersion?,reason?,reopenRunId?}',mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定してください');return direct.conversations[action](JSON.parse(args[0]));}})),
        {name:'projects leader',usage:'projects leader PROJECT_ID REVISION AGENT_ID|- (new jobs only)',mutation:true,run:args=>{if(args.length!==3)throw inputError('PROJECT_ID REVISION AGENT_ID|-');return direct.putProject({revision:Number(args[1]),leaderAgentId:args[2]==='-'?null:args[2]},args[0]);}},
        {name:'workshops delete',usage:'workshops delete WORKSHOP_ID JSON {updatedAt} (registration only; rejects active Agent/Project references; preserves closed history and external resources)',mutation:true,run:args=>{if(args.length!==2)throw inputError('工房IDと最新updatedAtを指定してください');return direct.deleteWorkshop(args[0],JSON.parse(args[1]));}},
        {name:'workshops pattern',usage:'workshops pattern WORKSHOP_ID JSON_ARRAY_8_OR_NULL (none|line|diamond; top row left to right, then bottom)',mutation:true,run:args=>{if(args.length!==2)throw inputError('工房IDと8セルのJSON配列を指定してください');return direct.putWorkshop({iconPattern:JSON.parse(args[1])},args[0]);}},
        {name:'runtime-reset plan',usage:'runtime-reset plan (read-only inventory; includes unresolved work and inputs)',run:args=>{if(args.length)throw inputError('引数は不要です');return direct.resetPlan();}},
        {name:'runtime-reset prepare',usage:'runtime-reset prepare JSON {operationId,planHash,reason,force?:true,freshStart?:true} (explicit operator authorization; backup and dispatch fence; no stop)',mutation:true,run:args=>{if(args.length!==1)throw inputError('JSON required');return direct.prepareReset(JSON.parse(args[0]));}},
        ...['advance','resume'].map(action=>({name:'runtime-reset '+action,usage:'runtime-reset '+action+' OPERATION_ID (advance stops owned runtimes and prepares replacement; resume opens runtime for new work only; no old work continuation)',mutation:true,run:args=>{if(args.length!==1)throw inputError('OPERATION_ID required');return direct[action==='advance'?'advanceReset':'resumeReset'](args[0]);}})),
        {name:'runtime-reset get',usage:'runtime-reset get OPERATION_ID',run:args=>{if(args.length!==1)throw inputError('OPERATION_ID required');const o=direct.data.runtimeResets?.find(o=>o.id===args[0]);if(!o)throw inputError('Reset not found');return structuredClone(o);}},
        {name:'agents create',usage:'agents create JSON({requestId,workshopId,cwd,name,provider,location,projectId?,launchProfile?:{version:1,provider:claude,model:full-ID,effort:low|medium|high|xhigh|max}})',mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定してください');return direct.create(JSON.parse(args[0]));}},
        ...['prepare-runtime','adopt-runtime'].map(action=>({name:'agents '+action,usage:'agents '+action+' AGENT_ID JSON '+(action==='prepare-runtime'?'{operationId,revision}':'{operationId,revision,handover,preserveClosedHistory?:true,preserveEndedHistory?:true}')+' (authorized same-Agent session preparation; preserves work; adoption requires confirmed managed-runtime stop)',mutation:true,run:args=>{if(args.length!==2)throw inputError('Agent IDとJSONを指定してください');return direct[action==='prepare-runtime'?'prepareRuntime':'adoptRuntime'](args[0],JSON.parse(args[1]));}})),
        {name:'agents reconcile-runtime-adoption',usage:'agents reconcile-runtime-adoption AGENT_ID JSON {operationId,revision,adoptionOperationId} (verify and commit only an already saved unused managed shell; never creates or launches)',mutation:true,run:args=>{if(args.length!==2)throw inputError('Agent IDとJSONを指定してください');return direct.reconcileRuntimeAdoption(args[0],JSON.parse(args[1]));}},
        {name:'agents handover-plan',usage:'agents handover-plan SOURCE_SECRETARY TARGET_SECRETARY',run:args=>{if(args.length!==2)throw inputError('SOURCE TARGET');return direct.secretaryHandoverPlan(...args);}},
        {name:'agents handover',usage:'agents handover SOURCE JSON {operationId,planHash,targetAgentId,actorRunId,reason} (secretaries only; authorized same-project leader; stopped source only; preserves unknowns, never retries)',mutation:true,run:args=>{if(args.length!==2)throw inputError('SOURCE JSON');return direct.handoverSecretary(args[0],JSON.parse(args[1]));}},
        {name:'agents transfer-work-plan',usage:'agents transfer-work-plan SOURCE TARGET (non-secretary responsibility; no execution)',run:args=>{if(args.length!==2)throw inputError('SOURCE TARGET');return direct.transferWorkPlan(...args);}},
        {name:'agents transfer-work',usage:'agents transfer-work SOURCE JSON {operationId,planHash,targetAgentId,actorRunId,reason} (current Project leader; stopped source; preserves history; no retry)',mutation:true,run:args=>{if(args.length!==2)throw inputError('SOURCE JSON');return direct.transferWork(args[0],JSON.parse(args[1]));}},
        {name:'requests end-monitor-plan',usage:'requests end-monitor-plan HUMAN_REQUEST_ID (diagnostic only)',run:args=>{if(args.length!==1)throw inputError('HUMAN_REQUEST_ID');return direct.endMonitorPlan(args[0]);}},
        {name:'requests end-monitor',usage:'requests end-monitor HUMAN_REQUEST_ID JSON {operationId,planHash,actorRunId,reason} (current Project leader; stopped diagnostic; withdraw and cancel reservations)',mutation:true,run:args=>{if(args.length!==2)throw inputError('HUMAN_REQUEST_ID JSON');return direct.endMonitor(args[0],JSON.parse(args[1]));}},
        {name:'agents deletion',usage:'agents deletion AGENT_ID (read-only saved registration/stop receipt)',run:args=>{if(args.length!==1)throw inputError('Agent ID required');return structuredClone(direct.agent(args[0]).deletion||null);}},
        {name:'agents stop-status',usage:'agents stop-status AGENT_ID (read-only saved stop observation; not fresh absence proof; after unknown stop inspect this and cleanup-plan before any new effect)',run:args=>{if(args.length!==1)throw inputError('AGENT_ID');const a=direct.agent(args[0]);return structuredClone({agentId:a.id,deletedAt:a.deletedAt||null,observation:a.agentModel?.observation||null,processVerification:a.processVerification||null,terminatedAt:a.terminatedAt||null,error:a.error||null,meaning:'保存済み停止観測。現在の全対象不在や未送信の証明ではありません。cleanup-planで再照会し不明な停止は再送しない。'});}},
        {name:'agents cleanup-plan',usage:'agents cleanup-plan AGENT_ID [--force] (read-only) '+cleanupGuidance,run:args=>{if(![1,2].includes(args.length)||(args[1]&&args[1]!=='--force'))throw inputError('AGENT_ID [--force]');return cleanupPlan(direct,args[0],{force:args[1]==='--force'});}},
        {name:'agents cleanup',usage:'agents cleanup AGENT_ID JSON {operationId,planVersion,planHash} [--force] '+cleanupGuidance,mutation:true,run:args=>{if(![2,3].includes(args.length)||(args[2]&&args[2]!=='--force'))throw inputError('AGENT_ID JSON [--force]');return cleanupAgent(direct,args[0],JSON.parse(args[1]),{force:args[2]==='--force'});}},
        {name:'agents cleanup-receipt',usage:'agents cleanup-receipt AGENT_ID (read-only)',run:args=>{if(args.length!==1)throw inputError('AGENT_ID');return (direct.agent(args[0]).cleanups||[]).map(op=>({...structuredClone(op),next:cleanupReceiptNext(op)}));}},
        {name:'agents unregister-plan',usage:'agents unregister-plan AGENT_ID (強制管理終了の影響計画。接続不要。impactに解除するリーダー指定・打ち切る仕事と実行を表示)',run:args=>{if(args.length!==1)throw inputError('Agent IDを指定してください');return unregisterPlan(direct,args[0]);}},
        {name:'agents unregister',usage:'agents unregister AGENT_ID JSON {operationId,revision,retirePlanHash?} (明示的な強制管理終了はretirePlanHashで実行。停止確認不要。通常は登録のみ。打ち切りを伴う削除は明示許可の範囲をunregister-planで照合しretirePlanHashを指定。遠隔停止なし。履歴保持)',mutation:true,run:args=>{if(args.length!==2)throw inputError('Agent IDとJSONを指定してください');return unregisterAgent(direct,args[0],JSON.parse(args[1]));}},
        {name:'agents delete',usage:'agents delete AGENT_ID JSON {operationId,revision} (explicit registration retirement; rejects unfinished work; attempts owned stop once; stopResult/residualCandidate separate; preserves history; unfinished work: inspect agents unregister-plan)',mutation:true,run:args=>{if(args.length!==2)throw inputError('Agent IDとJSONを指定してください');return direct.deleteAgent(args[0],JSON.parse(args[1]));}},
        {name:'agents stop',usage:'agents stop AGENT_ID '+registrationGuidance,mutation:true,run:args=>{if(args.length!==1)throw inputError('Agent IDを指定してください');return direct.stop(args[0]);}},
        {name:'agents reconcile-stopped-runtime',usage:'agents reconcile-stopped-runtime AGENT_ID JSON {operationId,revision} (reconcile a requested stop from exact successful initial-launch exit and fresh absence; no signal or resend) '+registrationGuidance,mutation:true,run:args=>{if(args.length!==2)throw inputError('Agent IDとJSONを指定してください');return direct.reconcileRuntimeStop(args[0],JSON.parse(args[1]));}},
        {name:'agents rename',usage:'agents rename AGENT_ID REVISION NAME',mutation:true,run:args=>{if(args.length!==3)throw inputError('ID REVISION NAMEを指定してください');return direct.updateAgent(args[0],{revision:Number(args[1]),name:args[2]});}},
        {name:'agents project',usage:'agents project AGENT_ID REVISION PROJECT_ID|-',mutation:true,run:args=>{if(args.length!==3)throw inputError('ID REVISION PROJECT_IDを指定してください');return direct.updateAgent(args[0],{revision:Number(args[1]),projectId:args[2]==='-'?null:args[2]});}},
        {name:'projects guide',usage:'projects guide PROJECT_ID [secretary] (latest policy; secretary view preserves custom constraints)',run:args=>{if(![1,2].includes(args.length))throw inputError('PROJECT_ID [secretary]を指定してください');return direct.projectGuides.get(args[0],args[1]);}},
        ...['projects','agents'].map(kind=>({name:kind+' order',usage:kind+' order ID REVISION INTEGER|null (ascending; unset last; agents: within project)',mutation:true,run:args=>{if(args.length!==3)throw inputError('ID REVISION INTEGER|nullを指定してください');const displayOrder=JSON.parse(args[2]),patch={revision:Number(args[1]),displayOrder};return kind==='projects'?direct.putProject(patch,args[0]):direct.updateAgent(args[0],patch);}})),
        {name:'projects list',usage:'projects list',run:args=>{if(args.length)throw inputError('引数は不要です');return direct.discovery().projects;}},
        {name:'projects create',usage:'projects create REQUEST_ID NAME',mutation:true,run:args=>{if(args.length!==2)throw inputError('REQUEST_ID NAMEを指定してください');return direct.putProject({requestId:args[0],name:args[1],workspaceMode:'project'});}},
        ...['suspend','resume'].map(operation=>({name:'projects '+operation,usage:'projects '+operation+' PROJECT_ID REVISION (display only; Agents, requests and notifications keep running)',mutation:true,run:args=>{if(args.length!==2)throw inputError('ID REVISIONを指定してください');return direct.putProject({revision:Number(args[1]),suspended:operation==='suspend'},args[0]);}})),
        {name:'projects prepare-migration',usage:'projects prepare-migration PROJECT_ID JSON {operationId,revision} (authorized legacy Project preparation; no stop or replay)',mutation:true,run:args=>{if(args.length!==2)throw inputError('PROJECT_ID JSON');return direct.prepareProjectMigration(args[0],JSON.parse(args[1]));}},
        {name:'projects delete-plan',usage:'projects delete-plan PROJECT_ID (confirm project, revision and all member Agents; running Agents will stop)',run:args=>{if(args.length!==1)throw inputError('PROJECT_IDを指定');return direct.projectDeletePlan(args[0]);}},
        {name:'projects delete',usage:'projects delete PROJECT_ID JSON {operationId,revision,members:[{id,revision}],cancelUnstarted?:[AGENT_ID]} (stop/delete ALL members; retry same payload on partial status)',mutation:true,run:args=>{if(args.length!==2)throw inputError('PROJECT_ID JSONを指定');return direct.deleteProject(args[0],JSON.parse(args[1]));}},
        {name:'projects rename',usage:'projects rename PROJECT_ID REVISION NAME',mutation:true,run:args=>{if(args.length!==3)throw inputError('ID REVISION NAMEを指定してください');return direct.putProject({revision:Number(args[1]),name:args[2]},args[0]);}},
      ]:[]),
      ...(direct?[
        {name:'reports status',usage:'reports status (village-wide; applies to new requests only)',run:args=>{if(args.length)throw inputError('引数は不要です');return direct.flow.reportStatus();}},
        {name:'reports configure',usage:'reports configure true|false (default OFF; saved settings preserved; no replay of existing requests)',mutation:true,run:args=>{if(args.length!==1)throw inputError('true/falseを指定してください');return direct.flow.configureReport(JSON.parse(args[0]));}},
        {name:'requests recovery-list',usage:'requests recovery-list [JSON {projectId,humanRequestId,offset,limit}] '+recoveryGuidance,run:args=>recoveryList(direct,args.length?JSON.parse(args[0]):{})},
        {name:'requests recovery-read',usage:'requests recovery-read JSON {humanRequestId,workId,targetRunId} (read only)',run:args=>recoveryRead(direct,JSON.parse(args[0]))},
        ...['append','decide'].map(kind=>({name:'requests recovery-'+kind,usage:'requests recovery-'+kind+' JSON {humanRequestId,workId,targetRunId,actorRunId,operationId,revision,boundary,identityHash,...} '+recoveryGuidance,mutation:true,run:args=>recoveryWrite(direct,kind,JSON.parse(args[0]))})),
        {name:'requests list',usage:'requests list [AGENT_ID]',run:args=>{if(args.length>1)throw inputError('Agent IDは1つまで');return direct.flow.list(args[0]);}},
        ...['wait','resolveWait'].map(name=>({name:'requests '+name,usage:'requests '+name+' JSON {humanRequestId,workId,actorRunId,operationId,reason,target?,resumeOn?,checkAt?,waitId?} 共通待ち記録。確認時刻は失敗/停止の期限ではない。',mutation:true,run:args=>direct.flow[name](JSON.parse(args[0]))})),
        {name:'requests get',usage:'requests get HUMAN_REQUEST_ID',run:args=>{if(args.length!==1)throw inputError('依頼IDを指定');return direct.flow.get(args[0]);}},
        {name:'requests results',usage:'requests results HUMAN_REQUEST_ID WORK_ID',run:args=>{if(args.length!==2)throw inputError('依頼IDと作業IDを指定');return direct.flow.results(...args);}},
        {name:'requests inputs',usage:'requests inputs HUMAN_REQUEST_ID WORK_ID',run:args=>{if(args.length!==2)throw inputError('依頼IDと作業IDを指定');return direct.flow.inputs(...args);}},
        ...Object.keys(agentActions).map(action=>({name:'requests '+action,usage:actionUsage(action),mutation:true,run:args=>{if(args.length!==1)throw inputError('JSONを1つ指定');return direct.flow[action](JSON.parse(args[0]));}})),
      ]:[]),
      ...(prs?.commands() || []),
      { name:'todos list', usage:'todos list', run:args=>{if(args.length)throw inputError('usage: todos list');return todos.snapshot();} },
      ...['add','edit','toggle','delete'].map(action=>({name:`todos ${action}`,usage:`todos ${action} REVISION ${action==='add'?'TEXT':action==='edit'?'ID TEXT':action==='toggle'?'ID true|false':'ID'}`,mutation:true,run:args=>{
        const count=action==='edit'||action==='toggle'?3:2;
        if(args.length!==count||! /^(0|[1-9][0-9]*)$/.test(args[0]))throw inputError('TODOのrevisionと引数を確認してください');
        if(action==='toggle'&&!['true','false'].includes(args[2]))throw inputError('完了状態はtrue/falseです');
        return todos.update({action,revision:Number(args[0]),id:action==='add'?undefined:args[1],text:action==='add'?args[1]:args[2],done:args[2]==='true'});
      }})),
      { name:'images help',usage:'images help (read-only: upload and show images in replies)',run:()=>({text:'画像は images upload LOCAL_FILE（PNG/JPEG/WebP）で実行PC上のファイルを登録し、返された ![説明](village-image:UUID) を返信本文にそのまま記載します。複数枚は参照を並べます。images list で登録済み画像を確認できます。内部ファイルパスや外部画像URLでは表示されません。許可された画像だけを使用してください。途中発言と確定回答で同じ参照を使用できます。'}) },
      { name:'images upload',usage:'node scripts/village.mjs images upload LOCAL_FILE (PNG/JPEG/WebP; reply with returned ![description](village-image:UUID); see images help)',run:()=>{throw inputError('images uploadは呼び出し元のscripts/village.mjsで実行してください。HTTPはPOST /api/imagesへ画像本体を送信します。サーバーパスは受け付けません。');} },
      { name:'images list', usage:'images list', run:args=>{if(args.length)throw inputError('usage: images list');return images.list();} },
      { name:'help', usage:'help', run:args=>{if(args.length)throw inputError('usage: help');return this.commands.filter(c=>!c.hidden).map(({name,usage,mutation})=>({name,usage,mutation:!!mutation}));} },
      { name:'notifications status', usage:'notifications status', run:args=>{if(args.length)throw inputError('usage: notifications status');return notifier?.status() || {enabled:false,unavailable:true};} },
      { name:'notifications configure',usage:'notifications configure true|false|JSON {enabled?,server?,topic?,resetDestination?}',mutation:true,run:args=>{if(args.length!==1)throw inputError('usage: notifications configure true|false|JSON');if(!notifier)throw inputError('通知処理がありません。');let input;try{input=JSON.parse(args[0]);}catch{throw inputError('通知設定はtrue/falseまたはJSONで指定してください');}return notifier.configure(input);} },
      { name:'notifications test', usage:'notifications test', mutation:true, run:async args=>{if(args.length)throw inputError('usage: notifications test');if(!notifier)throw inputError('通知処理がありません。');const result=await notifier.test();return {...result,ok:result.delivered};} },
      { name:'web read', usage:'web read URL', run:async args=>{if(args.length!==1)throw inputError('usage: web read URL');return web.read(args[0]);} },
    ];
  }
  resolve(argv) {
    if(!Array.isArray(argv)||!argv.length||argv.length>12||argv.some(arg=>typeof arg!=='string'||arg.length>(argv[0]==='agents'&&argv[1]==='adopt-runtime'?40000:argv[0]==='conversations'&&['input'].includes(argv[1])?20000:['requests','order','followup','accept','ask','withdraw'].includes(argv[0])?20000:argv[0]==='notifications'?4000:2000)))throw inputError('argvは1〜12個の文字列で指定してください。');
    const command=this.commands.find(command=>argv.slice(0,command.name.split(' ').length).join(' ')===command.name);
    if(!command)throw inputError('未対応の操作です。helpでマニュアルと操作一覧を確認してください。');
    return {command,args:argv.slice(command.name.split(' ').length)};
  }
  async execute(argv, issuer='cli') {
    let command,args;const operationId=randomUUID();
    try{({command,args}=this.resolve(argv));}catch(error){return {ok:false,operation:'invalid',error:error.message,status:error.status||400,operationId};}
    let result;
    try {const value=await command.run(args),outcome=operationOutcome(command.name,value);result={ok:outcome?.ok??value?.ok!==false,operation:command.name,result:operationResponse(command.name,value),...(outcome?{outcome,...(!outcome.ok?{error:outcome.reason}:{})}:{})};}
    catch(error){result={ok:false,operation:command.name,error:error.message,status:error.status||500,...(['agents stop','agents reconcile-stopped-runtime'].includes(command.name)?{outcome:{ok:false,phase:'unknown',completed:false,reason:error.message,next:registrationGuidance}}:{})};}
    // Rejected URLs/JSON may contain a mistakenly pasted credential. Never audit raw notification settings.
    const auditArgv=command.name==='notifications configure'?['notifications','configure','[redacted]']:argv;
    if(command.mutation)try{await appendFile(resolve(this.dir,'operations.jsonl'),JSON.stringify({at:new Date().toISOString(),operationId,issuer,argv:auditArgv,result})+'\n',{mode:0o600});}catch{
      return {...result,ok:false,operationId,error:'操作の結果はresultに保持していますが、操作監査ログを保存できませんでした。同じ対象の正式状態を確認し、外部操作を再送しないでください。',auditSaved:false};
    }
    return {...result,operationId};
  }
}
