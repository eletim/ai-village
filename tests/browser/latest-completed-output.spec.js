import {test,expect,notifySnapshot} from './helpers/change-events.js';
import {conversationFixture} from '../helpers/conversation-answer-fixture.mjs';
import {humanProjection} from '../../server/report-view.mjs';
import {workspaceSnapshot} from '../../server/conversation-pages.mjs';
for(const width of [1440,390])test('latest completed disclosure defaults and manual choice '+width,async({page},info)=>{
 await page.setViewportSize({width,height:900});const data=conversationFixture();data.agents[0].agentModel.observation.process='alive';
 for(const r of data.runs)r.conversationDisplay={mode:'progress',version:1};
 let report=false,queued=false;
 const view=()=>{const v=humanProjection(data);if(report){v.runs.at(-1).hiddenCompletion=true;v.runs.at(-1).collapsedHistory=true;}if(queued){v.runs.at(-1).state='queued';v.runs.at(-1).output='';v.runs.at(-1).finalOutput='';}return workspaceSnapshot(v,{});};
 await page.route('**/api/**',r=>new URL(r.request().url()).pathname==='/api/direct'?r.fulfill({json:view()}):r.fulfill({json:{providers:{}}}));
 await page.goto('/agents');const fold=id=>page.locator(`[data-disclosure="chat:${id}:output"]`);
 await expect(fold('r104')).toHaveAttribute('open','');await expect(fold('r103')).not.toHaveAttribute('open','');
 await fold('r104').locator(':scope > summary').click();data.runs.at(-1).output+=' updated';await notifySnapshot(page);await expect(fold('r104')).not.toHaveAttribute('open','');
 await page.reload();await expect(fold('r104')).toHaveAttribute('open','');
 queued=true;await notifySnapshot(page);await expect(fold('r103')).toHaveAttribute('open','');await expect(fold('r102')).not.toHaveAttribute('open','');
 queued=false;await notifySnapshot(page);await expect(fold('r104')).toHaveAttribute('open','');await expect(fold('r103')).not.toHaveAttribute('open','');
 await page.screenshot({path:info.outputPath('latest-open.png')});
 report=true;await notifySnapshot(page);await expect(fold('r104')).not.toHaveAttribute('open','');
});
