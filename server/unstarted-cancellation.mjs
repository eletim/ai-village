import {createHash} from 'node:crypto';
const fail=message=>{throw Error(message);};
/** Cancellation of an unused registration, not proof of a successful run or stop. */
export function cancellableRegistration(data,a){
 if(a.connection?.connectionType!=='local'||a.managedSlot||!a.creationInput||!a.cwd?.startsWith('/')||a.cwd==='/'||!a.error||!Number.isFinite(Date.parse(a.createdAt)))fail('起動前失敗のローカル登録だけ取り消せます');
 if(['workspaceId','initialTabId','tabId','sessionName','launchReceipt','launchEvidence','initialInput','runtimeUpgrade','ownedProcesses','terminatedAt'].some(k=>a[k]))fail('起動または停止の識別情報があります。通常の所有確認が必要です');
 if(data.runs.some(r=>r.agentId===a.id)||data.requests.some(q=>q.requestGraph?.nodes.some(w=>w.assignee===a.id))||(data.conversations||[]).some(c=>c.agentId===a.id)||a.nativeTurns?.length||a.runtimeMigrations?.length)fail('入力・実行・会話の履歴がある登録は取り消せません');
 return {id:a.id,requestId:a.requestId,cwd:a.cwd,createdAt:a.createdAt,creationInput:a.creationInput};
}
export const unstartedAbsenceScript=`import os,sys,json,pathlib,datetime
x=json.loads(sys.argv[1]);cwd=os.path.realpath(x['cwd']);uid=os.getuid();checked=0;preexisting=0;privilegedSsh=0
cutoff=datetime.datetime.fromisoformat(x['createdAt'].replace('Z','+00:00')).timestamp()-5
boot=int(next(l.split()[1] for l in pathlib.Path('/proc/stat').read_text().splitlines() if l.startswith('btime ')));hz=os.sysconf('SC_CLK_TCK')
for p in pathlib.Path('/proc').iterdir():
 if not p.name.isdigit() or int(p.name)==os.getpid():continue
 try:
  if p.stat().st_uid!=uid:continue
  stat=(p/'stat').read_text();fields=stat[stat.rfind(')')+2:].split()
  if boot+int(fields[19])/hz<cutoff:preexisting+=1;continue
  checked+=1
  try:where=os.path.realpath(os.readlink(p/'cwd'))
  except PermissionError:
   # A root sshd-owned login process cannot be a local PurpleMux launch. Its
   # descendants are still checked independently; no other denial is ignored.
   parent=pathlib.Path('/proc')/fields[1]
   if (p/'comm').read_text().strip()=='sshd' and parent.stat().st_uid==0 and (parent/'comm').read_text().strip()=='sshd':privilegedSsh+=1;continue
   raise
  except FileNotFoundError:continue
  args=(p/'cmdline').read_bytes().decode(errors='replace')
  if where==cwd or where.startswith(cwd+'/') or x['id'] in args or cwd in args:raise ValueError('関連する可能性のあるプロセスが存在します')
 except FileNotFoundError:continue
root=pathlib.Path.home()/'.purplemux'/'workspaces'
layouts=0
for p in root.glob('*/layout.json'):
 layouts+=1
 if x['id'] in p.read_text():raise ValueError('登録IDに対応する保存Workspaceが存在します')
print(json.dumps({'absent':True,'processesChecked':checked,'layoutsChecked':layouts,'predatingRegistration':preexisting,'privilegedSshLogins':privilegedSsh}))
`;
export async function verifyUnstartedCancellation(d,a){
 const identity=cancellableRegistration(d.data,a);
 const check=async()=>{
  const v=await d.pmux(a,'workspaces');if(!Array.isArray(v.workspaces))fail('Workspace一覧を確認できません');
  if(v.workspaces.some(w=>JSON.stringify(w).includes(a.id)||JSON.stringify(w).includes(a.cwd)))fail('対応する可能性のあるWorkspaceが存在します');
  return v.workspaces.map(w=>w.id).sort();
 };
 const before=await check();
 const proof=JSON.parse(await d.execute(a,['python3','-c',unstartedAbsenceScript,JSON.stringify(identity)]));
 const after=await check();
 if(!proof.absent||JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(identity)!==JSON.stringify(cancellableRegistration(d.data,a)))fail('取り消し対象の不在または登録が変化しました');
 return {kind:'unstarted-registration-cancelled',at:new Date().toISOString(),identityDigest:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),proof,workspaceIds:after,note:'未使用登録の取消。起動受付不明と過去の停止失敗を保持。実行成功・プロセス停止の申告ではありません。'};
}
