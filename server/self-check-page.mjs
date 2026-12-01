// Page the saved observation only. Reading never schedules a refresh/probe.
const invalid=()=>{throw Object.assign(Error('keys（最大256件）/offset/limit（1〜256）/atを確認してください'),{status:400});};
export function checkPage(checks,at,options={}){
 if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!['keys','offset','limit','at'].includes(k)))invalid();
 const {keys,offset=0,limit=256}=options;
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>256||keys!==undefined&&(!Array.isArray(keys)||keys.length>256||keys.some(k=>typeof k!=='string'||!k||k.length>300)))invalid();
 if(options.at!==undefined&&options.at!==at)throw Object.assign(Error('検査snapshotが更新されました。先頭または対象keyから読み直してください'),{status:409});
 const wanted=keys&&new Set(keys),key=c=>c.id+':'+(c.subject||c.root),selected=wanted?checks.filter(c=>wanted.has(key(c))):checks;
 const ordered=selected.filter(c=>['abnormal','unconfirmed'].includes(c.state)).concat(selected.filter(c=>!['abnormal','unconfirmed'].includes(c.state)));
 const end=Math.min(offset+limit,ordered.length),page=ordered.slice(offset,end),found=new Set(selected.map(key));
 return {checks:structuredClone(page),snapshotAt:at,totalChecks:checks.length,matchedChecks:selected.length,offset,nextOffset:end<ordered.length?end:null,
  omittedChecks:selected.length-page.length,issueCount:checks.filter(c=>['abnormal','unconfirmed'].includes(c.state)).length,
  ...(wanted?{missingKeys:[...wanted].filter(k=>!found.has(k))}:{})};
}
export function checkPageQuery(params){
 if([...params.keys()].some(k=>!['keys','offset','limit','at'].includes(k))||[...new Set(params.keys())].some(k=>params.getAll(k).length!==1))invalid();
 const options={};
 for(const k of ['keys','offset','limit','at'])if(params.has(k)){try{options[k]=JSON.parse(params.get(k));}catch{invalid();}}
 return options;
}
