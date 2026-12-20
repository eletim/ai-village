// Run on the selected execution host before any Agent/workspace is saved or started.
export const workplaceScript=`import os,sys,json,stat
p=sys.argv[1]
try:
 s=os.stat(p)
 if not stat.S_ISDIR(s.st_mode): result={"ok":False,"reason":"not-directory"}
 elif not os.access(p,os.R_OK|os.X_OK|os.W_OK): result={"ok":False,"reason":"permission"}
 else: result={"ok":True}
except FileNotFoundError: result={"ok":False,"reason":"missing"}
except PermissionError: result={"ok":False,"reason":"permission"}
except OSError: result={"ok":False,"reason":"unavailable"}
print(json.dumps(result))`;
export async function requireWorkplace(d,a){
 let result;try{result=JSON.parse(await d.execute(a,['python3','-c',workplaceScript,a.cwd]));}catch{throw Object.assign(Error('工房へ接続して作業場所を確認できません。接続先・実行環境を確認してください。Agentは保存・起動していません。'),{status:503});}
 if(result?.ok===true)return;
 const reason={missing:'作業場所が存在しません',permission:'作業場所の読取・移動・書込権限が不足しています','not-directory':'作業場所がディレクトリではありません',unavailable:'作業場所を利用できません'}[result?.reason]||'作業場所の確認結果を照合できません';
 throw Object.assign(Error(reason+'。工房設定を確認してください。Agentは保存・起動していません。'),{status:400});
}
