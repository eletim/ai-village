// Read-only, bounded inventory of saved identities; never expands by cwd/name/ancestry.
export const cleanupInventoryScript=`import json,sys,subprocess,os
x=json.loads(sys.argv[1]);out={'processes':[],'sessions':[]}
boot=open('/proc/sys/kernel/random/boot_id').read().strip()
for r in x['processes']:
 v=dict(r)
 try:
  s=open('/proc/'+str(r['pid'])+'/stat').read();t=s[s.rfind(')')+2:].split();v.update(status='present',currentStart=t[19],currentBoot=boot,state=t[0])
 except FileNotFoundError:v['status']='absent'
 except Exception:v['status']='unknown'
 out['processes'].append(v)
p=subprocess.run(['tmux','-L','purple','list-sessions','-F','#{session_name}'],capture_output=True,text=True,timeout=10)
for name in x['sessions']:out['sessions'].append({'sessionName':name,'status':('present' if name in p.stdout.splitlines() else 'absent') if p.returncode==0 else 'unknown'})
print(json.dumps(out))`;
export function cleanupTargets(a,slot,peer){
 const processes=[...(a.ownedProcesses||[]),...(slot?.ownedProcesses||[]),...(a.launchReceipt?.pid?[{pid:a.launchReceipt.pid,start:a.launchReceipt.startTicks,bootId:a.launchReceipt.bootId}]:[]),...(slot?.shell?.pid?[{pid:slot.shell.pid,start:slot.shell.startTicks,bootId:slot.shell.bootId}]:[]),...(peer?.items||[]).flatMap(i=>i.record?[i.record]:[])];
 const displays=[{tabId:a.tabId,sessionName:a.sessionName},slot?.shell,a.launchReceipt,{tabId:a.initialTabId,sessionName:a.initialInput?.sessionName||(a.initialTabId&&a.initialTabId===slot?.shell?.tabId?slot.shell.sessionName:null)||(a.initialTabId&&a.initialTabId===a.launchReceipt?.tabId?a.launchReceipt.sessionName:null)},...(peer?.items||[]).map(i=>i.display)].filter(x=>x?.tabId);
 return {processes:[...new Map(processes.map(r=>[r.pid+':'+r.start,r])).values()],sessions:[...new Set([a.sessionName,a.initialInput?.sessionName,a.launchReceipt?.sessionName,...displays.map(x=>x.sessionName)].filter(Boolean))],displays:[...new Map(displays.map(x=>[x.tabId+':'+(x.sessionName||''),x])).values()]};
}
export async function assessCleanup(d,a,slot,peer,items,conflicts,error){
 const targets=cleanupTargets(a,slot,peer);let observation,readError;
 try{observation=JSON.parse(await d.execute(a,['python3','-c',cleanupInventoryScript,JSON.stringify(targets)]));}catch(e){readError=e.message;}
 const inventory=[];
 for(const r of targets.processes){const v=observation?.processes?.find(x=>x.pid===r.pid&&x.start===r.start);inventory.push({kind:'process',id:'pid:'+r.pid+':'+r.start,record:r,status:!v?'unknown':v.status==='present'&&v.currentStart!==r.start?'blocked':v.status==='present'&&r.bootId&&v.currentBoot!==r.bootId?'blocked':v.status,reason:!v?'process observation unavailable':v.status==='present'&&v.currentStart!==r.start?'PID generation changed':v.status==='present'&&r.bootId&&v.currentBoot!==r.bootId?'boot changed':v.state==='Z'?'zombie: exited but not reaped':v.status,observation:v});}
 for(const name of targets.sessions){const v=observation?.sessions?.find(x=>x.sessionName===name);inventory.push({kind:'session',id:name,status:v?.status||'unknown',reason:v?.status||'session observation unavailable'});}
 for(const display of targets.displays){const i=items.find(i=>i.display?.tabId===display.tabId||i.id==='display:'+display.tabId);inventory.push({kind:'display',id:display.tabId,status:!i?'unknown':i.display&&i.display.sessionName!==display.sessionName?'blocked':i.status==='absent'?'absent':i.status==='ready'?'present':'blocked',reason:i?.reason||'display not covered by peer plan'});}
 const nonempty=targets.processes.length>0&&targets.sessions.length>0&&targets.displays.length>0;
 const complete=!!peer&&!error&&!readError&&!conflicts.length&&nonempty&&inventory.every(i=>i.status==='absent')&&targets.displays.every(x=>!!x.sessionName)&&items.length>0&&items.every(i=>i.status==='absent');
 const sessionRemains=inventory.some(i=>i.kind==='session'&&i.status==='present')||items.some(i=>String(i.reason).includes('session remains'));
 const unsupportedSessions=inventory.filter(i=>i.kind==='session'&&i.status==='present'&&![a.sessionName,slot?.shell?.sessionName].includes(i.id));
 const alreadyStopped=!!a.terminatedAt&&a.processVerification?.remainingOwned===0&&sessionRemains;
 const unsafe=unsupportedSessions.length>0||alreadyStopped||(!a.tabId||!a.sessionName)&&sessionRemains||!!error||conflicts.length>0||inventory.some(i=>i.status==='unknown'||i.kind==='process'&&i.status==='blocked')||items.some(i=>i.status==='blocked'&&!String(i.reason).includes('session remains'));
 const next=complete?{action:'done',command:null,reason:'保存所有対象を再照会し、全対象不在を確認しました。'}:
 unsafe||!nonempty?{action:'resolve-evidence',command:'agents cleanup-receipt '+a.id,reason:'不明/所有不一致/共有/記録不足を解消するまで停止・forceを繰り返さないでください。空計画は不在証明ではありません。'}:
 sessionRemains?{action:'stop-if-authorized',command:'agents stop '+a.id,reason:'セッションが残存しています。停止と掃除まで明示許可済みなら削除後も正式stopを一度実行し、stop-statusとcleanup-planで再照合します。受付不明なら先に照会し再送しません。'}:
 {action:'cleanup-if-authorized',command:'agents cleanup-plan '+a.id,reason:'掃除許可の範囲で新しい計画と一致するcleanupを実行し、再計画で全対象不在を確認してください。forceは別途明示許可された場合だけ。'};
 return {status:complete?'all-absent':unsafe||!nonempty?'unconfirmed':'remaining',allAbsent:complete,inventory,coverage:{nonempty,peerAvailable:!!peer,error:error||readError||null},unresolvedReasons:[...(conflicts.length?['shared ownership: '+conflicts.join(',')]:[]),...unsupportedSessions.map(i=>'正式agents stopの対象外の保存セッション: '+i.id),...(alreadyStopped?['停止確認後もセッション残存。同じstopを繰り返さず対象/所有を照合してください。']:[]),...(!nonempty?['保存対象の一覧が不足しています。']:[])],next};
}
export function cleanupReceiptNext(op){
 if(op.state!=='received')return {action:'receipt-first',command:'agents cleanup-receipt '+op.plan?.agentId,reason:'受付/応答不明。保存receiptとcleanup-planを先に照会し、同じ掃除や停止を盲目的に再送しないでください。同operationIdのcleanup再照会はpeer receiptの読取だけです。'};
 const remains=op.result?.items?.some(i=>String(i.reason).includes('session remains'));
 return {action:'replan',command:'agents cleanup-plan '+op.plan?.agentId,reason:(remains?'session remains: 同じcleanupを繰り返さず、削除後stopが有効か新計画で照合。':'保存結果は全対象不在の証明ではありません。')+'停止/掃除が許可済みなら同一依頼で続行し、未確認はagents stop-status/cleanup-receiptを照会。'};
}
