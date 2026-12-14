import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isIP} from 'node:net';
const run=promisify(execFile);
export function tailscaleHosts(status){
 const hosts={};
 for(const peer of [status.Self,...Object.values(status.Peer||{})].filter(Boolean)){
  const name=peer.DNSName?.replace(/\.$/,'').toLowerCase();
  const ip=peer.TailscaleIPs?.find(ip=>isIP(ip)===4)||peer.TailscaleIPs?.find(ip=>isIP(ip));
  if(name&&ip)hosts[name]=ip;
 }
 return hosts;
}
export async function discoverTerminalHosts(){
 try{return tailscaleHosts(JSON.parse((await run('tailscale',['status','--json'],{timeout:5000,maxBuffer:2e6})).stdout));}catch{return {};}
}
export function terminalLink(a,mode='ip',hosts={}){
 if(a.deletedAt||a.terminatedAt&&a.agentModel?.intent==='stop')return {terminalLink:null,terminalLinkReason:'停止済み：現役タブはありません。'};
 if(!a.workspaceId||!a.tabId)return {terminalLink:null,terminalLinkReason:'接続先不明：現役Workspace・タブがありません。'};
 try{
  const url=new URL(a.terminalUrl||a.connection?.baseUrl);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();
  if(mode==='ip'&&!isIP(url.hostname.replace(/^\[|\]$/g,''))){
   const ip=hosts[url.hostname.toLowerCase().replace(/\.$/,'')];
   if(!ip)return {terminalLink:null,terminalLinkReason:'IP未取得：設定のPurpleMuxリンクから接続先を再確認してください。'};
   url.hostname=isIP(ip)===6?'['+ip+']':ip;
  }
  url.searchParams.set('workspace',a.workspaceId);url.searchParams.set('tab',a.tabId);
  return {terminalLink:url.href,terminalLinkReason:null};
 }catch{return {terminalLink:null,terminalLinkReason:'接続先URLが不正です。'};}
}
