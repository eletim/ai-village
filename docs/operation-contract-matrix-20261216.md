# 操作契約検証表（26種類）

基準版 bed9097。修正は同じ送信者の有効な未送信継続予約のrevision更新のみ。本村未反映・秘書レビュー前。計画はMATRIX-PLAN.md/JSONとして実施前に保存。
全体Node:1173件、1172成功/0失敗/1既存skip。browser37成功。fixtureは実モデル成功と区別。

|番号・パターン|入力/前提|保証・失敗時保全|実結果|証拠|未検証/制限|
|---|---|---|---|---|---|
|1 通常order往復|専用Codexに新規計算依頼|保存受付とnative受付・結果配送を区別し依頼元が検算。不明受付を再送しない|確認：16273/16773ともremote Codex計算42→正式配送→local秘書検算。|roundtrip.json<br>../village-contract-matrix-fixed-20261216/roundtrip.json|Claude正常系は認証待ち|
|2 同work訂正|完了仕事へfollowup|同workの新入力だけ一度処理。前成果・訂正履歴保持|確認：16173訂正43、16773同workのA/B訂正44が正式返却。|../village-contract-remote-20261216/verification.json<br>../village-contract-matrix-fixed-20261216/followup-deliveries.json|旧不明入力の復旧は行わない|
|3 実行中後着|実行中の専用計算へ新入力|後着が失われず対応先が一意。現在入力・終端を偽装しない|確認：実Codexの待機中後着を同turnで受付、最新条件43を回答。手動steerTarget指定は400、拒否後正規形式に訂正。|late-base.json<br>late-plus.json<br>late-plus-corrected.json<br>late-before-supplement.json<br>late-after.json|任意タイミング網羅ではない|
|4 未送信複数入力順序|prepare保留中に異なる訂正2件|正式順序と各入力の対応が一意。未送信保持・重複run禁止|不備再現→修正確認：2件目補足のrevision更新が有効な未送信予約を失効。修正前dispatch-blocked、回帰で再現。修正後A→Bを各別の正式runで一度配送。|multi-after-adopt.json<br>multiple-before.log<br>multiple-protections.log<br>../village-contract-matrix-fixed-20261216/followup-deliveries.json|同じ送信者/同じ有効予約だけ更新。異なる後着権限は従来どおり拒否|
|5 同一操作重複防止|同一operation/request receiptを再照合|副作用と配送は一度。保存済receiptを返す|fixture確認：重複operationは同receipt、副作用/入力増加なし。補足重複も1件。|node-final.log<br>tests/operations.test.js<br>tests/operation-results.test.js<br>tests/conversation-followup.test.js|実機への意図的同操作再送は行わない|
|6 不正引数・不在対象|余分引数/不存在ID|理由付き400/404 exit1。登録/外部変更なし|実CLI/fixture確認：400 usage、404不存在、exit1。実機会話steerTarget指定も理由付き400、保存前拒否。|../village-secretary-contract-review-20261216/cli-errors.json<br>late-plus.json<br>node-final.log|拒否後訂正を不明再送と混同しない|
|7 他Project/他Agent権限|別担当/Projectへの操作|理由付き拒否。入力保存・配送なし|fixture/HTTP確認：他担当/宛先権限/人間専用API偽装を拒否。PC/mobile/HTTPSでAPI403。|browser-final.log<br>tests/browser/access-boundaries.spec.js<br>node-final.log|実業務Projectへの誤入力は注入しない|
|8 古いrevision|変更前revisionで更新/採用|競合409。新しい状態を上書きしない|実CLI既存/fixture確認：stale revision409、採用candidateの新規割当なし。|../village-operation-contracts-20261216/live-invalid.json<br>node-final.log|fixtureの競合を実機競合成功としない|
|9 prepareの意味|稼働Agentをprepare|prepared/completedfalse、配送保留。交換成功にしない|実機確認：prepared/completedfalseで保存保留。A/B保存後もsendAttemptedfalse。|multi-prepare.json<br>multi-before-exchange.json<br>../village-contract-matrix-fixed-20261216/held.json|prepareだけでは復旧完了でない|
|10 未停止adopt|生存所有processのまま採用|停止確認不足拒否。candidateを勝手に作らない|実CLI既存/fixture確認：未停止採用409。所有停止証拠がない段階は作成しない。|../village-operation-contracts-20261216/live-invalid.json<br>node-final.log|意図的生存process競合はfixture|
|11 stop所有不在|専用Agent正式stop|tab不在とremainingOwned0。業務成功にはしない・所有不明は失敗|実機確認：正式stop remainingOwned0。初期shellも正式stop可。|multi-stop.json<br>cleanup-local-stop.json<br>../village-contract-matrix-fixed-20261216/stop.json|停止を仕事成功としない|
|12 queued保持交換|prepared→queued→stop→adopt|同run一度配送、新session契約一致。取消/再作成なし|実機確認：16173、16773とも既存queued ID保持、交換後native input各1。16773 Bは後続入力runへ正式順次配送。|../village-contract-remote-20261216/verification.json<br>../village-contract-matrix-fixed-20261216/verification.json|最初のqueuedに全入力を配送したとは主張しない|
|13 契約不一致|ID/slot/generation/hashをfixtureで不一致|配送前拒否。不一致履歴・未送信保持|fixture確認：ID/slot/世代/hash境界の不一致で配送拒否。|node-final.log<br>tests/contract-identity.test.js<br>tests/continuation-native-boundary.test.js|実機契約を書き換える注入なし|
|14 採用境界競合|外部準備後/保存前の登録・停止証拠変更|再照合し採用拒否。candidate保持・外部再作成なし|fixture確認：外部準備後/保存直前の登録・candidate・停止証拠変更を拒否、候補保持。|node-final.log<br>tests/runtime-connection-identity.test.js<br>tests/adopted-fresh-dispatch.test.js|実機任意競合の網羅なし|
|15 外部効果後応答喪失|candidate作成後保存/応答失敗|unknownと保存IDが返る。一回性とcandidate保全|fixture確認：応答喪失/保存失敗はunknown候補保持、同operation再照合で追加作成なし。|node-final.log<br>tests/stopped-runtime-adoption.test.js<br>tests/adopted-fresh-dispatch.test.js|実機ネットワーク故障注入なし|
|16 受付不明再送禁止|dispatch済みnative input不明|sent/acceptedの不明を区別。再送/成功化禁止|fixture+保全確認：dispatch/transport ack/native inputを区別。不明2件の履歴・WSは保全。|node-final.log<br>../village-contract-remote-20261216/RETENTION.txt|不明受付の実復旧は未実施|
|17 後発失敗の認識|専用Agent失敗→正式依頼元通知|理由と受付事実を実Agentが読む。旧入力再送なし|実Agent確認：修正前境界失敗が正式attention配送され、秘書が未送信/未受付を認識。Claude auth失敗も別途実通知。|multi-after-adopt.json<br>../village-contract-remote-20261216/real-failure-delivery.json|Claudeの失敗通知は正常往復の代用でない|
|18 子結果待ち提出|子未終端でfinish|待機中の提出拒否。子/予約を勝手に完了しない|実Agent+fixture確認：B正式配送前のfinishが拒否、担当と依頼元が未完了を認識。子待ち拒否はfixture。|../village-contract-matrix-fixed-20261216/followup-deliveries.json<br>node-final.log<br>tests/child-continuation.test.js|Bは引継ぎ読取で先に検算したが正式受付とは扱われなかった|
|19 報告だけretry|成果確定後報告失敗|報告だけ新実行。子作業は再実行しない|fixture/HTTP確認：報告だけretryは子仕事を再実行せず保存成果を配送。|node-final.log<br>tests/request-composition.test.js<br>tests/requests-http.test.js|任意実モデル報告障害は注入しない|
|20 再起動再接続|専用server再起動後同state読取|同入力の二重配送なし。未確認状態を維持|実機+fixture確認：隔離村16273再起動前後runModel/requestGraph完全一致、queued保持。fixtureで不明送信後の再起動も再送なし。|multi-before-exchange.json<br>after-restart.json<br>restart-once.json<br>node-final.log|本村再起動はレビュー前に実施しない|
|21 破損隔離|1graph破損+正常仕事|正常配送継続・隔離理由可視。破損を成功化しない|fixture確認：隔離破損graphを通常配送/診断から分離し正常件の進行を維持。|node-final.log<br>tests/request-integrity.test.js<br>tests/diagnostic-handover.test.js|実stateを意図的に破損しない|
|22 Project削除成功|所有確定した専用資源を正式削除|削除記録と両host資源不在。専用資源のみ|実機確認：16273/16773専用Project正式削除、両hostWS不在、過去runModel保持。|delete-confirmed.json<br>after-cleanup.json<br>../village-contract-matrix-fixed-20261216/delete.json<br>cleanup-verification.json|旧15873不明2件のProjectは対象外|
|23 削除部分失敗|未確認run/外部削除失敗|partial理由/残存対象可視。未確認を保持・強制削除しない|実機+fixture確認：旧15873未知受付によりpartial保護。16273誤った起動前失敗取消は409、正式stop後同削除operationで完了。|delete.json<br>delete-confirmed.json<br>../village-operation-contracts-20261216/live-delete.json<br>node-final.log|旧15873残存を削除済みに数えない|
|24 通知既読revision|新通知後古いrevision既読|競合拒否し新通知未読。通知OFFで外部送信なし|HTTP/browser確認：古い既読revision409、新通知未読維持。通知OFF。|browser-final.log<br>node-final.log<br>tests/browser/secretary-completion-http.spec.js|外部通知CLIは既存1skip、実通知成功を主張しない|
|25 UI色の意味|実行/継続/古い履歴のみ|青脈動/青静止/灰静止一致。保存状態を書き換えない|browser/fixture確認：実行青脈動/継続青静止/履歴のみ灰を判定。保存状態の変更なし。|browser-final.log<br>tests/browser/icon-activity.spec.js<br>node-final.log|反映後本村画面再検証はレビュー後|
|26 local/remote契約分離|異なるhostのCodexを起動交換|登録ID/session/cwd/endpoint一致。共有設定・別Agent契約混入なし|実機+fixture確認：local秘書/remote担当の登録Agent ID、契約5、session/接続/cwdを照合。|../village-contract-matrix-fixed-20261216/local-contract.json<br>../village-contract-matrix-fixed-20261216/remote-contract.json<br>node-final.log|Claude契約正常往復は認証待ち|
