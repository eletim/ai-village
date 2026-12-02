import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {buildDistributionManifest,verifyDistribution} from '../server/distribution-manifest.mjs';
test('explicit approved artifacts distinguish static update, drift, mixed release and missing evidence',async t=>{
 const root=await mkdtemp(join(tmpdir(),'manifest-'));t.after(()=>rm(root,{recursive:true,force:true}));for(const d of ['server','scripts','src','dist','.runtime'])await mkdir(join(root,d));for(const f of ['server/app.mjs','dist/index.html','dist/agents.html'])await writeFile(join(root,f),'version1');
 const manifest=await buildDistributionManifest(root,{revision:'a'.repeat(40),tree:'b'.repeat(40)}),path=join(root,'.runtime/distribution-manifest.json'),put=m=>writeFile(path,JSON.stringify(m));const options={startupServer:manifest.server};
 assert.equal(await verifyDistribution(root,options),undefined);await put(manifest);assert.equal((await verifyDistribution(root,options)).present,true);
 await writeFile(join(root,'dist/index.html'),'version2');assert.equal((await verifyDistribution(root,options)).reason,'static-artifacts-mismatch');assert.deepEqual(JSON.parse(await readFile(path)),manifest);
 const next=await buildDistributionManifest(root,{revision:'c'.repeat(40),tree:'d'.repeat(40)});await put(next);assert.equal((await verifyDistribution(root,options)).present,true);
 await writeFile(join(root,'server/app.mjs'),'version2');assert.equal((await verifyDistribution(root,options)).reason,'server-files-drift');const newer=await buildDistributionManifest(root,{revision:'e'.repeat(40),tree:'f'.repeat(40)});await put(newer);assert.equal((await verifyDistribution(root,options)).reason,'running-server-version-mismatch');
 await writeFile(join(root,'server/app.mjs'),'version1');await writeFile(join(root,'dist/index.html'),'version1');await put(manifest);assert.equal((await verifyDistribution(root,options)).present,true);
 await rm(join(root,'dist/agents.html'));assert.equal((await verifyDistribution(root,options)).present,false);await writeFile(path,'broken');assert.equal(await verifyDistribution(root,options),undefined);
});
