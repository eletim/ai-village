import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {stat,statfs,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
const exec=promisify(execFile);
// Read-only source, SQLite online backup, isolated process. No live integrity writes.
const program=`import sqlite3,sys,json,resource,hashlib
resource.setrlimit(resource.RLIMIT_AS,(256*1024*1024,256*1024*1024))
src=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True,timeout=2)
dst=sqlite3.connect(sys.argv[2]);src.backup(dst,pages=128);src.close()
checks=[r[0] for r in dst.execute('PRAGMA quick_check')]
ids={kind:{r[0] for r in dst.execute('select id from records where kind=?',(kind,))} for kind in ['agents','runs','requests','projects','conversations']}
missing=0
for kind,body in dst.execute("select kind,body from records where kind in ('runs','agents','conversations')"):
 x=json.loads(body)
 for field,target in [('humanRequestId','requests'),('projectId','projects'),('conversationId','conversations')]:
  if x.get(field) and x[field] not in ids[target]:missing+=1
handover_invalid=0
for body, in dst.execute("select body from records where kind='agents'"):
 a=json.loads(body);receipt=a.get('secretaryHandover')
 if not receipt:continue
 try:
  plan=receipt['plan'];payload=json.loads(receipt['payload']);hashed={k:v for k,v in plan.items() if k!='planHash'}
  digest=hashlib.sha256(json.dumps(hashed,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
  if digest!=plan['planHash'] or receipt['sourceAgentId']!=a['id'] or receipt['targetAgentId'] not in ids['agents'] or payload['operationId']!=receipt['operationId']:handover_invalid+=1
 except (KeyError,TypeError,ValueError):handover_invalid+=1
print(json.dumps({'integrity':checks==['ok'],'missingReferences':missing,'handoverInvalid':handover_invalid}));dst.close()
`;
export async function inspectSnapshot(dir,{signal,timeout=30000}={}){
 const source=join(dir,'village.sqlite'),info=await stat(source),wal=await stat(source+'-wal').catch(()=>({size:0})),space=await statfs(dir);
 if(space.bavail*space.bsize<Math.max((info.size+wal.size)*3,64*1024*1024))throw Error('snapshotの安全な空き容量がありません');
 const temp=await mkdtemp(join(dir,'.self-check-'));
 try{const {stdout}=await exec('python3',['-c',program,source,join(temp,'snapshot.sqlite')],{timeout,signal,killSignal:'SIGKILL',maxBuffer:8192});return JSON.parse(stdout);}
 finally{await rm(temp,{recursive:true,force:true});}
}
