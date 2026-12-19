# 作業場所と試験工房：人間の訂正方針への対応（反映前）

基準2fa7352、保存入力全文 `/tmp/village-workplace-revision-20261219/human-input.txt`。同仕事0096d15b。前回#7/#8のUI追加を撤回する。

## 責務と変更

- 確認ボタン・GET workplace確認API・接続先名の追加ラベル・非表示UI/設定を撤去。以前のbrowser非表示キーは起動時削除。既存の工房登録とcwd選択のみを使う。
- Agent作成は登録済パスに限定し、選択工房の実行hostでPython stat/accessを読取実行。既存の起動ボタンを押したとき、保存/Workspace割当/起動の前に不在・非directory・権限不足を理由付き拒否。接続/確認実行不能は503、パス問題は400。フォルダは作らない。キャッシュされた確認結果や新状態は持たない。
- UIが見ていたworkshop.updatedAtを送る。設定変更中の古い選択を拒否し、read-only probe後と保存直前にも登録全体を照合。probe後のfilesystem変更は原理的に防げないため、後続失敗は既存の部分成功/不明記録を維持する。正常確認を起動完了とはしない。
- 既存requestIdの保存済み作成はprobe/起動前に同一性照合して返す。重複作成、部分成功の再起動をしない。
- 工房登録のみの正式CLI `workshops delete ID {updatedAt}` とPOST `/api/direct/workshops/ID/delete` を追加。現役Agent、正式停止/不在証拠がない削除済Agent、未終了run、Project binding/旧移行参照があれば409。登録以外のAgent履歴・外部資源には書かない。古いupdatedAtを拒否。履歴は自己完結するconnection snapshotを残す。

## 試験資源の発生源

HTTP fixtureは `tests/browser/workshop-pattern.spec.js` のHTTP模様保存試験の名前・URL・cwd・模様と一致。旧playwright設定（e297f24以前）はport5173既存サーバ再利用が既定で、そこから残存した可能性が高い。ただし実行記録と登録IDの直接対応は未確定。現在port9999はlistenなし、Agent/Project参照0。用途・影響を秘書から人間へ説明後、人間が登録のみの削除を明示許可した。最新参照もAgent/Projectとも0（http-permission-refs.json）。由来の直接対応は引き続き未確定で、外部Workspace・ファイルは削除しない。

現在のbrowser起動は専用/tmp state・専用port・通知OFFで既存サーバ再利用なし。さらに負例検証で/tmp内のcheckout自身をstateにできる抜けを発見し、checkout本体/親をstateとする指定を拒否。production port/persistent state/通知ONを拒否する回帰を追加。HTTP模様試験も作成したIDだけをfinallyで正式登録削除し、不在確認する。保護による削除拒否を無視しない。本番に試験工房を登録する手順は再利用しない。

## 削除計画（実削除未実施）

棚卸し全18件。HTTP fixtureを含む15件は登録限定削除候補、1件は停止証拠不足で保全、E-frontier/E-ryzen2件は必ず保全。`/tmp/village-workplace-revision-20261219/deletion-plan.json` に当初のID/updatedAt/全履歴参照/阻害Agent IDを保存。追加許可は同ディレクトリdeletion-plan-http-authorized.jsonに別記録し、当初計画は保持。レビュー後でも操作直前に再照合する。

停止証拠不足: 2f8f998f-07b3-49ba-8be3-3a4430c635cb。削除済Agent 3件にterminatedAt/不在observationがなく、保護を弱めて消さない。他14件は現役/Project参照なし、削除済み・停止確認済みAgentのconnection履歴を保持する。全試験専用を削除できたとは報告しない。登録削除をAgent/Project/Workspace停止削除へ拡張しない。

## 検証と証拠

