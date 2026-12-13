// Read metadata from the exact running Claude's executable/environment. Never
// output credentials, refresh/reset them, or send a conversational input.
export const authenticationStatusScript=`import os,sys,json,pathlib,subprocess
sid=sys.argv[1];matches=[]
for p in pathlib.Path('/proc').iterdir():
 if not p.name.isdigit():continue
 try:
  if p.stat().st_uid!=os.getuid() or (p/'comm').read_text().strip()!='claude':continue
  args=(p/'cmdline').read_bytes().split(b'\\0')
  if not any(args[i] in [b'--session-id',b'--resume'] and args[i+1].decode()==sid for i in range(len(args)-1)):continue
  matches.append(p)
 except (FileNotFoundError,PermissionError,ProcessLookupError):continue
if len(matches)!=1:print(json.dumps({'available':False}));sys.exit()
p=matches[0];generation=(p/'stat').read_text().split(')')[-1].split()[19]
try:
 env=dict(x.split(b'=',1) for x in (p/'environ').read_bytes().split(b'\\0') if b'=' in x)
 result=subprocess.run([os.readlink(p/'exe'),'auth','status','--json'],env=env,cwd=os.readlink(p/'cwd'),capture_output=True,timeout=5)
 value=json.loads(result.stdout)
 same=generation==(p/'stat').read_text().split(')')[-1].split()[19]
 print(json.dumps({'available':same and isinstance(value.get('loggedIn'),bool),'loggedIn':value.get('loggedIn') is True}))
except Exception:print(json.dumps({'available':False}))
`;
export const failedAuthenticationTurn=snapshot=>{const t=snapshot?.turns?.at(-1);return snapshot?.available&&!snapshot.incompleteTail&&t?.state==='failed'&&t.error==='authentication_failed'?t:null;};
export async function observeAuthentication(d,a,snapshot,status){
 const t=failedAuthenticationTurn(snapshot);
 if(a.provider!=='claude'||!t||!status.alive||!['idle','ready-for-review'].includes(status.cliState)||status.agentSessionId!==snapshot.sessionId)return null;
 const old=a.authenticationObservation;
 if(old?.sessionId===snapshot.sessionId&&old.turnId===t.id&&Date.now()-old.at<10000)return old;
 let v;try{v=JSON.parse(await d.execute(a,['python3','-c',authenticationStatusScript,snapshot.sessionId]));}catch{v={available:false};}
 return {sessionId:snapshot.sessionId,turnId:t.id,at:Date.now(),available:v.available===true,loggedIn:v.available===true&&v.loggedIn===true};
}
