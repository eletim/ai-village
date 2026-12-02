import {writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildDistributionManifest} from '../server/distribution-manifest.mjs';
const [revision,tree,output]=process.argv.slice(2);
if(!output)throw Error('Usage: distribution-manifest.mjs APPROVED_COMMIT APPROVED_TREE OUTPUT');
const manifest=await buildDistributionManifest(resolve('.'),{revision,tree});
await writeFile(output+'.tmp',JSON.stringify(manifest,null,2)+'\n');await rename(output+'.tmp',output);