証拠root `/tmp/village-workplace-revision-20261219/`。
- `before-tests.log`:変更前の起動前拒否不足・登録削除経路不足を再現。
- `node-review.log`:旧Project移行参照保護を含め1183件、1182成功/失敗0/既存skip1。
- `browser-verified.log`:32成功。登録cwdのみ、設定更新、旧非表示無効、従来のProject/削除/受付・権限回帰、HTTP fixture登録後片付け。
- check/typecheck/build成功。以前のテストmockは新しいread-only probeに明示応答を追加し、既存の不明/重複/部分成功の検証を維持。
- 実ブラウザ17673（通知OFF/専用state/API mockなし）：不在/権限不足で400・登録0、正常パスで201・登録1。`ui-continuation-calls.json`、`absent.png`、`permission.png`、`valid-created.png`。旧確認ボタン/非表示UIなし。新業務入力なし。
- E-frontierへ同じprobeを読取実行し、既存パス成功・不在400を確認（remote-probe.json）。接続不能はfixtureで別検証。
- 試験資源保全: Project ec658f9e-612a-424e-b3b3-43c8d638a5fc、Agent4da1b3b9-ee51-449a-b21c-2d328771c580、ws-k4mQyn。専用17673だけに登録、本番一覧にはない。Agent停止/削除なし。
- 初回UIスクリプトのselector誤りで起動ボタン前にtimeout。保存済Project/Agent0を照合して続きだけ実行し再作成しなかった。隔離負例の初回はtest checkoutへ新しい空DBを作り待機したため、当該新試験サーバのみ停止・空stateをaccidental-test-stateへ保全。旧失敗ログは保持。

## main・反映・復旧

最新remote main906af22228b17d76dfa003a89074eee963b4185c。開発統合/本村2fa7352fa90b2b538943abdcee24b2b56ed1c5be。PR231/232はmain未反映、今回差分もmain未反映。mainを変更しない。

秘書レビュー後、最新DBオンラインbackup・コード退避・対象work/run/配送/契約/session/未知履歴snapshot→開発統合→既存service反映→本村画面・保全照合。承認された固定ID候補だけ、最新参照とupdatedAtで登録削除。停止不明工房・対象外登録は保持。HTTP fixtureも操作直前の最新参照/競合照合と保全を行い、登録だけ削除する。削除結果と不在/履歴不変を保存。反映後に同仕事通常報告→秘書確認followup→双方native受付・応答・正式配送を再照合し、それ以前に全体完了/finishにしない。経路停止時の段階/理由は同root DEPLOY-STATUS.txtへ保存し秘書が人間へ報告。コード復旧は直前版へ、進行したDBを古いsnapshotで上書きしない。

|登録ID|名前|予定|
|---|---|---|
|44781d08-38ef-41f8-9140-1dc10aa11fba|E-frontier|protected|
|f47f344c-2e65-487f-a0ef-a9d531e95286|E-ryzen|protected|
|f2eef5bb-c429-44ba-9bf7-581ee34c87cb|HTTP fixture|delete-registration-after-review|
|a197632b-2b51-4f38-8fd7-87e2af948cc7|試験専用工房 E2E 20261204|delete-registration-after-review|
|eec38d14-8fea-49d4-855c-e09479cacbd6|試験専用工房 telemetry E2E 20261204|delete-registration-after-review|
|467df5ab-715c-4e7f-aade-1267304a2413|試験専用工房 telemetry repeat 20261204|delete-registration-after-review|
|289755b9-df8c-4fb7-a694-3bd8d4e7ac39|試験専用工房 path comparison 20261204|delete-registration-after-review|
|ad924fc2-2477-4d21-8954-bb5098fd9b77|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|2f8f998f-07b3-49ba-8be3-3a4430c635cb|試験専用工房 delegation cost 20261204|blocked-history|
|194ad749-15a5-43e7-91be-45571a7b6345|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|91ef5152-5c26-431b-b4a5-e33d47ba4719|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|53b25eb0-8885-45ac-9ca9-42f9b176b89b|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|13550b37-c42a-4866-b2ae-f50f0074033c|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|15c1eb93-512c-43af-bc64-810667f0ae20|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|71281d1d-1f7e-46fc-8456-1babb0b091ab|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|c77a107c-1720-4509-bbbc-cf7926fcc26a|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|3b7a60b9-cce3-4d2c-a0de-ada439e7a7b7|試験専用工房 delegation cost 20261204|delete-registration-after-review|
|25b27e57-f742-4dee-8b81-31b085450b0a|試験専用工房 delegation cost 20261204|delete-registration-after-review|
