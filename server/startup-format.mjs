import {createHash} from 'node:crypto';
export function verifyVillageStartup(body,expectedHash){
 const blocks=typeof body==='string'?body.match(/<ai-village-instructions version="[12345]">[\s\S]*?<\/ai-village-instructions>/g)||[]:[];
 if(blocks.length!==1||(body.match(/<ai-village-instructions\b/g)||[]).length!==1||createHash('sha256').update(blocks[0]).digest('hex')!==expectedHash)throw Error('Village startup contract changed');
 return body;
}
