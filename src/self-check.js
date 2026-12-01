// Read-only health view. Opening/paging never runs a probe or changes a conversation.
export function selfCheckView(){
 const box=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');box.id='self-check';box.append(summary,body);document.body.append(box);summary.textContent='村の状態を確認中';
 let pending;
 async function update(options={}){
  if(pending)return pending;
  pending=(async()=>{try{
   const params=new URLSearchParams(Object.entries(options).map(([k,v])=>[k,JSON.stringify(v)]));
   const r=await fetch('/api/direct/self-check'+(params.size?'?'+params:''),{signal:AbortSignal.timeout(8000)});
   if(r.status===409){summary.textContent='検査が更新されました。最新の一覧を開いてください';body.replaceChildren();button('最新の一覧',()=>update());return;}
   if(!r.ok)throw Error();
   const s=await r.json(),issues=s.checks.filter(c=>['abnormal','unconfirmed'].includes(c.state));
   summary.textContent=s.error?'村の検査を確認できません':!s.lastCompleted?'村の検査は未完了です':s.paused?'村の検査は一時停止中':(s.issueCount??issues.length)?'村に確認が必要な問題があります':'村の検査で問題は見つかっていません';
   body.replaceChildren();
   for(const text of [s.error,s.omittedChecks?'全 '+s.totalChecks+'件中 '+(s.offset+1)+'〜'+(s.offset+s.checks.length)+'件の範囲（要確認項目を表示）。非表示項目は正常とは限りません。':null,...issues.map(c=>(c.target||'村')+': '+c.impact+'。'+c.next),s.investigation,s.limitation].filter(Boolean)){const p=document.createElement('p');p.textContent=text;body.append(p);}
   const stamp=document.createElement('p');stamp.textContent=s.lastCompleted?'検査更新: '+new Date(s.lastCompleted).toLocaleString():'検査未完了';body.append(stamp);
   if(s.offset)button('先頭へ',()=>update());
   if(s.nextOffset!==null&&s.nextOffset!==undefined)button('次の検査項目',()=>update({offset:s.nextOffset,at:s.snapshotAt}));
   for(const [action,label] of [['check','再検査'],[s.paused?'resume':'pause',s.paused?'検査を再開':'定期検査を一時停止']])button(label,async()=>{
    const response=await fetch('/api/direct/human/self-check',{method:'POST',headers:{'Content-Type':'application/json','X-Village-Human-UI':'1'},body:JSON.stringify({action})});if(!response.ok)throw Error();await update();
   });
  }catch{summary.textContent='村の検査情報を取得できません';body.textContent='接続を確認してください。保存された画面は現在の正常性を保証しません。';}})().finally(()=>{pending=null;});return pending;
 }
 function button(label,action){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await action();}catch{summary.textContent='操作結果を確認できません。再送せず状態を確認してください';}finally{b.disabled=false;}};body.append(b);}
 return {update,disconnected(){summary.textContent='村の更新接続を確認できません';}};
}
