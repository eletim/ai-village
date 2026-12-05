// Confirmation is UI-only: no request/attachment work starts before consent.
export function directSendConfirmation(){
 const dialog=document.createElement('dialog');dialog.className='direct-send-confirm';
 dialog.setAttribute('aria-labelledby','direct-send-title');
 dialog.innerHTML='<form method="dialog"><h2 id="direct-send-title">直接送信の確認</h2><p data-message></p><div><button value="cancel" autofocus>キャンセル</button><button value="send">送信</button></div></form>';
 document.body.append(dialog);let resolve=null;
 const finish=value=>{const done=resolve;resolve=null;done?.(value==='send');};
 dialog.querySelector('form').addEventListener('submit',e=>{e.preventDefault();const value=e.submitter?.value||'cancel';dialog.close(value);finish(value);});
 dialog.addEventListener('cancel',()=>finish('cancel'));
 dialog.addEventListener('close',()=>{if(!dialog.open)finish(dialog.returnValue);});
 return async name=>{if(resolve)return false;dialog.querySelector('[data-message]').textContent=`${name}へ、秘書を経由せず直接送信します。`;dialog.returnValue='cancel';return new Promise(done=>{resolve=done;dialog.showModal();});};
}
