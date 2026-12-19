# Project初期操作・受付表示の改善（反映前レビュー）

基準版: integration/event-driven-requests 1812afa。mainへの変更なし。
人間の保存入力全文: /tmp/village-ui-improvements-20261219/human-input.txt。

## 原因と責務

Project作成が全体管理に埋もれ、保存後の選択更新・成功表示がなく、場所メニューも全体管理を開いていた。作成APIが既に保存した部分成功も、画面では新規作成のままに見えた。これを既存APIの保存結果に沿った画面導線へ修正する。

初回起動時のsent/未受付を一般の不明表示と同じにしていた。新しい起動状態を保存せず、既存initial-statusの実プロセス・receipt・operation/workspace/tab/run/contract/body/sessionを照合した120秒以内の派生表示だけを追加する。認証・信頼・permission待ち、ログ欠損、期限切れ、真の不明は起動中で覆わない。送信権限・キュー・受付事実は変えない。

応答と提出を同じ作業中表示で扱っていた点は、既存work/run/submissionの投影を分ける。finish説明は各runの依頼文だけを修正し、起動契約5の固定本文・hash・安全境界は変えない。

## 10項目の受入表

|項目|実装・結果|証拠と限界|
|---|---|---|
|1 ＋Project|サイドバーから既存作成フォームへ|実画面created.png。一括起動は見送り。複数起動の部分失敗/復旧契約を増やさず、明示的な追加→保存を案内|
|2 誤削除防止|危険操作を分離、対象Project名の完全一致を要求|delete-blocked.png、browser削除試験。実環境では間違い名→無効→取消のみ。削除POSTなし|
|3 成否/即時反映|保存Project選択とrevision更新、成功通知、部分保存IDを選択し失敗表示|実画面leader-saved.png。部分成功/重複防止はbrowser fixture|
|4 初回受付|照合済み起動中・受付未確認表示。秘書自身への循環案内を除去|実UI初回送信→native受付→正式結果。起動が速く実機の起動中表示は捕捉できず。起動中→不明、mismatch/信頼待ちはunit/browser fixture|
|5 応答/提出|応答済み・未提出と提出済みを区別。読取依頼でもfinishは村内記録と説明|実機read-only 69のfinish declaration/submission/正式配送。未提出状態はunit/browser。提出を目的達成とはしない|
|6 場所操作|その場所のAgent追加/設定へ|遠隔場所メニューの実画面操作|
|7 作業場所|接続先表示＋登録パスの読取存在確認API|local/remoteの実在・不在を実画面確認。mkdirは見送り、権限・所有・部分作成の新責務を増やさない。確認はその時点の読取/移動可否で、起動成功保証ではない|
|8 大量候補|明示選択した工房をbrowser localStorageで候補から隠す/再表示|実画面remote非表示→再表示。名前判定/削除/全利用者への非表示なし。指定場所から直接開く場合は非表示指定を注記し選択可|
|9 秘書名|秘書（Project名）、手編集保持|secretary-form.png、browser test|
|10 開始手順|秘書・工房Agent追加→リーダー保存→秘書へ依頼|実画面で同じ順序を操作、leader-saved.png|

## 検証

- 最終全体Node: 1177件、1176成功/0失敗/既存skip1。node-reviewed.log。
- 関連browser: 34成功（browser-regression.log）＋追加した初回状態/未提出表示1種類を含むonboarding4件成功（browser-onboarding-corrected.log）。重複を除き35種類。
- check/typecheck/build成功（各*-reviewed.log）。契約identity/input-envelope回帰成功。
- 変更前の未提出表示pendingをbefore-after-status.logで再現。API部分成功・削除・起動時の保護はfixtureで検証。
- 初回検証の失敗: DTOにagentModelがない場合の投影例外、非表示工房を直接指定した際に候補が消える不具合を修正。fixtureの自己継続・typed-name/selector不足も修正。初回ログは保持。
- 自己レビューで固定startup5本文の説明追加を撤回。既存契約hashを変えるため。最終版は別の専用Projectで再検証し、中間試験は成功証拠として混在させない。

## 実ブラウザ証拠と保全

最終候補: /tmp/village-ui-final-20261219（隔離17473、通知OFF）。UI操作のみで工房/Project/秘書/リーダー作成、保存、初回送信、結果確認、削除誤入力取消。Playwright route mockなし。final.json、live-browser-calls.json、live-send-receipt.json、received-result.txt/png、places-calls.json、remote-path-check.png。

Project fdbc2ae2-0d35-4465-bc1e-adf4d17fc0c4 / ws-XkFbOr、秘書6eeccdce-e2f3-4a7d-85e4-d34ee86b89b0、リーダー0e76f603-d727-42c2-a872-5ae6a7b561f9を保全。40+29の新規依頼は一度だけ。human/leader/result各runでdispatch/input/terminalが各一件、leader finish宣言とsubmission各一件、正式結果69を画面確認。試験資源を停止・削除していない。

中間版: /tmp/village-ui-improvements-20261219（隔離17273）。Project44fb4743-eee9-44d3-9bff-bf9a84a1e8c4、2Agentも保全。40+27の入力を再送しない。

本村before.jsonとproduction-after.json:170 AgentのID、workspace/tab/session、revision、inputEnvelope/runtimeUpgrade同一。runtime内の変化はリーダー・秘書の正常なevent/受信内容更新のみ。終了済3411 runModelに変更なし。healthは1812afaのまま。旧不明資源・Claude認証待ちに操作していない。

## 独立再現・反映/復旧

