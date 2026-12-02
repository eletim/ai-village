// Read-only health view. Opening/paging never runs a probe or changes a conversation.
export function selfCheckView(){
 const notices=document.createElement('section'),box=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');
 notices.id='self-check-notices';notices.setAttribute('aria-label','村からの確認事項');box.id='self-check';box.append(summary,body);document.body.append(notices,box);summary.textContent='村の状態（初回観測待ち）';
 let pending,disconnected=false;
 const paragraph=(parent,text)=>{const p=document.createElement('p');p.textContent=text;parent.append(p);return p;};
 function notice(text,item){const p=paragraph(notices,text);if(item?.agentId&&item?.conversationId){const a=document.createElement('a');a.href='/agents#agent-'+encodeURIComponent(item.agentId);a.textContent=' 会話を確認';p.append(a);}return p;}
 async function update(options={}){
  if(pending)return pending;
  pending=(async()=>{try{
   const params=new URLSearchParams(Object.entries(options).map(([k,v])=>[k,JSON.stringify(v)]));
   const r=await fetch('/api/direct/self-check'+(params.size?'?'+params:''),{signal:AbortSignal.timeout(8000)});
   if(r.status===409){summary.textContent='村の状態（検査が更新されました）';body.replaceChildren();button('最新の一覧',()=>update());return;}
   if(!r.ok)throw Error();
   const s=await r.json();notices.replaceChildren();
   if(disconnected)notice('村の更新接続を確認できません。入力の再送はせず、接続状況をご確認ください。');
   if(s.error)notice(s.error);
   if(s.paused)notice('村の定期検査は一時停止中です。現在の状態を継続確認していません。');
   for(const n of s.notices||[]){
    const text=(n.kind==='question'?'秘書からの確認：':'')+n.text+(n.context?'（'+n.context+'）':'');
    if(n.kind==='question'&&text.length>160){const p=notice(text.slice(0,140)+'…',n),details=document.createElement('details'),heading=document.createElement('summary');heading.textContent='確認事項の全文';details.append(heading);paragraph(details,text);p.after(details);}else notice(text,n);
   }
   summary.textContent='村の状態'+(!s.lastCompleted?'（初回観測待ち）':'');body.replaceChildren();
   paragraph(body,'検査 '+s.totalChecks+'件 / 要確認 '+s.issueCount+'件。要確認には未観測も含み、人間の操作が必要な件数ではありません。');
   if(s.omittedChecks)paragraph(body,'全 '+s.totalChecks+'件中 '+(s.offset+1)+'〜'+(s.offset+s.checks.length)+'件。非表示項目は正常とは限りません。');
   for(const c of s.checks){paragraph(body,(c.target||'村')+' ['+c.state+'] '+c.impact+'。'+c.next+'（観測: '+(c.observedAt?new Date(c.observedAt).toLocaleString():'未確認')+(c.refreshPending?' / 取得待ち':'')+'）');}
   for(const i of s.investigations||[])paragraph(body,i.name+': '+i.text+(i.pending?' / 未配送 '+i.pending+'件':''));
   if(!s.investigations?.length)paragraph(body,'現在有効な診断担当の登録はこの一覧では確認されていません。');
   paragraph(body,s.limitation);paragraph(body,s.lastCompleted?'検査更新: '+new Date(s.lastCompleted).toLocaleString():'検査未完了');
   if(s.offset)button('先頭へ',()=>update());
   if(s.nextOffset!==null&&s.nextOffset!==undefined)button('次の検査項目',()=>update({offset:s.nextOffset,at:s.snapshotAt}));
   for(const [action,label] of [['check','再検査'],[s.paused?'resume':'pause',s.paused?'検査を再開':'定期検査を一時停止']])button(label,async()=>{
    const response=await fetch('/api/direct/human/self-check',{method:'POST',headers:{'Content-Type':'application/json','X-Village-Human-UI':'1'},body:JSON.stringify({action})});if(!response.ok)throw Error();await update();
   });
  }catch{notices.replaceChildren();notice('村の検査情報を取得できません。入力の再送はせず、接続状況をご確認ください。');summary.textContent='村の状態（取得未確認）';body.textContent='保存された画面は現在の正常性を保証しません。';}})().finally(()=>{pending=null;});return pending;
 }
 function button(label,action){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await action();}catch{notices.replaceChildren();notice('操作結果を確認できません。再送せず状態を確認してください');}finally{b.disabled=false;}};body.append(b);}
 return {update,disconnected(){disconnected=true;notices.replaceChildren();notice('村の更新接続を確認できません。入力の再送はせず、接続状況をご確認ください。');},connected(){disconnected=false;return update();}};
}
