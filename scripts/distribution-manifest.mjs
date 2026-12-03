import {writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {buildDistributionManifest} from '../server/distribution-manifest.mjs';
const execute=promisify(execFile);
export async function writeApprovedManifest(root,{revision,tree,output}){
 const git=async(...args)=>(await execute('git',args,{cwd:root})).stdout.trim();
 const verify=async()=>{
  if(!/^[a-f0-9]{40}$/.test(revision||'')||!/^[a-f0-9]{40}$/.test(tree||''))throw Error('exact approved revision/tree required');
  if(await git('rev-parse','HEAD')!==revision||await git('rev-parse','HEAD^{tree}')!==tree)throw Error('approved revision/tree differs from build checkout');
  if(await git('status','--porcelain','--untracked-files=normal'))throw Error('build checkout must be clean');
 };
 await verify();
 const manifest=await buildDistributionManifest(root,{revision,tree});
 await verify();
 await writeFile(output+'.tmp',JSON.stringify(manifest,null,2)+'\n');await rename(output+'.tmp',output);
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [revision,tree,output]=process.argv.slice(2);
 if(!output)throw Error('Usage: distribution-manifest.mjs APPROVED_COMMIT APPROVED_TREE OUTPUT');
 await writeApprovedManifest(resolve('.'),{revision,tree,output});
}
