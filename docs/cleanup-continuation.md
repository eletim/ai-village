# 登録解除後の停止・残存掃除を同じ依頼で続ける

人間が管理終了だけを指示した場合、外部停止・掃除は行いません。停止と残存掃除まで同じ依頼で明示許可済みなら追加依頼を要求せず、許可範囲と所有を照合して次へ進みます。曖昧な「全部掃除」をcleanup --forceの許可と推定しません。

1. 既存unregister-plan→unregisterで管理終了。これは停止証明ではありません。
2. `agents cleanup-plan AGENT_ID [--force]`。assessment.inventoryに保存所有に対応するプロセス/作業・中継・専用起動セッション/表示の一覧、assessment.nextに次操作を返します。
3. `session remains` は表示除去だけでセッションが終了しないことを示します。同じcleanupを繰り返さず、nextがstop-if-authorizedで停止許可済みなら削除後も `agents stop AGENT_ID` が使用可能です。既存の所有/世代照合はそのまま維持します。
4. 停止受付/応答不明なら `agents stop-status AGENT_ID` の保存観測とcleanup-planの実状態を照会。stop-statusは現在不在や未送信を証明しません。不明を停止成功とせず、停止の盲目的再送は禁止です。
5. 新しいcleanup-planに一致する `agents cleanup AGENT_ID JSON {operationId,planVersion,planHash} [--force]`。forceは明示許可と同一force計画が必要です。
6. 結果受領は全対象不在の証明ではありません。再度cleanup-planし、assessment.allAbsent=trueと各項目のabsentを照合して終了します。

cleanup応答不明はcleanup-receiptを照会。同operationId/内容のcleanup再照会は、既存処理どおりpeer receiptを読むだけで外部掃除は再送しません。receivedで残存なら新計画へ進みます。

空計画、API/OS観測不能、共有/所有不一致、PID/boot/slot/launch/tab世代違い、未回収Zは全対象不在にしません。記録不足や対応API不足はresolve-evidenceとして理由を返します。現在の実装ではPurpleMuxのtmux socket purpleで接続先の保存セッション名だけを読取照合します。socketに接続できない場合は不明であり、不在扱いしません。対象不明をcwd/名前/親子から拡張しません。

全対象不在はその読取時点の保存対象に関する観測です。外部全プロセスの不存在や将来の再出現を保証しません。常駐掃除、無限リトライ、勝手な停止/forceはありません。cleanup-planは読取のみで停止/掃除を開始しません。
