import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {execFileSync} from 'node:child_process';
import {writeApprovedManifest} from '../scripts/distribution-manifest.mjs';
test('manifest writer binds explicit approval to clean checkout; rejected generation preserves existing manifest',async t=>{
 const root=await mkdtemp(join(tmpdir(),'approved-build-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();git('init','-q');
 for(const d of ['server','scripts','dist','.runtime'])await mkdir(join(root,d));
 await writeFile(join(root,'.gitignore'),'dist/\n.runtime/\n');await writeFile(join(root,'server/a.mjs'),'// approved');await writeFile(join(root,'scripts/a.mjs'),'// approved');
 for(const f of ['index.html','agents.html'])await writeFile(join(root,'dist',f),'approved');
 git('add','.');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','approved');
 const revision=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}'),output=join(root,'.runtime/manifest.json'),options={revision,tree,output};
 await writeApprovedManifest(root,options);const prior=await readFile(output,'utf8');
 await assert.rejects(writeApprovedManifest(root,{...options,revision:'a'.repeat(40)}),/differs/);
 await assert.rejects(writeApprovedManifest(root,{...options,tree:'b'.repeat(40)}),/differs/);
 await writeFile(join(root,'server/a.mjs'),'// dirty');await assert.rejects(writeApprovedManifest(root,options),/clean/);
 git('checkout','--','server/a.mjs');await writeFile(join(root,'server/untracked.mjs'),'// surprise');await assert.rejects(writeApprovedManifest(root,options),/clean/);
 assert.equal(await readFile(output,'utf8'),prior);
});
