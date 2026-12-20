# 仕事と実行の確定契約（2026-12-20）

本仕様は契約6の正本。既存契約5以下は移行対象を個別確認するまで旧経路を維持する。
完了は担当範囲の処理終了であり品質・人間承認・配送成功ではない。

## 仕事

```mermaid
stateDiagram-v2
    [*] --> active: create
    active --> waiting: wait_registered
    active --> review: unresolved
    active --> completed: normal_and_clear
    waiting --> active: condition_resolved
    waiting --> review: check_due_or_unresolved
    review --> active: safe_continuation
    review --> waiting: waiting_confirmed
    active --> withdrawn: cancel_scope
    waiting --> withdrawn: cancel_scope
    review --> withdrawn: cancel_scope
```

active=作業中（処理中/処理予定あり）、waiting=待ち、review=要確認、completed=完了、withdrawn=打ち切り。
自己遷移は図に描かず、入力・出来事を履歴へ記録して同じ保存処理で再判定する。
待ちが解消して正常応答も済んでいる場合でも、処理待ちの入力/結果をactiveで処理してから完了する。

- `normal_and_clear`: 現在runに同一session/turnのnative入力と正常終端があり、そのrunへ実配送した入力だけ対応済み。未処理入力、未解決子結果、待ち、未解決実行不明がない。単なる保存受付・自然文・子の終了は不足。
- `wait_registered`: 理由、対象、再開契機、確認時刻を保存。子仕事、正式質問、予約は既存基盤の事実から同じ形式で登録する。外部計算専用起動機構は作らない。
- `check_due_or_unresolved`: 確認時刻超過/不明で要確認。停止、失敗、再実行を意味しない。
- `safe_continuation`: 不明な実行が残る間は入力を保持するだけで再送しない。証拠訂正後、未処理入力/結果を処理する。
- `waiting_confirmed`: 理由/対象/契機/次の確認時刻の再確認を履歴へ記録。不明実行の証拠は消さない。
- `cancel_scope`: 未完了範囲だけ中止。native実行・外部計算の停止はしない。残る実行/停止未確認と追跡責任を表示する。
- 完了・打ち切りから同一仕事を戻さない。追加依頼は旧仕事/結果への参照付き新仕事。旧許可を無条件に継承せず、今回の指示だけを実行許可として渡す。
- 終了と補足は同じ保存排他で順序を確定。補足先着なら旧仕事の未処理入力、完了先着なら参照付き新仕事への入力として保存。入力を捨てない。

## 実行

```mermaid
stateDiagram-v2
    [*] --> queued: create
    queued --> sent: dispatch
    queued --> ended: known_unsent_rejection
    queued --> cancelled: cancel_unsent
    sent --> running: matched_native_input
    sent --> ended: proved_launch_rejection
    sent --> unconfirmed: evidence_lost
    running --> ended: matched_native_terminal
    running --> unconfirmed: evidence_lost
    unconfirmed --> running: corrected_input_evidence
    unconfirmed --> ended: corrected_terminal_evidence
```

unconfirmed=不明。endedはnormal/failed/interruptedという確定結果のみ。
訂正は同じrun/session/turn/inputの所有・原入力照合証拠でのみ行う。元の不明事実は保持する。
ended/cancelledから戻さない。再試行は別IDのrunで、未確認入力の再送を許可するものではない。
送信前拒否は未送信を証明できればended、それ以外はunconfirmed。
旧ended/outcome=unconfirmedは元記録を保持し、互換読取で不明と扱う。

## 保存と配送

結果本文/参照と配送すべき記録を仕事完了と同じtransactionに保存する。
配送は既存の配送台帳で待ち/受付/不明/失敗を追跡する。配送失敗で仕事を戻さず、
Agent/人間に理由と送信/受付事実を返す。配送のみの再試行で業務runを新規実行しない。
人間への直接依頼では保存済み結果のUI公開が結果配送であり、外部通知の成否は既存notification台帳で別追跡する。新契約では旧設定の最終報告生成runを追加しない。
子結果は親が実際に受け取り応答するまで未処理。親の正常応答だけで未配送兄弟結果を受領扱いにしない。

