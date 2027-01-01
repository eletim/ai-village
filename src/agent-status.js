import {visualState} from './completions.js';
const labels={login_required:'ログイン待ち',reply_wait:'返答待ち',busy:'作業中',running:'作業中',idle:'待機中',completed:'応答完了',waiting_input:'入力待ち',failed:'実行失敗',interrupted:'中断',unknown:'状態不明',send_unknown:'送信結果未確認',unavailable:'接続不可',stopping:'停止処理中',stop_unknown:'停止未確認',starting:'起動中',queued:'送信待ち',terminated:'停止済み',deleting:'削除処理中',delete_failed:'削除失敗'};
const descriptions={starting:'専用プロセスの起動を確認しました。初回入力の受付を照合中です。再送せずお待ちください。',login_required:'Claudeの認証期限切れなどによりログインが必要です。現役PurpleMuxタブで /login を完了してください。完了までは通常送信を停止します。',idle:'入力を受け付けられる待機状態です。',stopping:'停止要求を処理しています。プロセスの終了はまだ確認していません。',stop_unknown:'停止の完了を確認できません。対象プロセスと停止結果の照合が必要です。',unknown:'現在の接続・プロセス・セッションを確認できません。待機や業務失敗を意味しません。',send_unknown:'入力が届いたか確認できません。重複実行を避けるため再送せず照合してください。',deleting:'削除要求を処理しています。対象の停止と削除の確認が完了するまで表示します。',delete_failed:'削除処理が完了していません。対象を残して失敗理由を表示しています。',failed:'直近の実行が失敗しました。実行結果の理由を確認してください。'};
/** Display only. Never changes lifecycle, controls, historical outcomes or receipts. */
export function agentStatus(a,entries=[],projects=[],online=true){
 if(a.runtimeRetiredTo)return {state:'retired',label:'管理退役',detail:'旧管理権限は無効です。停止結果は移行記録で確認してください。履歴は保持し、新しいAgentから開始します。'};
 const project=projects.find(p=>p.id===a.projectId),deletion=a.deletion||project?.deletion;
 let state=visualState(a,entries),reason='';
 if(deletion?.status==='partial'){
  state='delete_failed';reason=deletion.remaining?.find(m=>m.id===a.id)?.error||deletion.error||deletion.workspaceError||'';
 }else if(deletion?.status==='running')state='deleting';
 else if(a.state==='stop_unknown'||a.agentModel?.intent==='stop'&&a.error){state='stop_unknown';reason=a.error||'';}
 else if(!online)state='unknown';
 else if(a.startupProgress===true)state='starting';
 else if(state==='stopping'){} // no observation yet is normal during a live stop operation
 else if(['unknown','disconnected'].includes(a.connectionState)||['unknown','unavailable'].includes(a.lifecycle))state='unknown';
 else if(a.authenticationRequired===true)state='login_required';
 else if(a.state==='idle'){
  const current=(a.nativeTurns||[]).filter(t=>!a.observedSessionId||t.sessionId===a.observedSessionId);
  const latest=current.at(-1)||(a.observedSessionId?entries.filter(e=>(e.sessionId||e.agentSessionId)===a.observedSessionId):entries).at(-1);
  if(['failed','interrupted'].includes(latest?.state)&&!a.authenticationRecovered)state=latest.state;
 }
 if(!labels[state])state='unknown';
 return {state,label:labels[state],detail:[descriptions[state],reason].filter(Boolean).join(' ')};
}

export function activeTerminalLink(a){
 if(Object.hasOwn(a,'terminalLink'))return a.terminalLink;
 if(!a.workspaceId||!a.tabId||a.deletedAt||a.runtimeRetiredTo)return null;
 try{const url=new URL(a.terminalUrl||a.connection?.baseUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;url.searchParams.set('workspace',a.workspaceId);url.searchParams.set('tab',a.tabId);return url.href;}catch{return null;}
}
