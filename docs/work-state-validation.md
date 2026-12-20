# 契約6の検証と反映手順

証拠ディレクトリ: `/tmp/village-work-state-20261220`（私有。保存入力・native証拠を含む）。
本番を試験対象にせず、通知OFFの専用村17773と専用Project/Agent A/Bを使用。
Mermaid仕様は実装前の52caccaで保存。実装・テストの同時コピーだけで図一致を判定しない。

## 検証表

|保証/禁止事項|方法|結果・証拠|
|---|---|---|
|正常応答の自動完了|実Codex|real-normal-observed.json。dispatch/input/normal terminal、追加finishなし|
|完了後の追加は参照付き新仕事|実Codex|real-new-work-observed.json。旧仕事不変、旧許可非継承|
|共通待ち保存と正常応答後の待ち維持|実Codex|real-wait-observed.json|
|確認時刻超過は要確認、再送なし|実Codex|real-wait-overdue.json。run増加なし|
|新規確認入力で待ち解消/完了|実Codex|real-wait-resumed-observed.json。解消履歴保持|
|子結果が届き親が応答してから完了|実Codex A/B|real-child-observed.json。子応答と親の確認応答を別runで照合|
|打ち切りと実行停止の分離|実Codex B|real-cancel-before/after.json。仕事withdrawn、実行normal。Agent停止なし|
|不明→同run証拠訂正|native fixture|work-state-flow.test.js。restart後の不明保持、契約/所有/原入力照合、送信件数不変|
|不明時の異session/turn拒否|reducer|work-state-contract.test.js。元不明履歴保持|
|未送信確定拒否/不明の分離|reducer|queued→endedとsent/running→unconfirmedを別々に検証|
|終了先着/補足先着の保存順|fixture|同仕事処理/参照付き新仕事。保存失敗で新仕事も露出しない|
|親は未配送/未処理結果で閉じない|reducer/fixture|未処理兄弟/入力ガード、親正常応答まで未完了|
|結果/配送intentの一体保存|fixture|完了とresultDeliveryを同じ保存単位で確認|
|後発配送失敗が完了仕事に残る|fixture|delivery-test-first.logで再現、fixed系/全体で確認|
|配送だけを再試行|fixture|別配送run・同一operation重複なし・業務run数不変・旧失敗保持|
|旧報告生成設定と新契約|fixture|human-delivery-first.logで不備再現。新契約は保存済み結果を公開、報告runを追加しない|
|打ち切り子の後発終端と親への配送|fixture|cancel-child-first/fixed2.log。仕事を戻さず実行を追跡|
|旧/新契約併存、旧未提出を勝手に閉じない|fixture|coexist.log、固定起動hash不変、旧finish互換|
|新契約finish/採用拒否|実Codex+fixture/API|real-rejection-observed.json。finishはHTTP409/exit1をAgentが認識、通常応答後に自動完了。採用claimはfixture|
|通常子followupは完了子を戻さない|fixture/公開コマンド|child-followup-first/fixed.log、参照付き兄弟仕事|
|秘書followupに新しい人間許可が必要|fixture/公開経路|secretary-followup/fixed.log。旧結果配送だけの新仕事化を拒否|
|図だけ/実装だけの不整合検出|mutation|図の辺変更と実ソースの終状態ガード除去を検出。一時変異ファイルは削除|
|仕事5状態/配送失敗表示|実ブラウザ+fixture|work-state-contract.spec.js。仕事詳細と回答横の表示。選択UIは変更しない|
|移行/削除の不明保護|fixture|runtimeAdoptionBlockersは新旧の不明を拒否。Project削除・引継ぎも同じ不明判定|

実機とfixtureは同等扱いしない。不明観測の注入、保存競合、配送失敗/再試行、旧契約併存はfixture検証で、実provider障害を起こした検証ではない。遠隔/Claudeの今回の新契約は未検証。

直近集計: Node 1202成功/0失敗/既存skip 1、関連20成功、関連ブラウザ10成功。別途既存ブラウザ2件失敗を変更前にも再現（下記）。check/typecheck/build成功。

## 初回失敗と訂正

- 新規worktreeの初回全体実行はvendor未生成で失敗。build後に再実行。削除せずfull-first.logを保持。
- 古い固定契約にも契約6を適用して旧HTTP試験が失敗。契約5の新仕事だけ適用し、固定契約4以前/診断/既存仕事を保持する境界に修正。
- 子結果入力の保存後の同一tick再判定不足、ordinary-worker優先による契約6プロンプト不選択を修正。
- 完了仕事をactive監視から外すと後発配送失敗を見失った。配送recipientの変更も既存の依頼索引へ関連づけた。
- 打ち切り後の実行追跡/親への終端配送不足を修正。仕事状態は変更しない。
- 旧reportModeが新契約の完了を再開しようとした。新契約は正常応答の保存結果を使う。通知成否は既存通知台帳に残る。
- 確認時刻超過記録後に時計が戻ると待ちへ戻る不備を修正。checkedAtを保持し、明示解消まで要確認を維持。
- 新契約でも通常followupが旧再開/旧採用決定に依存した不備を修正。新仕事作成と今回の人間入力の照合に分離。
- 既存answer-work-statusブラウザ2件は変更前31edd16でも同じ失敗（working期待「作業中」、既存製品は「担当が入力を受付済み」）。browser-baseline.log。期待値を合わせて成功化せず保持。

## 移行の扱い

本番読取棚卸しはmigration-inventory.json。旧履歴/固定hashを変更しない。旧active/submittedは残作業・待ち・不明の個別確認が必要であり、この変更で一括移行しない。既存仕事は旧契約で継続、契約5のAgentへの新仕事は毎回の契約6指示で処理する。互換撤去条件はwork-state-contract.mdを参照。

## 再実行

```
npm run build
npm run check
npm run typecheck
node --test tests/work-state-contract.test.js tests/work-state-flow.test.js
npm test
VILLAGE_TEST_PORT=17873 npx playwright test tests/browser/work-state-contract.spec.js tests/browser/project-deletion.spec.js
```

実Agent入力用の*-attemptを持つスクリプトは再実行禁止。新しい試験は別の専用入力として新IDを用い、既存の不明受付を再送しない。

## 反映・復旧

反映前秘書レビューを受けるまで本番/開発統合へ取り込まない。共有DEPLOY-STATUS.txtに段階を記録する。
承認後、最新remote/未コミット変更を確認し、本番SQLiteオンラインbackup・コード/稼働版backup・現役契約/session/仕事/未知履歴snapshotを保存。既存Agentを停止・交換せず村HTTPだけを既存の正式反映手順で更新する。
healthは入口確認にすぎない。実画面/旧履歴非破壊確認後、同じ本件仕事で通常返答→秘書受領→新規followup→リーダー実応答をnative input/terminal/正式配送で双方照合する。
途中停止時は段階/エラー/受付不明をDEPLOY-STATUSへ保存し通常返答で報告。不明入力は再送しない。
復旧は現状backupを追加取得し、旧コードを無条件に新契約DBへ接続しない。新状態を読めない旧版へのDB巻戻しは新入力消失になるため禁止。必要なら互換修正で前進し秘書へ原因を報告する。
本村受入後だけ許可範囲PR231〜233+本変更をmainへ統合。無関係な後着差分は除外しremote包含/healthとの関係を確認する。
