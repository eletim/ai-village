# アイコンの継続根拠の修正

2026-12-14 12:09:28 UTCの本村をGETのみのブラウザーで確認。青5件のうち3件が誤表示。新規入力送信や古い業務の再開は行っていない。

| Agent | 記録と判断 |
| --- | --- |
| 秘書(blokus) | 古い案件のgeneric pending。現在run/予約なし。灰が正しい |
| 工房(blokus) | activeだがprogress-stalled。最新run aadd4c77は10:07:09 UTC正常終端、回答内容は契約不一致により再開不可。予約はconsumed。灰が正しい |
| 工房(VTuber) | activeだがprogress-stalled。b09fec37は09:47:25 UTC移行確認の応答のみ。過去finishの409/未確認履歴を保持。灰が正しい |
| 村リーダー | 本修正run 7e93413fがrunning。青脈動が正しい |
| 村秘書 | 本修正のリーダー結果待ちなので現在は青静止が正しい。古い12月11日のquestionは根拠から除外 |

その他3名は灰。色は達成・成功・履歴の整理済みを示さない。旧失敗/受付不明を成功化していない。

## 表示だけの判定

`server/icon-activity.mjs`が既存projectStateのrun、waiting、現在のpurpose leaf、会話所有関係を読む。利用可能な現役Agentのqueued/running、正常終端後の有効なself-resume/input-pending/result-delivery、実際に継続する子のdependenciesを根拠とする。終端だけ、active/submittedだけ、汎用pending/question、消費済み予約、失敗/受付不明/レビュー保留は根拠にしない。秘書は現在の会話案件の根の継続根拠を見る。

全量・workspace・軽量mapには同じongoingWork派生値を渡す。クライアントは仕事ラベルから再推測しない。busy/running青脈動、通常状態で継続あり青静止、それ以外灰静止。形・状態名・警告優先・受付・自動再開・保存状態は変更なし。

## 検証

- アイコン/状態/軽量投影23件、報告投影/予約/reply-wait等57件の実行が成功（5件は重複）。
- ブラウザー9件成功: 3テーマ、狭幅map、sidebar/header/map一致、灰への遷移、認証/異常表示、形状、reduced motion。
- 既存board-reviewのquiet selectionは枠色期待greenに対してgrayで失敗。変更前PR224のworktreeでも同じ箇所で再現。全体テスト成功とは扱わない。
- 前回記録のHTTP fixture Project割当409は今回再検証していない。履歴を保持。
- 初回Node実行のvendor未生成はbuild後に再実行して解消。旧replyWait fixtureの2失敗は新API派生値に更新し成功。
- 本村の実画面・派生値・セッション比較の証拠は私有 `/tmp/village-icon-continuation-20261214/`。元業務の本文はリポジトリに転記しない。
