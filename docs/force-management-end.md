# 強制管理終了（登録解除・仕事追跡終了）

通常停止は所有プロセスの停止を試みる操作です。登録解除や仕事の打ち切りを許可する意味ではありません。
明示的な強制管理終了は、外部停止が確認できなくても村側の管理を終了します。観測不能、遠隔不通、タブ不在はこの操作の拒否理由ではありません。

1. 画面のAgent管理で「強制管理終了の影響を確認」、または `village agents unregister-plan AGENT_ID`。
2. 対象、Project、リーダー指定、対象と配下の仕事/実行、予約・待ちと人間の許可範囲を照合します。他Agentの配下仕事も打ち切る場合があり、その登録自体は解除しません。
3. 表示した全影響を許可された場合だけ画面で承認して実行、または `village agents unregister AGENT_ID '{"operationId":"UNIQUE_ID","revision":REVISION,"retirePlanHash":"PLAN_HASH"}'`。
4. `village agents deletion AGENT_ID` で保存receipt、`agents list`で登録を確認。応答不明はまず同operationIdのreceiptを照合し、新しいIDで再送しません。画面も送信前に操作IDをsessionStorageへ保存し、結果不明時は照会のみ行います。

正式HTTP APIは既存の POST `/api/village`、JSON `{ "argv": ["agents", "unregister-plan", "AGENT_ID"] }` 等でCLIと同じ操作を使います。

計画変更・競合なら再読取して変更後の影響を確認してください。停止証明のための再確認ループは不要です。Projectの削除処理と競合している等、対象・権限・影響が確定しないケースは引き続き拒否します。

外部プロセスへのstop/kill/cleanupは実行しません。stopResult=unconfirmed、residualCandidate=trueを保存し、以前の観測/失敗も保持します。履歴と成果は残り、仕事は成功ではなくwithdrawn（打ち切り）になります。旧runの操作権限と未送信予約/配送は終了し、遅延結果で復活・自動再実行しません。既に外部へ送信済みの操作を取り消すものではありません。

削除済みAgentの残存プロセスを掃除するcleanup（--force含む）は別の許可・所有照合が必要です。証拠回収はrequests recovery-*で別に扱います。
