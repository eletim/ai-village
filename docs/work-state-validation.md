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
|不明→同run証拠訂正|実Codex＋隔離観測制御、fixture|controlled-verified.json。観測タイムアウト/隔離HTTP再起動後も同run不明保持、正式APIで同run訂正、送信なし|
|不明時の異session/turn拒否|reducer|work-state-contract.test.js。元不明履歴保持|
|未送信確定拒否/不明の分離|reducer|queued→endedとsent/running→unconfirmedを別々に検証|
|終了先着/補足先着の保存順|実Codex A/B＋fixture|controlled-verified.json。補足先着は同仕事、終了先着は参照付き新仕事。保存失敗rollbackはfixture|
|親は未配送/未処理結果で閉じない|reducer/fixture|未処理兄弟/入力ガード、親正常応答まで未完了|
|結果/配送intentの一体保存|fixture|完了とresultDeliveryを同じ保存単位で確認|
|後発配送失敗が完了仕事に残る|fixture|delivery-test-first.logで再現、fixed系/全体で確認|
|配送だけを再試行|fixture|別配送run・同一operation重複なし・業務run数不変・旧失敗保持|
|旧報告生成設定と新契約|fixture|human-delivery-first.logで不備再現。新契約は保存済み結果を公開、報告runを追加しない|
|打ち切り子の後発終端と親への配送|fixture|cancel-child-first/fixed2.log。仕事を戻さず実行を追跡|
|旧/新契約併存、旧未提出を勝手に閉じない|fixture|coexist.log、固定起動hash不変、旧finish互換|
|新契約finish/採用拒否|実Codex+fixture/API|real-rejection-observed.json。finishはHTTP409/exit1をAgentが認識、通常応答後に自動完了。採用claimはfixture|
|通常子followupは完了子を戻さない|fixture/公開コマンド|child-followup-first/fixed.log、参照付き兄弟仕事|
|秘書followupの元許可内修正/新規範囲の分離|fixture/公開CLI・API|review-repair-before.log/review-cli-repair.log。結果・元許可・対象要件を明示束縛、A修正を参照付き新仕事、B別要件を拒否。自由文の意味判断は秘書の責任|
|図だけ/実装だけの不整合検出|mutation|図の辺変更と実ソースの終状態ガード除去を検出。一時変異ファイルは削除|
|仕事5状態/配送失敗表示|実ブラウザ+fixture|work-state-contract.spec.js。仕事詳細と回答横の表示。選択UIは変更しない|
|移行/削除の不明保護|fixture|runtimeAdoptionBlockersは新旧の不明を拒否。Project削除・引継ぎも同じ不明判定|

実機とfixtureは同等扱いしない。不明訂正・保存順序の両順序は実Codexのnative証拠と隔離村の観測取り込み制御で追加検証した。provider障害を起こした検証ではない。保存失敗rollback・配送失敗/配送限定再試行・旧新併存はfixture。遠隔/Claudeの今回の新契約は未検証。

直近集計（再レビュー修正版）: Node 1209成功/0失敗/既存skip 1、関連27成功、関連ブラウザ10成功。別途既存ブラウザ2件失敗を変更前にも再現（下記）。check/typecheck/build成功。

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


## PR234 再レビュー修正と実証拠

1. 初回失敗runにattemptsで結び付いた未処理入力を、新しい続行と誤認していた。
   review-failure-before.logで変更前再現。failed/interrupted/既知未送信拒否は
   reviewを保ち、正式続行の別runだけで再開する。入力・失敗履歴は保持。
   5仕事状態×7実行状態×4入力条件×4待ち条件×2review条件=1,120組合せ。
   runの全18イベントについて6到達状態と権限を照合し、新イベントが一覧から
   漏れれば失敗する。観測遷移がMermaid未記載でも失敗する。
2. 完了結果を確認する秘書の元要件内修正を `followup --repair` で明示束縛する。
   review-repair-before.logに旧実装の正例拒否。元要件A修正・異要件B拒否・
   異結果/異許可/空指示拒否・CLI重複なし・旧仕事不変・restartを検証。
   引用一致は自由文の意味認可ではない（仕様の限界節を参照）。
3. 実Codex試験で、証拠訂正だけが旧Workspace共通契約ファイルを見て
   管理slot契約を拒否する不備を発見。managed-correction-before.logで再現。
   起動経路と同じ副作用なしverifyManagedContractへ統一。
   Agent ID/世代/hash/provider/profileの既存保証を維持し、旧契約ファイルの検査は
   非管理slotだけに適用。managed-correction-after.log、controlled-managed-correction.json。
4. 実試験の再照合は証拠ディレクトリの `node verify-controlled.mjs`（読取のみ）。
   controlled-verified.jsonに5runのdispatch/native input/normal terminal各1、
   同run訂正、補足先着/終端先着、既存試験9runと2Agent契約保持を記録。
   不明run fa697243は隔離側で観測取り込みを保留して既存timeout処理へ渡した。
   実provider入力/終端を改変せず、隔離HTTP再起動後も不明保持を確認し、
   正式reconcileObservationで訂正。旧入力送信なし、lost事実を保持。
   保存競合はproviderが既に応答した状態で村側取り込みを保留し、補足保存と
   終端保存の両順序を制御した試験であり、無制御の負荷競合試験ではない。

初回ハーネスはmonitorを閉じた後の参照が残り観測500。専用入力はqueuedのまま保持し、
隔離HTTPだけを修正後に既存queuedを配送。最初の観測試験は制御前に正常終端したため
不明訂正の証拠には数えず保持した。別の新しい専用試験でやり直した。
最初の訂正CLIは存在しないハイフン名で400（正式APIはreconcileObservation）。
次の正式APIは旧共通契約ファイル検査で409。初回HTTPエラー本文を保存できなかった
限界も保持し、状態が不明のまま/訂正記録なし、共通ファイルverified:falseと
変更前回帰試験から拒否原因を照合した。修正後の正式証拠訂正は成功、入力再送なし。
補足後の最終照合を早く行った時の新run sentも成功化せず、実終端後に再読取した。

配送だけの再試行は今回実Codexでは未実施。今回の実runは正常終端しており、
完了した実runをfailedへ偽装したり、provider中断/認証変更をして試験しなかった。
代替保証は既存fixtureの正式配送失敗→依頼元可視化→配送だけの別run再試行、
同一operation重複拒否と業務run不変。実provider異常終端の保証とは区別する。
本村反映・双方往復・main統合は再レビュー待ち。新規ハーネスは証拠側だけに保存し製品へ入れない。
