# 応答と仕事を分けたアイコン表示

訂正: 以下はPR224時点の記録です。active/submittedや会話ラベルだけでは実際の継続を示さず、青5件の意味検証が不足していました。現仕様と個別監査は[継続根拠の修正](../icon-continuation.md)を参照してください。

既存の形・状態名を維持し、表示属性だけで以下を区別する。

| 判定 | アイコン |
| --- | --- |
| 既存表示状態がbusy/running | 青、脈動 |
| idle/completed/reply_waitで未完了の担当仕事、秘書の継続案件、または自動返答待ちがある | 青、静止 |
| 上記の通常状態で仕事がない | グレー、静止 |

担当仕事は未終了依頼のactive/submittedノード（予定だけのノードを除く）。秘書は既存conversationWorkの継続案件を使う。replied/completed/withdrawn/human-closed/legacy-unrecordedは継続案件に数えない。過去の応答完了・未読フラグだけでは仕事の有無を決めない。

エラー、認証、接続不明、停止、削除等は従来の表示優先順位を維持。新しい「人間の入力待ち」状態やオレンジ色、アイコン形状は追加しない。状態名・パネルの未読強調・受付/再開制御は変更しない。reduced-motionでは脈動を抑止する。

対象はAgentサイドバー、見出し、村マップの既存人物アイコン。軽量map APIには表示用ongoingWork booleanのみを付加し、仕事グラフや本文を追加配信しない。保存状態・仕事判定自体は書き換えない。

## 検証

- 関連Nodeテスト19成功（仕事継続/終了/別担当/予定、秘書案件、警告優先、非破壊、軽量mapとの一致、既存状態/形状）。
- 新規ブラウザ3成功（dark/light/sepia、3パターン、見出し/サイドバー/軽量map、仕事完了による色遷移、形状一致、認証/不明、reduced-motion）。
- 既存関連ブラウザ6成功。HTTP fixture系2件はProject割当の409で表示検証前に失敗、後続1件未実施。変更前5c7f885でも同じ2失敗/1未実施を再現（baseline.log）。全体成功とは扱わない。
- typecheck、syntax check、build、diff check成功。
- 画像を実見して青静止/灰静止と既存形状を確認。脈動はcomputed animation-nameで検証。
- 隔離APIデータ/専用状態を使用し、実Agentに入力を送信していない。

[Agent画面](agents-light.png) / [村マップ](map-light.png)
