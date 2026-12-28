import test from 'node:test';import assert from 'node:assert/strict';import {fixture} from './inbox-fixture.js';
for(const provider of ['codex','claude'])test(provider+' preassigned session does not hide directory trust gate',async t=>{
 const f=await fixture(t),d=f.service,a=f.agents[0];a.provider=provider;
 d.runtime=async()=>({available:false,unrecorded:true,reason:'session-file-unrecorded',sessionId:'preassigned',turns:[],inputs:[]});
 d.observationPmux=async(_a,...args)=>args[1]==='capture'?{content:'Accessing workspace: Is this a project you created or one you trust? Yes, I trust this folder'}:{alive:true,cliState:'inactive',agentSessionId:'preassigned'};
 await d.observe(a);assert.equal(a.setupRequired,true);assert.equal(a.agentModel.observation.process,'alive');assert.equal(a.agentModel.observation.activity,'input-needed');assert.match(a.error,/信頼確認/);assert.equal(d.snapshot().agents.find(x=>x.id===a.id).canSend,false);assert.equal(f.sent.length,0);
});

test('Codex hook review is visible without inventing native acceptance',async t=>{
 const f=await fixture(t),d=f.service,a=f.agents[0];a.provider='codex';
 d.runtime=async()=>({available:false,unrecorded:true,turns:[],inputs:[]});
 let content='Hooks need review\n6 hooks are new or changed';
 d.observationPmux=async(_a,...args)=>args[1]==='capture'?{content}:{alive:true,cliState:'idle',agentSessionId:null};
 await d.observe(a);assert.equal(a.setupRequired,true);assert.equal(a.startupReview.kind,'hooks');assert.match(a.error,/Hooks need review/);assert.equal(d.snapshot().agents.find(x=>x.id===a.id).canSend,false);assert.equal(f.sent.length,0);
 content='Ask Codex to do anything';await d.observe(a);assert.equal(a.setupRequired,false);assert.equal(a.startupReview,null);
});
