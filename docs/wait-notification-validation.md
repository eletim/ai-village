# 待ち通知の回帰と受入

原因は、契約6の待ち正常応答にsubmissionがなく、会話の途中返答経路が契約5だけを対象にしていたこと。
子→親も成果entryだけを配送し、wait自身に通知意図がなかった。状態待ちを保存しても依頼元へ届かなかった。

修正は共通waitにpending通知意図を保存し、native正常応答後の待ち境界で正式recipientへ配送する。
自由文targetを宛先に変換しない。子には補足入力、秘書には既存conversation delivery、直接人間には
既存reportとnotification transport。成果・子結果処理済みと区別し、配送失敗はwait.notificationと状態表示に残す。
同じwait IDは再通知せず、親の子待ち/子の親待ちで反射ループを作らない。

## 検証区分

- 変更前再現: 契約6の待ち通知意図と子→親の通知がない（before-tests.log、本番missing記録も保存）。
- fixture: 秘書へ期限前一回配送、子待ち親の再開と非成果扱い、restart重複なし、確定配送失敗と通知限定retry、
  保存失敗rollback、質問待ち、予約待ち、受付不明の可視化、人間通知OFFを成功扱いしない、秘書通常followupによる再開。
- 実Codex: 通知OFF隔離17775で人間入力1回→秘書order→親order→子wait/正常応答→親へ正式通知→親followup→
  子resolveWait/結果→親結果→秘書結果。8runのdispatch/native入力/normal終端各1。親自身の待ちは秘書へ1回、
  子の待ちは親へ1補足。期限前配送、未処理入力保全/処理、待ち中submissionなしを検算。
- 実Agentへprovider障害を注入していない。配送障害/保存障害はfixture。遠隔/Claudeは未検証。

証拠 `/tmp/village-wait-delivery-20261220`、独立読取検算 `python3 verify-real.py`。送信scriptは再実行しない。
初回テスト時の編集不備（waiting分岐の広すぎる置換）、fixture失敗引数不備、vendor生成前の全テスト失敗、
人間通知で破損隔離記録を除外しなかった実装不備はログ保持。製品修正後に全体再検証する。

## 反映境界

PR236は本村11c102d、main未統合。本差分はレビュー前反映禁止。レビュー後DB/code/契約/session/仕事/不明履歴
backupとsnapshot→開発統合/本村HTTP反映→新契約の待ち通知による双方往復→main統合。既存Agent/Project停止削除、
旧入力再送、認証変更なし。旧wait履歴は上書きせず、この仕事の既存待ちは正式followupで解消・新通知意図を保存する。
失敗はDEPLOY-STATUS/正式askへ報告し、DB巻戻し/旧コード無条件接続をしない。復旧は互換を保つ修正で再レビューする。
