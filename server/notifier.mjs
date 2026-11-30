import {destinationPatch} from './notification-destination.mjs';
import { spawn } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

// AWM transport contract: notify send --title ... --message ... --click ... .
// Credentials and NOTIFY_CONFIG precedence belong to the CLI, never to our API.
export class VillageNotifier {
  constructor({ dir, environment = process.env } = {}) {
    this.dir = resolve(dir || environment.VILLAGE_STATE_DIR || '.runtime');
    this.environment = { ...environment };
    this.destination = {};
    this.enabled = !['0','false','off'].includes((environment.VILLAGE_NOTIFICATIONS || 'true').toLowerCase());
    this.executable = environment.VILLAGE_NOTIFY_BIN || 'notify';
    const timeout = Number(environment.VILLAGE_NOTIFY_TIMEOUT_MS || 10000);
    this.timeout = Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 30000) : 10000;
    this.officeUrl = null;
    try {
      const url = new URL(environment.VILLAGE_OFFICE_URL);
      if (['http:','https:'].includes(url.protocol) && !url.username && !url.password && /^\/(office|agents)\/?$/.test(url.pathname) && !url.hash) {url.pathname='/agents';this.officeUrl = url.href;}
    } catch { /* A missing/invalid destination must not break the village. */ }
    this.diagnosticPending=new Map();this.seen = new Set(); this.queue = Promise.resolve(); this.latest = null; this.journalAvailable = true;
  }
  async init() {
    try {const settings=JSON.parse(await readFile(resolve(this.dir,'notification-settings.json'),'utf8'));if(typeof settings.enabled!=='boolean')throw Error('Invalid notification settings');const parsed=destinationPatch(settings);this.enabled=parsed.enabled;this.destination={...(parsed.server?{server:parsed.server}:{}),...(parsed.topic?{topic:parsed.topic}:{})};}catch(error){if(error.code!=='ENOENT')this.enabled=false;}
    try {
      await mkdir(this.dir,{recursive:true});
      for (const line of (await readFile(resolve(this.dir,'notifications.jsonl'),'utf8')).split('\n').filter(Boolean)) {
        // A partial trailing record after a crash is not grounds to replay history.
        try { const entry=JSON.parse(line); this.seen.add(entry.messageId); this.latest=entry;this.observeDiagnostic(entry); } catch {}
      }
    } catch(error) {
      if(error.code!=='ENOENT') {
        // If deduplication history cannot be read, skip delivery rather than
        // replaying messages or preventing the village from starting.
        this.journalAvailable=false;this.latest={status:'notification_journal_unavailable',delivered:false};
      }
    }
  }
  async configure(input) {
    const patch=destinationPatch(typeof input==='boolean'?{enabled:input}:input);
    const task=this.queue.catch(()=>{}).then(async()=>{
      const file=resolve(this.dir,'notification-settings.json');
      const enabled=patch.enabled??this.enabled;
      const destination={...(patch.resetDestination?{}:this.destination),...(patch.server?{server:patch.server}:{}),...(patch.topic?{topic:patch.topic}:{})};
      await mkdir(this.dir,{recursive:true});
      await writeFile(file+'.tmp',JSON.stringify({enabled,...destination})+'\n',{mode:0o600});
      await rename(file+'.tmp',file);this.enabled=enabled;this.destination=destination;return this.status();
    });
    this.queue=task.catch(()=>{});return task;
  }
  status() {
    return { enabled:this.enabled, destination:{...this.destination}, destinationSource:Object.keys(this.destination).length?'village-override':'notify-cli', destinationConfigured:!!this.officeUrl, journalAvailable:this.journalAvailable,
      latest:this.latest?{status:this.latest.status,delivered:this.latest.delivered,reason:this.latest.reason}:null, deliveryMeaning:'notify CLI exit 0 means server accepted; device receipt/click is not confirmed' };
  }
  observeDiagnostic(entry){if(entry.status==='attempting')this.diagnosticPending.set(entry.messageId,Date.parse(entry.at));else this.diagnosticPending.delete(entry.messageId);}
  diagnosticStatus(){return {count:this.diagnosticPending.size,oldest:this.diagnosticPending.size?Math.min(...this.diagnosticPending.values()):null};}
  async record(entry) {
    await appendFile(resolve(this.dir,'notifications.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600});
    this.latest=entry;this.observeDiagnostic(entry);
  }
  // Journal a deliberate non-delivery so it can be explained later. Nothing is sent and the
  // message ID is consumed, so a later enqueue of the same ID cannot turn it into a send.
  suppress({id,kind='reply',agentId,reason}) {
    if(!this.journalAvailable||this.seen.has(id))return Promise.resolve({status:'duplicate_or_unavailable',delivered:false});
    this.seen.add(id);
    const task=this.queue.catch(()=>{}).then(async()=>{
      const entry={messageId:id,kind,...(agentId?{agentId}:{}),at:new Date().toISOString(),status:'suppressed',reason,delivered:false};
      await appendFile(resolve(this.dir,'notifications.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600});return entry;
    });
    this.queue=task.catch(()=>{});return task;
  }
  enqueue(message) {
    if(!this.journalAvailable)return Promise.resolve({status:'notification_journal_unavailable',delivered:false});
    if(message.role!=='assistant' || this.seen.has(message.id))return Promise.resolve({status:'duplicate_or_internal',delivered:false});
    this.seen.add(message.id);this.diagnosticPending.set(message.id,Date.now());
    const task=this.queue.catch(()=>{}).then(async()=>{
      let clickUrl=this.officeUrl;
      if(message.agentId){
        if(!/^[0-9a-f-]{36}$/.test(message.agentId))throw new Error('Invalid Agent ID');
        if(clickUrl){const url=new URL(clickUrl);url.pathname='/agents';url.search='';url.hash=`agent-${message.agentId}`;clickUrl=url.href;}
      }
      const base={messageId:message.id,kind:message.kind || 'reply',clickUrl,...(message.projectId?{projectId:message.projectId}:{})};
      const skip=!this.enabled?'disabled':!this.officeUrl?'office_url_missing_or_invalid':null;
      if(skip){const result={...base,at:new Date().toISOString(),status:skip,delivered:false};await this.record(result);return result;}
      // Claim before the external side effect; neither restart nor UI restoration retries it.
      await this.record({...base,at:new Date().toISOString(),status:'attempting',delivered:false});
      const title=message.kind==='request'?'AI村 · 依頼全体の完了':message.kind==='test'?'AI村 · 通知テスト':'AI村 · Agentの応答完了';
      const prose=message.content || (message.attachments?.length ? `画像が${message.attachments.length}枚届きました。Agent Workspaceで確認できます。` : '');
      const content=Array.from(prose).slice(0,2000).join('')+(Array.from(prose).length>2000?'…':'');
      // Recheck after queueing and journaling, immediately before starting transport.
      // An OFF committed before this gate suppresses even an already queued claim.
      const gate=await (this.deliveryGate?.(message,()=>this.send(title,content,clickUrl))||{pending:this.send(title,content,clickUrl)});
      const outcome=gate.reason?{status:'suppressed',reason:gate.reason,projectId:gate.projectId,delivered:false}:await gate.pending;
      const result={...base,at:new Date().toISOString(),...outcome};
      await this.record(result);return result;
    });
    // Only sanitized diagnostics. Never return/log the CLI's output or environment.
    this.queue=task.catch(()=>{
      this.latest={messageId:message.id,status:'notification_journal_failed',delivered:false};return this.latest;
    });
    return this.queue;
  }
  send(title, message, clickUrl = this.officeUrl) {
    return new Promise(resolve=>{
      let child, timer, done=false;
      const finish=result=>{if(done)return;done=true;clearTimeout(timer);resolve(result);};
      try {
        const overrides=Object.entries(this.destination).flatMap(([key,value])=>['--'+key,value]);
        child=spawn(this.executable,['send','--title',title,'--message',message,'--click',clickUrl,...overrides],{env:this.environment,stdio:'ignore',detached:true});
      } catch {finish({status:'cli_unavailable',delivered:false});return;}
      timer=setTimeout(()=>{
        try{process.kill(-child.pid,'SIGKILL');}catch{}
        finish({status:'timed_out',delivered:false});
      },this.timeout);
      child.on('error',error=>finish({status:error.code==='ENOENT'?'cli_unavailable':'cli_start_failed',delivered:false}));
      child.on('close',code=>finish({status:code===0?'sent':'cli_failed',delivered:code===0,exitCode:code,...(code===2?{reason:'cli_configuration_error'}:code===22?{reason:'http_error'}:{})}));
    });
  }
  async test(agentId) {
    return this.enqueue({id:`test:${randomUUID()}`,role:'assistant',kind:'test',agentId,content:'AI村の通知テストです。クリックすると対象のAgentまたは設定したページを開きます。'});
  }
  async flush() { await this.queue; }
}
