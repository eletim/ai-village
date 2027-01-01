# 削除済みAgentの残存資源の掃除

登録解除・停止・掃除は別操作です。削除済みAgentへの掃除の明示許可が必要です。通常の停止や登録解除の許可から掃除やforceを推定しません。履歴、成果物、仕事、削除済み登録は保持します。自動巡回はありません。

## 対応版

Villageの `agents cleanup-plan` とPurpleMuxの汎用 `project-workspace cleanup-plan/cleanup/cleanup-receipt` (version 1) が双方必要です。PurpleMuxが未対応ならVillageは読取観測だけを返し、`canExecute:false` で拒否します。stopや直接シグナルへの代替はありません。Villageだけ更新しても掃除を実行可能にはしません。

## 正式操作

1. `village agents cleanup-plan AGENT_ID` を読み、対象、所有根拠、拒否理由、影響を照合します。
2. 明示許可の対象だけの計画なら `village agents cleanup AGENT_ID '{"operationId":"一意のID","planVersion":1,"planHash":"得たハッシュ"}'`。
3. `village agents cleanup-receipt AGENT_ID` で各結果を読みます。成功、残存、未実施、結果不明を分けて報告します。

forceは別の明示許可が必要です。`village agents cleanup-plan AGENT_ID --force` の計画に対し、同じJSON形式で `village agents cleanup AGENT_ID JSON --force`。通常計画にforceを後付けすることはできません。

通常はpidfdによるSIGTERMだけです。Tは再開しません。forceは所有確認済み対象へのpidfd SIGKILLです。Zは終了済み未回収として報告しシグナルを送りません。boot情報のない古い記録は現在のboot情報で補完しません。PID開始時刻が一致してもそれだけでは許可しません。専用シェルは記録された対象だけ、共有親・子がいる対象は除外します。

表示だけの削除は、実セッション不在と一致するタブ情報をロック下で確認します。Workspace全体は閉じません。計画後に所有・タブが変われば停止します。自身の表示整理で次の対象の計画が変わる場合も、安全側に残して新たな計画を要求します。

## 応答不明と部分失敗

操作IDを使い回して別の計画を送れません。意図を保存してからOS操作を実行します。OSと保存は不可分ではありません。応答不明はまずreceiptを読み、盲目的に送信しません。Villageで同操作を照合する場合も、意図/不明からはPurpleMux receiptを読むだけでcleanupは再送しません。PurpleMuxで同操作の不明項目を照合する場合も観測だけで再シグナルしません。

receiptのunknownは停止成功ではありません。保存済みreceiptと新しい読取planを照合して報告します。残った対象への追加操作には新しい計画・明示判断が必要です。履歴に成功した項目は同操作で繰り返しません。

## 既存セッション

help、agents instructions、停止/登録解除失敗の案内と次の正式入力の操作案内から発見できます。実行中ターンへの注入や人間本文の変更は行いません。未対応PurpleMuxの反映・再起動は別途許可が必要です。

新規の所有捕捉は実行先ホストのbootを保存します。取得失敗は推測で補わずエラーにします。対応PurpleMuxは新規起動receipt・専用シェルにもbootを保存します。旧runtimeは、保存済み起動receiptのbootとoperation/slot/workspace/tab、記録されたroot PID/開始世代が実測で一致する場合に限り裏付けとして利用します。`bootEvidence`に出所を示し、rawの`recordedBootPresent:false`は保持します。矛盾するboot、rootの消失・再利用、証拠欠落は拒否します。専用シェルへruntimeの裏付けを流用しません。
