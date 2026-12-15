# 複数の未送信followupと継続予約

完了済み仕事へのfollowup Aをprepare中に保存すると、同じ仕事にqueued継続runと、その時点の依頼revisionを保存する。続く正規followup Bは同じ仕事のinboxに追記するが、依頼revisionだけが進み、Aの予約が古いままだった。そのため正式交換に成功しても、配送時の`continuationScopeIntact`が送信前に拒否していた。単独followupの採用証拠修正（PR228）とは別の、追加入力と予約の保存責務の不整合である。

修正は`Conversations`のamend処理内に限定する。同じactorが作ったqueued継続で、未送信かつ追加前の`continuationScopeIntact`を満たす場合に限り、追加入力と同じ保存トランザクションで予約revisionを一つ進める。配送時のrevision、権限、native終端、契約ID、slot等の検証は変更しない。既に古い予約・異なる後着権限・送信開始済みの予約を修復しない。保存失敗では入力と予約の両方が戻る。

AとBは別の正式入力である。Aの既存queued runは一度だけ配送し、Bは後続inbox runへ順次配送する。recordsを読んでBを知っただけでは正式受付にならず、Bの配送前のfinishは拒否する。今回の実試験では担当が引継ぎ資料からBも先に検算し、finish拒否を受けて訂正した。Bの正式配送後に提出申告と依頼元の検算を確認した。これを「最初のrunだけですべて完了」と数えない。

## 検証

変更前: `/tmp/village-contract-matrix-20261216/multiple-before.log`は新しい正常ケース1件が失敗。実環境を模した専用村16273でも同じ送信前拒否を確認し、依頼元実Codexが失敗理由・未送信を読んで応答した。旧失敗は再送せず保全。

変更後: `tests/conversation-followup.test.js`で、正規複数補足、既存stale拒否、送信一回性、保存失敗rollback、後着人間権限による旧予約復活禁止を検証。全体1173件（1172成功、0失敗、外部通知依存の既存1skip）、関連browser37件成功。syntax/typecheck/build成功。

専用村16773（通知OFF）で新しい仕事を使い、遠隔Codex正常往復→prepare→A/B保存→所有確認→stop→adopt→同queued受付→B順次配送→依頼元検算を確認した。A/Bのdispatch/native input/native terminalはそれぞれ1回。登録Agent IDと契約ID一致、契約5、新sessionを照合。

ブラウザ追加試験の初回5失敗は、確認ダイアログ未操作、アイコンボタンに文字を期待、読取専用旧仕事のretry成功を期待していた試験の不整合。保護を変えず、確認前送信0件・旧retry409と状態不変を検証し、現行仕事で正常retryとqueued取消のHTTP/browser試験を追加した。実HTTP試験はsnapshot用SSEモックを外して実イベントを使う。

26種類の入力/保証/副作用/実結果/証拠/限界は[検証表](operation-contract-matrix-20261216.md)参照。計画原本・ログ・操作前後の実snapshotは`/tmp/village-contract-matrix-20261216/`、修正版実試験は`/tmp/village-contract-matrix-fixed-20261216/`。

## 独立再検証と反映

```
node scripts/vendor.mjs
node --test tests/conversation-followup.test.js tests/conversation-steering.test.js tests/adopted-fresh-dispatch.test.js tests/stopped-runtime-adoption.test.js
node --test --test-concurrency=2 --test-timeout=60000 tests/*.test.js
VILLAGE_TEST_PORT=16673 npx playwright test tests/browser/runtime-migration.spec.js tests/browser/secretary-completion-http.spec.js tests/browser/project-deletion.spec.js tests/browser/request-integrity.spec.js tests/browser/icon-activity.spec.js tests/browser/notification-highlight.spec.js tests/browser/steering.spec.js tests/browser/access-boundaries.spec.js tests/browser/queued-cancel.spec.js tests/browser/direct-send-confirm.spec.js --workers=2
npm run check
npm run typecheck
npm run build
```

実Agent再検証は新しい専用state/Project/operationで行い、保存済みcall.mjs/onceファイルを再実行しない。上記ディレクトリのlive-create/callは操作前にwx記録する。fixtureでの障害注入を実機保証に読み替えない。

本村はまだbed9097。秘書レビュー後、最新稼働SQLiteのオンラインbackupとコード/dist/commitを保全し、開発統合へPRを取り込みbuildして本村serviceへ反映する。mainは変更しない。health/画面/既存Agentと未確認履歴の保全を確認し、新専用Codex試験で操作受付・複数補足・失敗理由を再確認する。問題時は再送せず、新たなstate backup後、保存形式を変えない本差分のコードを前稼働版へ戻す。古いSQLiteの一括上書きはしない。

旧15873の不明2入力とProject/2WSは停止済み保全。Claude16173の正常往復・交換後受付は認証対応待ち。本修正/Codex成功で解消認定しない。今回の16273/16773は正式削除し4WS不在、全runModel不変を確認した。
