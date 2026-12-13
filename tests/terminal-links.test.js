import {test} from 'node:test';import assert from 'node:assert/strict';
import {tailscaleHosts,terminalLink} from '../server/terminal-links.mjs';
import {activeTerminalLink} from '../src/agent-status.js';
const hosts=tailscaleHosts({Self:{DNSName:'local.tail.ts.net.',TailscaleIPs:['100.87.176.23']},Peer:{remote:{DNSName:'remote.tail.ts.net.',TailscaleIPs:['100.95.30.96']}}});
const agent={workspaceId:'current-w',tabId:'current-t',terminalUrl:'http://remote.tail.ts.net:8022/?workspace=old&tab=old'};
test('IP default uses exact Tailscale identity preserving endpoint port and current IDs',()=>{
 const r=terminalLink(agent,undefined,hosts);assert.equal(r.terminalLink,'http://100.95.30.96:8022/?workspace=current-w&tab=current-t');assert.equal(activeTerminalLink({...agent,...r}),r.terminalLink);
 assert.match(terminalLink(agent,'magicdns',hosts).terminalLink,/remote.tail.ts.net:8022/);
});
test('missing IP and missing runtime never fall back to another host or stale link',()=>{
 const r=terminalLink(agent,'ip',{});assert.equal(r.terminalLink,null);assert.match(r.terminalLinkReason,/IP未取得/);assert.equal(activeTerminalLink({...agent,...r}),null);
 assert.equal(terminalLink({...agent,tabId:null},'magicdns',hosts).terminalLink,null);
 assert.equal(terminalLink({...agent,terminalUrl:'http://100.95.30.96:8022'},'ip',{}).terminalLink,'http://100.95.30.96:8022/?workspace=current-w&tab=current-t');
 assert.equal(terminalLink({...agent,terminalUrl:'http://user:password@remote.tail.ts.net'},'ip',hosts).terminalLink,null);
});
import {fixture} from './inbox-fixture.js';
import {readPartitionSnapshot} from '../server/partition-store.mjs';
test('link preference persists in SQLite and presentation uses same host mapping for existing agents',async t=>{
 const f=await fixture(t),d=f.service;d.terminalHosts=hosts;
 const a=d.data.agents[0];Object.assign(a,agent);d.presentationCache=null;
 assert.match(d.presentation().agents.find(x=>x.id===a.id).terminalLink,/100.95.30.96/);
 await d.setTerminalLinks({mode:'magicdns'});
 assert.equal(readPartitionSnapshot(d.dir).terminalLinkSettings.mode,'magicdns');
 assert.match(d.presentation().agents.find(x=>x.id===a.id).terminalLink,/remote.tail.ts.net/);
 await assert.rejects(d.setTerminalLinks({mode:'arbitrary'}));
});
import {workspaceSnapshot} from '../server/conversation-pages.mjs';
import {mapSnapshot} from '../server/map-view.mjs';
test('workspace settings and both UI projections retain the resolved link, including explicit unavailable',()=>{
 const view={version:1,terminalLinkSettings:{mode:'magicdns'},agents:[{id:'a',...agent,...terminalLink(agent,'ip',hosts)}],runs:[],requests:[],projects:[],workshops:[],reviews:{}};
 const workspace=workspaceSnapshot(view,{},null,{lean:true});assert.equal(workspace.terminalLinkSettings.mode,'magicdns');assert.equal(workspace.agents[0].terminalLink,view.agents[0].terminalLink);
 assert.equal(mapSnapshot(view).agents[0].terminalLink,view.agents[0].terminalLink);
});
