# 村のセルフチェック

正常時はAgent画面の小さな検査表示だけを出す。問題があると対象の名前、影響、次の確認担当を表示する。検査情報のGETと `village self-check status` は観測済み情報を読むだけで、SSH・モデル・新規probeを起動しない。画面の「再検査」は別操作。

## 観測と予防の境界

純粋な `verdict` は正常・異常・未確認・対象外を返す。取得時刻、期限、秘密を含まない限定factsを添える。未接続や取得失敗を正常／不存在に変換しない。共有HostEventsのreadyごとに新UUIDを割り当て、再接続・同host再作成で古い能力／経路証拠を再利用しない。静かなAgentは接続が続く間の既存観測を使い、単に90秒経ったことを実体消失としない。

初回Codex起動とClaude launch-profile準備／採用は、実接続の必要capabilityを同じ判定で操作直前に確認する。不足なら操作を始めず対応構成への更新を案内する。セルフチェックのpauseはこの照合を外さない。既存の所有・revision照合は維持する。その他の警告や検査器の未確認で全村を止めない。既存遠隔起動契約は変更しておらず、今回の能力入口共通化は全操作の統合ではない。

PR191の旧Pmux起動fallback、二つのローカルパスに限定するstartup hash、診断によるtracking終端化は導入しない。検出した障害を修復済みとは扱わない。

| 群 | 原因・観測 | 対処／今回の範囲 | 試験・残る限界 |
|---|---|---|---|
| A | CLI/serverの必要機能不足 | 初回起動／profile入口で拒否、接続管理担当が更新 | 欠落・未知・取得不能の純粋判定。全遠隔構成の実測は別 |
| B | runtime交換候補がunknown | 保存候補を警告、管理担当が通常照合 | 自動作成・採用なし。候補の全所有照合を今回再実装しない |
| C | 起動契約と現在生成される契約のhash差 | 配置担当へ表示。起動済みpromptを書換えない | startup-v2・参照配置を検査。特定二パス例外なし |
| D | 現sessionと履歴sessionの混同 | `self-check history RUN_ID` は明示的な旧履歴読取。current runtimeを変更しない | 接続不能はavailable:false。旧履歴の全環境実測は未実施 |
| E | 停止後も未終了tracking／後継参照不整合 | active索引と実体・直接後継参照の検査。仕事担当へ | 同turn全履歴の自動収束、循環全件検査はしない |
| F | 引継ぎreceipt／所有参照不整合 | snapshotでreceipt hash、元／先Agent、operation参照を検査 | cancelled等の全owner意味判定の代替ではない。旧履歴修正なし |
| G | 終端Agentにstop遷移を再適用すると削除できない | 純粋なstop適格条件を共用。削除時は終端でも新しい所有証拠を取る | 終端・不達・既存削除試験。診断から停止／削除しない |
| H | 配布ソースの変化 | 起動時fingerprintとの差を包括確認。配備担当へ | 起動前にロード済みだったコードやPmuxの全bundle一致を証明しない。配備時に別照合 |
| I | DNS／HTTP／認証失敗 | 認証なしHTTPと認証付きCLI readを別観測 | HTTP401到達は認証成功にしない。秘密値を出さない |
| J | AgentのCLI／Node／モデルCLI配置差 | 同hostでも異なる接続設定ごとに包括確認。設定参照hashに束縛 | Codex/Claudeは必要providerのみ。30秒内に未取得なら未確認 |
| K | 保存失敗・孤立参照 | 既存保存failureとsnapshot quick_check／限定参照検査 | 保存失敗rollback試験。正常なreadは次回write成功の保証ではない |
| L | queue／通知記録滞留 | active queue5分、既存journal最古未確定2分を警告 | 通知判断／配送は変更しない。再送・試送しない |
| M | SSE・会話遅延・資源不足 | server書込滞留、会話GET時間、event-loop/RSS/空き容量 | ブラウザ側実受信やネットワーク全体の保証ではない |
| N | 検査器の例外・更新停止 | errorと最終完了時刻、90秒更新なしを表示 | 検査器／診断runから再帰依頼なし。村停止中は自己報告不能 |

## 費用と停止

