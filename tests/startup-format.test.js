import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {verifyVillageStartup} from '../server/startup-format.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('village owns supported version, single block and exact installed block validation',()=>{
 for(const version of [1,2,3,4,5]){const body=`<ai-village-instructions version="${version}">ordinary</ai-village-instructions>`;
 assert.equal(verifyVillageStartup('# context\n'+body,hash(body)),'# context\n'+body);
 for(const invalid of [body+body,body.replace('ordinary','different'),body+'<ai-village-instructions version="99">other</ai-village-instructions>'])assert.throws(()=>verifyVillageStartup(invalid,hash(body)));}
 for(const body of ['plain instructions','<ai-village-instructions version="6">future</ai-village-instructions>'])assert.throws(()=>verifyVillageStartup(body,hash(body)));
});
