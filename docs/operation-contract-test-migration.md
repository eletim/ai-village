# 秘書検証の失敗分類（2026-12-16）

元記録: 1158件、1087成功・70失敗・1skip。70中1はhost-events終了待ちの打切り、69はテスト失敗。旧入口で失敗したケースも、後段の保証が現行経路で検証されるよう置換する。

| ファイル | 件数 | 原因と検証の置換 |
|---|---:|---|
| adopted-fresh-dispatch | 11 | 旧donor APIで入口拒否。現行同Agent APIへ置換し、native初回入力一回、保存各段階失敗、履歴/candidate/停止証拠競合、再起動冪等性を検証。旧fresh-profile条件の後段検証はadopted-fresh-runtime/closed-runtime-historyにも保持。 |
| agent-connection | 2 | fixtureが初回起動capabilityを返さず前提拒否。実機と同じcapabilityとshell識別をfixtureに実装。起動契約・remote URL/CLI・凍結設定とID不一致拒否を維持。 |
| conversation-assignee | 4 | 廃止再割当付きcontinueと旧担当receipt/文言を参照。同仕事/同担当のfollowupを使い、担当変更を拒否、元依頼元へ結果が戻る保証を検証。 |
| conversation-progress | 1 | fixtureに現行persistence.run境界が欠落。保存境界stubを補い、commentaryが確定回答/通知に混入しない既存保証を実行。 |
| conversation-purpose | 8 | 旧後継jobで拒否、正常返信を抑止する旧期待。現行followupで同一仕事/許可・後着・保存失敗・一回性を検証。正常返信の配送と成果採用を別々に検証。 |
| conversations | 1 | preparedの現在の拒否理由と旧donor採用を参照。準備中の新規依頼拒否/既存queued保持/再起動を検証。採用と同queued実配送はstopped-runtime-adoption/adopted-fresh-dispatch/実Agent試験へ分担。 |
| host-events | 1 | 結果出力後の終了待ちで秘書がSIGTERM。実テスト失敗69とは区別。今回の複数回全体実行では自然終了。原因確定とは扱わず、当時のstall記録を保持。 |
| input-envelope | 1 | fixtureの登録Agent ID欠落で正しい契約拒否。IDを明示して正確な設置receipt/短縮入力境界を試験。保護緩和なし。 |
| launch-profile | 3 | 既定notifier未定義の製品例外、旧donor API、native session/起動receipt不足fixtureが混在。通知OFF既定を修正し、同Agent交換・Claude実session/profile/receiptを検証。 |
| model-usage | 1 | 既定notifier未定義で初期化例外。通知OFF既定修正によりlocal/SSHそれぞれの登録先のモデル観測を実行。 |
| project-guides | 2 | 既定notifier未定義の初期化例外。製品修正後、現行HTTPでGuide取得/保存/revisionを検証。管理Workspace未作成のProject作成はpartialとして明示。 |
| project-suspension | 1 | 既定notifier未定義。製品修正後、表示休止が業務実行/通知/所属を変えない保証を実行。 |
| queued-cancel-http | 1 | 旧不完全な実行記録fixtureで入口拒否。現行APIのprepareで専用入力を未送信保持し、対象一致・取消一回・再起動・送信ゼロを実証。 |
| recovery-explanation | 1 | raw runtimeではなく正規Agent観測を参照するfixtureへ修正。Agent自身のerrorが説明から抜ける製品不備も修正。unknown/切断の原因が残ることを検証。 |
| request-composition | 1 | 現役の報告専用runまで旧形式として拒否する製品不備。報告は保存成果の報告だけを再試行し、子入力や業務を再実行しない保証を修復。 |
| request-integrity | 1 | 隔離したgraph欠落recordを通常配送スケジューラが再走査し例外。隔離を保ったまま通常配送から除外し、正常仕事の起床/結果配送を継続。 |
| requests-http | 1 | 旧donor APIの入口拒否。専用停止未実施拒否とdonor拒否を検証し、別actorで本体へ到達。新たに通知messageId/id混同による古いrevision既読成功を発見・修正。過負荷を自動再送する旧期待は現行明示retry/保存維持で検証。 |
| review-findings-20261125 | 2 | P3:隔離graphを引継ぎ診断が参照して例外→製品修正。P5:正常返信配送に旧suppressed期待→配送するが採用はしない、旧decision recoveryは一回、を分けて検証。 |
| runtime-connection-identity | 16 | 旧donor APIで入口拒否。登録所有単位の不変条件へ置換。local/SSH、許可cwd/接続/Project/provider/profile/location競合、旧revision、元登録維持を検証。変更前に競合採用を再現し製品修正。 |
| secretary-commands | 1 | 廃止エラーの全件列挙と現在の追加修正文言がずれ。現在core理由を保持し、CLI向け次の操作説明の対応を修正。 |
| secretary-completion | 1 | 正常返信を旧採用必須として抑止する期待。正常返答は配送、成果採用は別、という現行契約を明示して検証。 |
| secretary-contract3 | 3 | 登録ID欠落と旧donor交換。現行同Agent契約5の採用、旧契約2/3・policy receiptの履歴保全、再起動を検証。 |
| secretary-journey | 1 | 確認済みnative失敗後の正式followupまで拒否する旧期待。現行同仕事retryOf/明示指示の継続を検証。受付不明の再送は禁止のまま。 |
| secretary-lightweight | 3 | 旧後継jobとCLI文言。現行followup同仕事、権限すり替え拒否、仕事再作成なしを検証。 |
| secretary-plain-delivery | 2 | 正常返信を旧suppressedと期待。通知と成果採用/質問を区別して検証。 |

全70件の元エラーと対応は証拠ディレクトリbaseline-classification.json、全失敗診断はbaseline-failure-contexts.txt。元ログを上書きせず、実装中の失敗ログも残す。host-eventsの当時の未終了原因は未確定。
