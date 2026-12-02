import {readFile,readdir,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {distributionFingerprint} from './self-check-distribution.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
async function staticFiles(root,signal){
 const files={};let bytes=0;
 async function visit(dir){for(const entry of await readdir(join(root,'dist',dir),{withFileTypes:true})){
  signal?.throwIfAborted();const path=dir?dir+'/'+entry.name:entry.name;
  if(entry.isDirectory())await visit(path);else{
   if(!entry.isFile()||Object.keys(files).length>=5000)throw Error('invalid distribution file');
   const file=join(root,'dist',path),info=await lstat(file);bytes+=info.size;
   if(info.size>16*1024*1024||bytes>64*1024*1024)throw Error('distribution size limit');
   files[path]=hash(await readFile(file,{signal}));
  }
 }}await visit('');return Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)));
}
// Explicit deployment tool only: observation never writes or adopts this manifest.
export async function buildDistributionManifest(root=resolve('.'),{revision,tree,signal}={}){
 if(!/^[a-f0-9]{40}$/.test(revision||'')||!/^[a-f0-9]{40}$/.test(tree||''))throw Error('exact approved revision/tree required');
 return {version:1,revision,tree,server:await distributionFingerprint(root,{serverOnly:true,signal}),static:await staticFiles(root,signal)};
}
export async function verifyDistribution(root=resolve('.'),{startupServer,signal}={}){
 let m;try{m=JSON.parse(await readFile(join(root,'.runtime/distribution-manifest.json'),{signal}));}catch{return undefined;}
 if(m?.version!==1||!/^[a-f0-9]{40}$/.test(m.revision||'')||!/^[a-f0-9]{40}$/.test(m.tree||'')||!/^[a-f0-9]{64}$/.test(m.server||'')||!m.static||typeof m.static!=='object'||!m.static['index.html']||!m.static['agents.html'])return undefined;
 if(!startupServer)return undefined;
 try{
  const server=await distributionFingerprint(root,{serverOnly:true,signal});
  if(startupServer!==m.server)return {present:false,reason:'running-server-version-mismatch'};
  if(server!==m.server)return {present:false,reason:'server-files-drift'};
  const files=await staticFiles(root,signal);
  return JSON.stringify(files)===JSON.stringify(m.static)?{present:true,reason:'approved-artifacts-match'}:{present:false,reason:'static-artifacts-mismatch'};
 }catch{return undefined;}
}
