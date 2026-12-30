# 未確認仕事の結果照合・回収

これは再実行や状態修復ではなく、保存された旧runへの証拠候補・判断の追記です。担当の登録解除や秘書交代後も使えます。旧仕事の完了、打切り、担当、権限、結果配送、実プロセス停止は変更しません。自動巡回・再送はありません。

## 操作

1. `village requests recovery-list '{"projectId":"PROJECT_ID","offset":0,"limit":50}'`。削除済み担当を含む旧runを列挙します。humanRequestIdで限定することもできます。totalを確認し必要なら次ページを読みます。
2. `village requests recovery-read '{"humanRequestId":"REQUEST_ID","workId":"WORK_ID","targetRunId":"OLD_RUN_ID"}'`。revision、boundary、identityHash、元の実行状態/native facts/報告、追記履歴、operation receiptを読みます。
3. 現行秘書が証拠を追記します。基礎JSONは下記です。revision等は毎回直近readの値を使用します。

```json
{
  "humanRequestId":"REQUEST_ID",
  "workId":"WORK_ID",
  "targetRunId":"OLD_RUN_ID",
  "actorRunId":"CURRENT_SECRETARY_RUN_ID",
  "operationId":"UNIQUE_OPERATION_ID",
  "revision":0,
  "boundary":"READ_BOUNDARY_HASH",
  "identityHash":"READ_IDENTITY_HASH",
  "source":"artifact",
  "attachmentId":"SAVED_ATTACHMENT_ID",
  "note":"成果の出所と対象との対応、実際に確認したこと"
}
```

上記を `village requests recovery-append JSON` に渡します。既存の村添付を利用し、ファイル内容と保存hashをサーバーで照合します。任意パス/URLを実行・取得する機能はありません。報告だけはsource=report、attachmentIdを省略しreportedByRunIdを付記可能です。source=native-recordは既に保存された公開native factsを複写します。旧担当は権限を取り戻しません。遅延報告は現行秘書が候補として取り込みます。

4. readを取り直し `village requests recovery-decide JSON`。上の共通8項目に、candidateIds（appendのeventId一覧）、assessment、reason、verified（確認済み範囲の文字列配列）、missing（未確認/不足の文字列配列）を指定します。source/attachmentId/noteは指定しません。

assessmentはconfirmed / not-performed / partial / unknown。partialには確認範囲と不足の両方が必要です。confirmedは不足があればunknownになります。証拠が自己申告/native終了だけ、添付欠落、実行世代不一致ならconfirmedやnot-performedにはせずunknownと理由を残します。native正常終了は目的達成ではありません。

## 判断の意味と限界

添付のhash確認は保存内容の同一性の確認です。添付の主張が真実か、依頼の全目的を満たすかは自動判定しません。自己申告をファイル化しただけのものを独立証拠と扱わず、現行秘書が出所・成果・要求を照合しreason/verified/missingに残してください。not-performedも報告不在や通信失敗から推定しません。

全ての判断はappliesToCurrent=falseの履歴上の評価です。confirmedでも現行workを完了させず、受領/成果採用/配送を自動発生させません。打切り・移管後に旧結果が来ても現判断を上書きしません。旧実行の停止確認は別途必要です。現在の人間向け報告はこの証拠照会を参照して通常の会話で行います。

## 権限・競合・不明

追記は同Projectの、native受付確認済みの実行中現役秘書だけです。別Project、削除済み担当、失効した会話、旧秘書、診断専用入力は拒否します。対象の依頼/work/run/担当対応とsession/turn/input等の保存世代を照合します。世代不足を推測で埋めません。

request revisionとboundaryによる競合照合、operationId receipt、意味が同じ候補/判断の重複排除を行います。古い版は再読取が必要です。同operationIdに別内容は使えません。応答不明はrecovery-readのreceiptsを先に読み、別IDで盲目的に再送しません。既存receiptを再照会するときにも現在の権限が必要です。保存失敗は既存transactionで巻き戻し、再起動後も保存済み履歴を照会できます。添付は独立した既存ストアで保持されます。

この操作は既存のreconcileObservationとは異なり、旧runを現役へ戻しません。Projectとの対応がない古い依頼、壊れた依頼グラフ、native世代を保存していないrunは照合能力に制約があります。

mainでは `agents instructions AGENT_ID` の `recoveryGuidance` と正式helpから操作を参照できます。登録解除・cleanupの導入はこの機能の前提ではありません。
