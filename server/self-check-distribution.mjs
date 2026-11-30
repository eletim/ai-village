import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
// The running HTTP server serves root HTML/src, not dist. Include server/state
// and every source dependency; the baseline proves drift since startup only.
export async function distributionFingerprint(root=resolve('.')){
 const files=['index.html','agents.html'];
 async function collect(dir){for(const entry of await readdir(join(root,dir),{withFileTypes:true})){const path=dir+'/'+entry.name;if(entry.isDirectory()){if(!['__pycache__','node_modules'].includes(entry.name))await collect(path);}else if(/\.(mjs|js|ts|css|py)$/.test(entry.name))files.push(path);}}
 for(const dir of ['server','scripts','src'])await collect(dir);
 const hash=createHash('sha256');for(const file of files.sort()){hash.update(file);hash.update(await readFile(join(root,file)));}
 return hash.digest('hex');
}
