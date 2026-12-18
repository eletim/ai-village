# 公開操作の返答と保証

操作の責務は既存の状態機械・保存処理・外部照合に置く。`operation-outcome.mjs` は保存状態から返答を作るだけで、保存状態や再試行権限を増やさない。`outcome.phase` は操作結果の説明であり、run/仕事/Agentの新しい状態ではない。

`ok:true` は下表の操作固有の保証を示す。`outcome.completed` はその外部操作まで完了したかを示し、仕事の目的達成ではない。非同期依頼は保存受付を保証し、実行完了を保証しない。CLIは失敗を終了コード1、APIは理由付き4xx/5xxとして返す。結果不明でも保存済みの対象ID・candidate・partial結果を返す。HTTPのエラーだけを見て別IDで作り直さない。

| 操作 | 正常応答が保証する事後条件 | 拒否・未完了と次の確認 |
| --- | --- | --- |
| order / followup / delegate / amend | 正式な仕事・入力・継続予約を保存。同一操作の再読取は同じreceipt | 許可元・担当・対象・版が不正なら理由付き拒否。statusで同じrunの送信・受付・結果を確認 |
| Agent作成 | 登録、実行先、起動契約の準備完了。初回native入力は別 | 登録後の外部失敗はok:false、登録IDと具体的理由を保持。別requestIdで再作成しない |
| Project作成 | 登録と要求された管理Workspaceの作成確認 | 登録だけ成立してWorkspace未確認ならok:false。Project IDとworkspaceErrorを返す |
| prepare-runtime | 配送保留等の準備を保存 | セッション交換・修復完了ではない。instructionsで阻害理由を確認して正式stop/adopt |
| Project prepare-migration | 接続先ごとのWorkspace準備を保存 | 既存Agentの移行ではない。途中失敗はunknownと保存済み移行操作を返す |
| stop | 管理対象tabの不在と記録した所有プロセスのremainingOwned=0を確認 | tab不在だけで所有不明なら成功にしない。成果プロセスは停止範囲に含めない |
| adopt-runtime | 同じ登録Agentに対応する新契約・実行先を検証して採用 | 古いrevision、異なる登録ID、未停止、未確認履歴、作成中の競合を拒否。外部作成後不明はcandidateを保存し新規作成を拒否 |
| Project/Agent削除 | 要求範囲の削除確認と削除記録保存 | 一部停止・Workspace削除失敗はpartial/ok:false。残存と理由を返し、同じ操作の再照合経路を使用 |
| 管理対象の名前変更 | 登録名と対象名の同期完了 | 登録名だけ保存済みならpartial/ok:false。新revisionと同期失敗理由を返す |
| finish | 提出申告を保存 | native終端・結果配送・成果採用は別。子・予約待ち等を既存契約通り拒否 |
| 結果配送 | 元の入力・仕事・依頼元に結び付いた正式結果を保存し配送 | 失敗・中断も正式結果で見える。正常終端を目的達成にしない。報告工程の再試行は保存済み成果の報告のみ |

`statusのexecutionReceipt` は既存run factsから `saved`, `sendAttempted`, `transportAcknowledged`, `nativeInputObserved`, `sent`, `accepted`, 理由、次の確認を返す。`sent/accepted:null` は試行後未確認で、未送信とは違う。dispatchだけで送信成功・native受付成功としない。受付不明の再送は許可しない。

CLI/APIの監査ログ保存失敗時も、既に実施した操作のresultを失わない。`auditSaved:false/ok:false` として返し、正式状態確認を求める。監査の失敗を理由に外部操作を再実行しない。

## 境界と不変条件

* 登録AgentのID・Project・接続先・cwd・provider・profile・配置は起動契約の所有単位。同Agent交換中の登録変更を外部準備後と保存直前に再照合する。氏名等の表示変更とは分ける。
* 旧管理対象の停止証拠、採用candidate、保全対象履歴を採用保存直前にも再照合する。不明なcandidateを成功化しない。
* followupが既にqueuedを作っている場合、仕事のcurrentRunIdは新runになる。既存採用receiptのclosedExecutionsには、current/report runと、現在queuedがretryOfで参照する直前runのnative終端証拠を含める。これがないと、採用に成功しても正式に保存したqueuedが境界不明として拒否される。証拠digest・所有Agent・採用Workspace/slotを配送時にも照合する。旧失敗runを修復したことにはしない。
* 事前割当session IDはnative受付や起動完了の証拠ではない。native記録が未作成なら画面の信頼確認も観測し、操作可能・終了と誤表示しない。信頼確認は自動操作しない。
* 参照破損で隔離した仕事を通常スケジューラや引継ぎ診断が再走査して例外終了しない。隔離理由・未確認履歴は残し、正常な仕事の結果配送を妨げない。
* 通知の既読キーは正式保存フィールドmessageIdを使用する。旧idは読取互換に限る。古いrevisionで新しい通知を既読にできない。

## 再現と検証

```
node --test --test-concurrency=4 tests/*.test.js
npm run check
npm run typecheck
npm run build
npx playwright test tests/browser/runtime-migration.spec.js tests/browser/secretary-completion-http.spec.js tests/browser/project-deletion.spec.js tests/browser/request-integrity.spec.js tests/browser/icon-activity.spec.js --workers=2
```

主要回帰: operation-results / operation-cli-errors（失敗receipt・理由・非2xx・一回性）、runtime-connection-identity / adopted-fresh-dispatch / stopped-runtime-adoption（登録競合・保存失敗・既存queued・履歴）、setup-contract-observation（信頼確認）、requests-http（native JSONL→子結果→報告→再起動→失敗・正式retry）、request-composition（報告だけの再試行）、request-integrity、notification-highlight。

HTTP/browserのfixtureは現行操作に到達するよう旧後継作成を同仕事followupへ置換し、同一仕事・一回性・保存失敗・遅延入力による拒否を検証する。管理Projectへの実Agent移行を省略して通すための保護緩和は行わない。旧方式の注入fixtureは明示legacy Projectに隔離し、管理Projectの採用は別の専用試験で検証する。

実Agent試験の状態・操作前記録・応答・確認時刻・初回失敗は `/tmp/village-operation-contracts-20261216/` に保存。再現用スクリプトは再実行防止のwx記録を持つ。再検証では新しい専用ディレクトリ・ポート・requestId/operationIdを使う。既存記録を消して同じ操作を再送しない。通知OFF、専用Project、簡単な計算のみ。本村の業務入力を試験に使わない。
