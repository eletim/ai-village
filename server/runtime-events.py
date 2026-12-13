# Provider semantics only. The index supplies persisted state and byte offsets.
import sys,json,os,re,hashlib,time

def digest(s):return hashlib.sha256(s.encode()).hexdigest()
def text(blocks):
 if isinstance(blocks,str):return blocks
 return '\n'.join(b.get('text','') for b in (blocks or []) if b.get('type') in ('input_text','output_text','text'))

def parse_event(db,provider,x,offset):
 at=x.get('timestamp');v=x.get('payload',{});kind=v.get('type');meta=v.get('internal_chat_message_metadata_passthrough') or {}
 def turn(tid):
  t=db.get('turn',tid)
  if t is None:
   t={'id':tid,'state':'running','startedAt':at,'output':'','offset':offset,'messageOffsets':True};db.put('turn',tid,t)
  return t
 def message(tid,uid,body,phase=None):
  db.put('message',str(offset),{'turnId':tid,'id':uid,'text':body,'at':at,'offset':offset,**({'phase':phase} if phase else {})})
 if provider=='codex':
  if x.get('type')=='turn_context':db.put('model','model',{'model':v.get('model'),'serviceTier':v.get('service_tier'),'recordedAt':at})
  if x.get('type')=='event_msg' and kind=='task_started':
   db.current=v.get('turn_id')
   if db.current:turn(db.current)
  tid=v.get('turn_id') or meta.get('turn_id') or db.current
  if x.get('type')=='response_item' and v.get('role')=='user' and tid:
   kinds=meta.get('content_item_kinds',[])
   if kinds and 'user.text' not in kinds:return
   body=text(v.get('content'));uid=v.get('id') or 'offset:'+str(offset)
   if not body.startswith(('<environment_context>','<permissions instructions>')):db.input({'explicitTurn':bool(v.get('turn_id') or meta.get('turn_id')),'source':'response','id':uid,'turnId':tid,'hash':digest(body),'offset':offset,'text':body})
  if x.get('type')=='event_msg' and kind=='user_message' and tid:
   body=v.get('message','');db.input({'source':'event','id':'offset:'+str(offset),'turnId':tid,'hash':digest(body),'offset':offset,'text':body})
  t=db.get('turn',tid) if tid else None
  if x.get('type')=='response_item' and v.get('role')=='assistant' and t:
   body=text(v.get('content'))
   phase={'commentary':'commentary','final_answer':'final','final':'final'}.get(v.get('phase')) if v.get('type')=='message' and v.get('recipient') in (None,'all') else None
   if body:message(tid,v.get('id') or str(offset),body,phase);t['outputFromMessages']=True;db.put('turn',tid,t)
  if x.get('type')=='event_msg' and kind in ('task_complete','turn_aborted'):
   tid=v.get('turn_id');t=db.get('turn',tid) if tid else None
   if t:
    error=v.get('error');failed=error is not None or t['state']=='failed'
    t.update(state='failed' if failed else 'completed' if kind=='task_complete' else 'interrupted',completedAt=at,completionEvent='offset:'+str(offset),completionOffset=offset)
    if error is not None:t.update(runtimeError=error,error=error.get('message','Runtime error') if isinstance(error,dict) else str(error),errorCode=error.get('codex_error_info') if isinstance(error,dict) else None)
    if kind=='task_complete' and isinstance(v.get('last_agent_message'),str):
     t['finalOutput']=v['last_agent_message']
     if not t.get('outputFromMessages'):t['output']=v['last_agent_message']
    db.put('turn',tid,t)
 elif provider=='claude':
  if x.get('isSidechain'):return
  uid=x.get('uuid');parent=x.get('parentUuid');m=x.get('message',{});content=m.get('content',[])
  # CLI-local /login is not a model turn or a transport input. Only recognize
  # the exact CLI envelope; stdout must be chained to that known local command.
  body=text(content)
  local_login=x.get('entrypoint')=='cli' and isinstance(content,str) and re.fullmatch(r'<command-name>\s*/login\s*</command-name>\s*<command-message>login</command-message>\s*<command-args>\s*</command-args>',body.strip())
  local_output=x.get('entrypoint')=='cli' and isinstance(content,str) and db.get('local-command',parent) and re.fullmatch(r'<local-command-stdout>[\s\S]*</local-command-stdout>',body.strip())
  if x.get('type')=='user' and uid and (local_login or local_output):
   db.put('local-command',uid,{'kind':'login'})
   if db.parent(parent):db.parent(uid,db.parent(parent))
   return
  # Compaction summaries are written as plain user lines (isMeta false in Claude Code 2.1.3xx); they continue the current turn, never start one.
  if x.get('type')=='user' and (x.get('isCompactSummary') or x.get('isVisibleInTranscriptOnly')):
   if uid and db.current:db.parent(uid,db.parent(db.current) or db.current)
   return
  if x.get('type')=='user' and not x.get('isMeta') and not (isinstance(content,list) and any(b.get('type')=='tool_result' for b in content)):
   if not uid:return
   db.current=uid;t=turn(uid);db.parent(uid,uid)
   # A background task finishing while Claude is idle starts a turn of its own with a plain user
   # line marked origin.kind=task-notification. It is the harness, not a person: the turn is kept
   # (its output is the Agent's), but it records no input, so it never competes with a run's input.
   if (x.get('origin') or {}).get('kind')=='task-notification':
    t['trigger']='task-notification';db.put('turn',uid,t);return
   body=text(content)
   db.input({'explicitTurn':True,'source':'claude-user','id':uid,'turnId':uid,'hash':digest(body),'offset':offset,'text':body})
  elif uid and db.parent(parent):
   tid=db.parent(parent);db.parent(uid,tid)
   queued=(x.get('attachment') or {}) if x.get('type')=='attachment' else {}
   # A background task's completion notice is delivered as a queued_command too, but it is the
   # harness reporting its own work, not a human/steering input; counting it made the owning run
   # look interrupted by foreign input. It still continues the turn (parent chain above).
   notice=queued.get('commandMode')=='task-notification' or (queued.get('origin') or {}).get('kind')=='task-notification'
   if queued.get('type')=='queued_command' and not notice:
    body=queued.get('prompt')
    if isinstance(body,str):db.input({'explicitTurn':True,'source':'claude-queued','id':uid,'turnId':tid,'hash':digest(body),'offset':offset,'text':body})
   if x.get('type')=='assistant':
    if not x.get('isApiErrorMessage') and m.get('model')!='<synthetic>':db.put('model','model',{'model':m.get('model'),**({'effort':x['effort']} if x.get('effort') in ('low','medium','high','xhigh','max') else {}),'serviceTier':(m.get('usage') or {}).get('speed'),'recordedAt':at})
    t=db.get('turn',tid);body=text(content)
    if body:message(tid,uid,body,('final' if m.get('stop_reason') in ('end_turn','stop_sequence') else 'commentary') if not x.get('isApiErrorMessage') and m.get('model')!='<synthetic>' else None)
    if x.get('isApiErrorMessage') is True:t.update(state='failed',outputFromMessages=True,outputThrough=offset,error=x.get('error') or 'runtime-api-error',completedAt=at,completionEvent=uid,completionOffset=offset)
    elif m.get('stop_reason') in ('end_turn','stop_sequence','max_tokens'):t.update(state='interrupted' if m.get('stop_reason')=='max_tokens' else 'completed',finalOutput=body,outputFromMessages=True,outputThrough=offset,completedAt=at,completionEvent=uid,completionOffset=offset)
    elif m.get('stop_reason')=='tool_use':t.update(state='running',outputFromMessages=True)
    db.put('turn',tid,t)

if __name__=='__main__':
 try:
  if 'index_read' not in globals():
   from runtime_index import index_read
  print(json.dumps(index_read(sys.argv[1],sys.argv[2],json.loads(sys.argv[3]) if len(sys.argv)>3 else None,parse_event),ensure_ascii=False))
 except Exception:
  print(json.dumps({'available':False,'reason':'runtime-index-error','turns':[],'inputs':[]}))
