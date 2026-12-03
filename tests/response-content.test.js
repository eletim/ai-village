import {test} from 'node:test';
import assert from 'node:assert/strict';
import {responseHTML} from '../src/response-content.js';
test('final metadata splits only the final suffix; legacy and failure keep their output',()=>{
 const html=responseHTML({output:'途中\n\n完了',finalOutput:'完了'});
 assert.match(html,/<details class="response-progress"/);assert.match(html,/途中経過/);assert.match(html,/回答/);assert.equal(html.match(/<p>完了<\/p>/g).length,1);
 assert(!responseHTML({output:'これは最終報告という文章',state:'completed'}).includes('response-final'));
 assert.match(responseHTML({output:'中断までの経過',state:'failed'}),/中断までの経過/);
 const folded=responseHTML({id:'"><script>',output:'元回答',collapsedHistory:true});
 assert.match(folded,/<details/);assert(!folded.includes(' open'));assert(!folded.includes('<script>'));
});

test('only explicit human report context uses final-report label and labels escape names',()=>{
 assert.match(responseHTML({finalOutput:'done'},{finalLabel:'最終報告'}),/最終報告/);
 const child=responseHTML({finalOutput:'done'},{finalLabel:'成果提出（<secretary>宛）'});
 assert.match(child,/成果提出（&lt;secretary&gt;宛）/);assert(!child.includes('最終報告'));
});

test('normal conversation reply leads with answer, past commentary cannot label it as progress',()=>{
 const r={id:'reply',state:'completed',conversationAnswer:true,displayMode:'reply',output:'確認中\n\n採用しました',finalOutput:'採用しました'};
 const html=responseHTML(r);assert(html.indexOf('response-final')<html.indexOf('response-progress'));assert.match(html,/回答までの経過/);assert(!html.includes('途中経過'));
 const progress=responseHTML({...r,displayMode:'progress'});assert(progress.indexOf('response-progress')<progress.indexOf('response-final'));assert.match(progress,/途中経過/);
 const failed=responseHTML({...r,conversationAnswer:false,state:'failed'});assert(!failed.includes('回答までの経過'));
});
