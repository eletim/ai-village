import {verifyVillageStartup} from './startup-format.mjs';
import {createHash} from 'node:crypto';
// The registration owns identity; connection configuration owns transport only.
// Historical aliases can be read as history, but cannot generate a new contract.
export function contractIdentity(a){
 const c=a.villageConnection,explicit=c&&Object.hasOwn(c,'rulesAgentId');
 return {agentId:a.id,rulesAgentId:explicit?c.rulesAgentId:a.id,matches:!explicit||c.rulesAgentId===a.id};
}
export function assertContractIdentity(a){
 if(!a.id||!contractIdentity(a).matches)throw Error('Runtime contract identity does not match registered Agent');
}
export function assertSlotContract(a,s,hash){
 assertContractIdentity(a);
 if(s?.agentId!==a.id||s?.id!==a.managedSlot.id||s?.generation!==a.managedSlot.generation||s?.contractHash!==hash||typeof s.contract!=='string'||createHash('sha256').update(s.contract).digest('hex')!==hash)throw Error('Managed contract receipt does not match Agent/generation/hash');
 verifyVillageStartup(s.contract,hash);
}