作業ブランチを別worktreeへcheckoutしnpm依存を準備、npm run check/typecheck/build、node --test tests/*.test.js、関連browser specを実行する。実機再現は通知OFFの新しい専用state/port/Projectと新規入力で行う。保存したui-*.mjsには一回性ガードがあり、既存入力の再利用・再送は禁止。

秘書レビュー後だけ、最新競合/health/session/履歴を再照合→現行DBオンラインbackup・稼働dist/版保存→開発統合PR取り込み→既存の本村起動経路で反映→health/実画面/契約照合。追加人間指示に従い、リーダーと秘書の入力受付から応答まで同じ仕事で継続を確認する。反映失敗時は旧稼働コードへ戻すが、進行したDBを古いsnapshotで上書きしない。自己応答確認は秘書の正式followupで行い、既存業務を再送しない。レビュー・反映・反映後受入は現在未実施、finishしない。

## 追加必須11：反映後のリーダー・秘書の実往復（未実施）

正式statusで受領した追加条件を同じ仕事の受入項目11として追跡する。
対象work:0096d15b-3ccf-4d43-8d6c-49af1cc3fa06、現在run:53f5a464-4b06-4088-9222-19b83035392e。
リーダー9e758210-ec64-4886-b3cd-89d6c67d36d2、秘書9832bf8b-1bdb-4d84-a8ab-576e3fe67485、会話71c75d52-bbef-41bb-a77e-07bc1b746387。

反映直前にstatus、/api/direct、health、双方のsession/現run/待機配送を新しい時刻付きファイルへ保存する。反映後にリーダーが同仕事の通常報告を返し、秘書がそのnative入力/実応答/正式配送を確認する。その後、秘書から同仕事へ新しい確認followupを一度だけ送り、リーダーが実応答し、双方のnative input/terminalと配送の一回性を照合する。自己run実行中やHTTP保存だけでは成功としない。双方の確認が済むまでfinish/全体完了にしない。

正式報告が止まった場合、/tmp/village-ui-improvements-20261219/DEPLOY-STATUS.txt に確認時刻・版・停止箇所・最後のrun状態・エラー/不明・残件を保存し、秘書はこの共有ファイルとserviceログ、health、statusを読取確認する。秘書が人間へ失敗を報告できるよう反映開始時点の手順にも同パスを指定する。旧入力を再送せず、現状backup後に稼働コードだけを旧版に戻し、配送記録の状態を照合する。双方の正式経路が使えなければ、進行中のまま放置せずこの証拠を元に秘書が人間へ報告する。既存Agent停止・削除、DB過去版上書き、別仕事への成功付替えは行わない。

## PR231レビュー指摘への修正（反映保留を継続）

秘書の独立再現2件を確認。既存の35種/Node全体成功では、配置先切替と非表示の組合せを検証できていなかった。

- 確認表示の所有をworkshop IDだけで判定し、配置先切替・設定更新時に破棄していなかった。選択中の配置先/cwd/工房設定全体と確認結果を結び付け、変更時に表示を消す。選択世代も照合し、遠隔→local→同じ遠隔に戻ってから届いた過去応答も破棄。フォーム閉鎖・再表示でも無効化する。
- 非表示localをselectの候補へ戻さずvalueだけ代入したため空選択になっていた。既存の明示選択用workshopChoices(local.id)で候補を構成してから選択する。localStorageの非表示指定は維持し「非表示指定」を注記。

追加5種: 遠隔確認→秘書local、hidden local→遠隔メニュー→秘書、登録パス更新、選択を離れて戻った後の遅延応答、接続先設定更新中の遅延応答。全5種が変更前に期待値不一致で失敗し、変更後成功。review-before.log / review-fixed-browser.log。関連browserは28件と別実行12件で40種類成功、check/typecheck/build成功。今回の製品差分はsrc/direct.jsのみ、前候補の全Node1176成功/既存skip1は秘書側でも独立確認済み（今回全Nodeは再実行せず）。

API fixtureなしの隔離17473の実画面でも遠隔確認→秘書local、非表示local維持・選択可能、確認結果クリアを確認。review-real-ui.json/log、review-fixed-real-ui.png。API書込み0、Agent起動/停止/削除なし、新業務入力なし。遅延/設定更新は決定的fixtureでの証拠と区別する。本村未反映。項目11は反映後往復まで未達。

## 本村反映後の追加検出：初期取得前の＋Project

PR231をbackup後に開発統合b05822cへ反映。health一致、170Agentの契約/session/所属等一致、反映直前に終了済の3420runModel不変。main906af22を維持。通知設定不変（latestイベントのみ変化）。証拠 /tmp/village-pr231-deploy-20261219/。

実画面確認で、最初のworkspace取得が終わる前でも新しい＋Projectが押せてstate.projects参照例外になる不具合を検出。書込みは0。既存fixtureは高速応答でこれを検出できなかった。初期取得を遅延させた回帰試験で変更前失敗→変更後成功を確認。HTMLで初期disabledとし、既存stateを描画するrenderPlacesだけで有効にする。新しいロード状態やAPIは追加しない。

追加差分はagents.html/src/direct.jsの初期ボタン有効化と回帰試験。onboarding/deletion13件成功、check/typecheck/build成功。loading-before.log/loading-fixed.log等。本村はb05822cを維持し、この追加修正は別PRで再レビュー後に反映する。データ取得完了後の本村＋Project/場所操作は別の読取画面検証で成功（browser-loaded.json、production-create-project.png、production-place-actions.png）。この成功で初期取得の不具合を相殺しない。双方往復（項目11）は未達。反映後通常報告に対する秘書の受信確認・新followupを待つ。
