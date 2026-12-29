import {recoveryGuidance} from './result-recovery.mjs';
import {cleanupGuidance} from './agent-cleanup.mjs';
// Operational guidance, not authorization or an automatic retirement policy.
export const registrationGuidance='登録解除の案内（追加許可ではありません）: 人間が削除を指示し対象が一意の場合、停止確認は登録削除の前提ではありません。village agents unregister-plan AGENT_ID で名前・Project・revision・impactを照合し、対象単独で影響なし（canUnregister=true）なら village agents unregister AGENT_ID JSON {operationId,revision} を実行します。未完了仕事・配下の仕事・リーダー指定などへの影響がある場合だけ、その全範囲と人間の許可を照合し、許可内なら同操作にretirePlanHashを指定します。範囲が不明・許可外なら確認してください。village agents listで登録解除を確認し、停止未確認・外部プロセス残存の可能性を報告します。単なる停止指示では登録解除は禁止です。応答不明なら village agents deletion AGENT_ID で保存済みreceiptを読取確認し、別operationIdで再送しません。'+cleanupGuidance+'\n'+recoveryGuidance;
export function registrationError(error){if(!error.persistenceFailure&&!error.message.includes(registrationGuidance))error.message+='\n'+registrationGuidance;return error;}
