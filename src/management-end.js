// A management retirement never calls runtime stop or cleanup.
export function managementEndInput(plan,operationId){
 if(!plan?.canRetire||!plan.retirePlanHash)throw Error('この対象は管理終了できません。計画の拒否理由を確認してください。');
 return {operationId,revision:plan.revision,retirePlanHash:plan.retirePlanHash};
}
export function managementEndText(plan){
 return `${plan.name} (${plan.agentId})\nProject: ${plan.projectId||'なし'}\n${plan.warning}\n${plan.retirement}\n影響（他Agentの配下仕事を含む）:\n${JSON.stringify(plan.impact,null,2)}\n${plan.canRetire?'停止証明は不要です。表示範囲を承認した場合のみ実行できます。':plan.blockers.join('\n')}`;
}
export async function managementEndExecute(call,id,input,{attempted=false,recordAttempt}){
 if(attempted)throw Error('受付不明の操作は再送しません。保存結果を照会してください。');
 // Save intent before HTTP, including the identifier needed to correlate the receipt.
 recordAttempt(input);
 return call(['agents','unregister',id,JSON.stringify(input)]);
}
export async function managementEndReceipt(call,id,input){
 const receipt=await call(['agents','deletion',id]);
 if(!receipt||receipt.operationId!==input?.operationId)return {matched:false,receipt};
 return {matched:true,receipt};
}