## 移行と互換撤去

既存終了/取り下げ/不明の原本・成果・配送台帳を維持し、一括完了化/再送をしない。
進行中は入力境界・子・予約・未確認を個別照合。応答済み未提出は外部計算・残作業・待ちを確認してから移行。
提出済み配送途中は成果と台帳を引き継ぎ、配送のみ継続。既存固定起動規則hashは変更しない。
新契約だけfinish/採用を拒否し、旧契約仕事だけ互換受付する。
撤去条件: 旧契約の未完了仕事/未処理入力/未解決子/保留配送が0、固定旧規則利用Agentの切替確認済み、
履歴読取回帰成功、旧操作再試行の保存済結果を参照可能。条件を満たすまで互換を削除しない。

## 受入と反映

図の辺と実装で観測した遷移を比較し、各ガードの正例/負例と禁止遷移を実行する。
図だけの辺追加/削除、実装だけの禁止辺許可の変異でテストが失敗することを検査する。
同じ定数を図とテストへコピーするだけのsnapshot検査は禁止。
専用隔離村（通知OFF）で実Agentの通常完了、子仕事、待ち再開、確認時刻超過、完了後追加、
打ち切り、証拠訂正、終了/補足競合、配送失敗/配送限定再試行、旧新併存を確認する。
危険な障害注入はfixtureで実施し実Agent証拠と区別する。検証不能を成功に数えない。
UIは仕事状態表示だけ変更。選択プルダウン等は変更しない。
反映前秘書レビュー→最新backup/保全→反映→双方実往復→許可範囲のみmain統合。

### 適用境界と確認時刻の既定値

固定契約5のAgentへ新規に作る仕事に契約6の毎回指示を配送する。固定起動規則自体は変更しない。
契約4以前・診断専用の既存手順は、対応境界を別途確認するまで旧契約を保つ。
既存仕事はreplyContractを変更せず、旧履歴・旧finishを維持する。
基盤が自動登録する子/質問待ちの初回確認時刻は登録から24時間。予約待ちは既存予約時刻。
この時刻は仕事の期限や実行停止権限ではなく、未解決の待ちを要確認にするための観測時刻。

### 失敗・待ち・新しい入力の優先順位

同じ失敗runへattemptsで結び付いた未処理入力は続行の証拠ではない。
failed/interrupted/既知未送信拒否は要確認を維持し、既存の正式続行操作が
所有・終端・idleを照合して別runを作るまで、補足の保存だけで作業中へ戻さない。
不明実行・その他の要確認理由も未処理入力で消さない。待ち期限超過だけなら、
未試行の新入力を処理するため作業中へ移れるが、待ち記録と超過事実は解消まで保持する。

### 完了結果への範囲を限定した差し戻し

完了仕事は復活させない。通常followupの新しい人間入力による追加依頼に加え、
正式結果配送を現在処理している秘書は `followup --repair JSON` を指定できる。
JSONは `authorization:{runId,quote}, resultId, requirementQuote,
scope:"original-requirements-only"`。保存された元許可と正確な引用、現在配送された
最新結果、元仕事に含まれる対象要件を照合し、その参照と判断した秘書runを
新仕事・操作receiptと同じ保存単位に記録する。旧仕事・成果は変更しない。
元許可を無条件コピーするのではなく、秘書が今回の不足を元要件内と判断した
明示的な束縛を残す。新仕事には範囲拡張禁止と元要件の照合を指示する。
対象違い、結果違い、元許可違い、元仕事に存在しない要件、後着人間入力がある場合、
通常の情報配送からの差し戻しは拒否する。範囲外の依頼は新しい人間許可へ戻す。

この照合は意味判定器ではない。引用が正しくても「Aの修正」と偽装したBを
自由文だけから機械的に排除できるとは保証しない。元発言の許可範囲と今回の
修正指示の意味を判断する責任は既存設計どおり秘書にあり、担当も受領時に照合する。
曖昧なら質問する。負例テストは別要件B・別結果・別許可の構造的拒否を検証し、
自然言語の意味的な完全認可を検証したとは扱わない。
