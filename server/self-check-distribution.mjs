import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
// Startup drift evidence only. Bounded regular-file reads, cancellable between
// directory entries and during reads. Special files/oversized trees are unknown.
export async function distributionFingerprint(root=resolve('.'),{signal,maxBytes=64*1024*1024,maxFileBytes=16*1024*1024,maxFiles=5000,serverOnly=false}={}){
 const files=serverOnly?[]:['index.html','agents.html'];let bytes=0;
 async function collect(dir){signal?.throwIfAborted();for(const entry of await readdir(join(root,dir),{withFileTypes:true})){
  signal?.throwIfAborted();const path=dir+'/'+entry.name;
  if(entry.isDirectory()){if(!['__pycache__','node_modules'].includes(entry.name))await collect(path);}
  else if(/\.(mjs|js|ts|css|py)$/.test(entry.name)){if(!entry.isFile())throw Error('配布物に通常file以外があります');files.push(path);if(files.length>maxFiles)throw Error('配布物の検査file上限を超えました');}
 }}
 for(const dir of serverOnly?['server','scripts']:['server','scripts','src'])await collect(dir);
 const hash=createHash('sha256');for(const file of files.sort()){
  signal?.throwIfAborted();const path=join(root,file),info=await stat(path);bytes+=info.size;
  if(!info.isFile()||info.size>maxFileBytes||bytes>maxBytes)throw Error('配布物の検査容量上限を超えました');
  const content=await readFile(path,{signal});if(content.length>maxFileBytes)throw Error('配布物が検査中に拡大しました');hash.update(file);hash.update(content);
 }
 return hash.digest('hex');
}