- 一つの30秒timer、重複tickはsingle-flight。既存Agent／active run観測を使う。8件または4msごとにevent loopへyieldする（100ms連続占有を許さない）。4000Agent模擬観測で1001回yieldを確認。実規模・低速ホストの費用は反映後の別観測。
- 正常・無変更tickは保存／全村checkpointなし。診断episodeの変化時だけ既存request transactionを使う。未解決の消えたqueue等は最大128件のindexed SQLite readで再観測する。全履歴の定期走査はしない。
- 包括probeは起動・接続ready・明示再検査、全体single-flight、同時2host／host内1、全体30秒で中断。同hostの設定群を順次確認。上限内に取得しなかった項目は未確認であり正常ではない。
- probeは共有HostEventsの診断readを使い、8秒で今回の子process groupのみ停止。caller abort／待機中cancel／親終了後のpipe保持を検証。共有monitorや別Agentをkillしない。JavaScript側期限後も返答／切断までslotを保持し、追加probeを積み上げない。
- SQLite検査はRO sourceのonline backupを一時snapshotに作り、別processで最大30秒・256MiB。事前にDB+WALの3倍か64MiB以上の空きを要求し、timeout／abort時にworkerをkillして一時fileを削除。source/assetの非同期読取はモデルを使わない。snapshotの条件は大容量での完成を保証しない。
- pauseは保存設定一つ。定期診断・包括probe・新しい調査claimを止める。既存実行中の仕事や共有monitorは停止しない。健康情報読取は可能。再開は通常の再検査で、episodeをリセットしない。

## 通常仕事による異常調査

秘書が元の許可に基づいて適格担当へ診断専用の通常仕事を依頼する。担当の実runが既存 `selfResume` に `event:"self-check"` を登録し、respondして実行を終える。仕事はactiveなイベント待ちであり、完了を偽装しない。定期正常時のモデル起動は0。

発火条件は、元依頼・祖先取消・担当・実在元runの許可参照が有効、現在予約がscheduled、前runが正常終端、未配送episodeあり、時間上限内。既存inboxへprogram由来の観測入力を置き、同じtransactionでepisode claimと予約deliveryを保存する。人間入力にはしない。受付／派生操作でも元bindingを再照合する。通知や別schedulerを増やさない。

診断入力から村APIで許される変更は自身の報告、再待機、respond／finishだけ。依頼拡張、他の仕事への変更、成果採用等を拒否する。これは村API境界の制限であり、モデルCLIにOS全権を与える／OSコマンドをsandbox化する仕組みではない。元の診断・読取・報告許可は担当も守る必要がある。

担当は報告後に再armしてrespondする。再armなしのrespondは説明して拒否し、finishは監視終了を表す。予約取消・元許可撤回・担当変更・仕事取消で失効する。担当交代時は新担当の実runが通常の予約を再登録する。応答不明・失敗・手続き漏れから自動再送／再帰起動しない。最大1attemptで停止し、UIに調査・報告待ちとして残す。

一つの診断仕事だけを登録可。同時調査1、最大4回/時、1未解決episode1回。調査中の別異常は同じ仕事の証拠に保留し、未配送をclaimしない。1配送は最大32root、保存未解決は最大128root。超過項目は健康情報に残り、先に解決した枠から再検討する。観測画面の返却は最大256件（問題優先）。上限を超える全問題を一画面／一runで保証しない。

rootはhost／Agent等の原因範囲でまとめ、構成世代だけでは再発を増やさない。正常化は該当checkすべての新しい正常観測を30秒以上隔てて二つ要求する。同じcacheの再読取は正常化ではない。復旧後の再発番号は上げ、古い報告では消さない。削除等で必要証拠が得られなくなったものは勝手に解決扱いにしない。必要に応じ管理担当が通常の参照照合を行う。

自動Agent作成はしない。担当がいなければUIに残す。適格秘書の通常実runが、既存担当を使えない根拠と元許可を確認して必要なら専用Agentを用意する。既存作成結果が不明なら再作成しない。この実装は独立した自動fallback作成経路を追加しない。

## 反映・戻し・検証の区別

固定差分レビュー前に本番反映しない。反映時は実際の稼働checkoutと最新変更を再照合し整合backupを取得する。PR191、Pmuxの未配備修正、既存Agentを変更しない。rulesが更新されるため新revisionの正式継続入力が必要ならそこで止める。

新selfResume eventを理解しない旧binaryへ単独で戻すと通常timerとして扱われる恐れがある。戻す前に診断をpauseし、担当の通常取消でevent予約を退役し、未配送program入力と旧binaryの読取互換を照合する。履歴／DBを古いsnapshotで上書きしない。配布とDBを一緒に確認した版へだけ戻す。

隔離試験と実村・実モデル試験を分ける。危険な容量・接続断・worker障害は隔離で確認する。反映後は正式通知OFFを読取確認した専用Projectで一回の調査・報告・再待機・重複tick・復旧再発を確認し、外部送信増加0を記録する。常設運用する診断仕事と試験だけの所有資源を区別し、試験資源のみcleanup、Project・履歴・OFFを保持する。現時点ではこの実村段階は未実施。
