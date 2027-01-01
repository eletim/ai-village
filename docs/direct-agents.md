# 工房とAgentの直接操作

最新仕様・検証は [ネイティブ実行イベントと3拠点画面](native-runtime-board.md) を参照。以下の過去検証記録は当時の実装についての記録です。

`/agents` は秘書を呼ばずに工房登録、Agent起動、指示、追加指示、状態・返答確認、終了を行う画面です。トップページにもリンクがあります。既存の秘書画面と旧job APIは互換性のため残しています。旧jobの「全体で1件」の制約は直接操作APIには適用されません。

## 起動

Node.js 22以上、SSH接続先のログインシェルから使えるPurpleMux/Codexが必要です。

```bash
npm ci
VILLAGE_OFFICE_URL=http://127.0.0.1:5173/agents npm run dev
```

利用URL: http://127.0.0.1:5173/agents

今回の村長PCには `ai-village-direct.service` をユーザーサービスとして設定しました。

```bash
systemctl --user start ai-village-direct.service
systemctl --user restart ai-village-direct.service
systemctl --user status ai-village-direct.service
journalctl --user -u ai-village-direct.service
```

サービスの配置は `~/.config/systemd/user/ai-village-direct.service`、作業ディレクトリは `/home/eletim/DevEnv/ai-village` です。同じ状態ディレクトリで別サーバーを同時起動しないでください。Linux abstract socketで二重監視を拒否します。サービスはユーザーセッション内で稼働し、ページを閉じても継続します。PC停止中は監視できません。

## ローカル工房

E-ryzen（村長PC）のローカルPurpleMuxとE-frontierのSSH接続を同じ画面で扱えます。接続方式と実機検証結果は [ローカル工房とSSH工房](local-workshop.md) を参照してください。

## データ・API

`VILLAGE_STATE_DIR`（既定 `.runtime`）の `direct.json` に工房、Agent、実行を別配列で保存します。工房は名前、SSH接続先、PurpleMuxブラウザURL、複数の作業場所を持ちます。作業場所は工房に存在する絶対パスを登録してください。Agent作成ごとに専用workspaceとcodex-cli tabを作成します。Agentは起動時の接続情報を保持し、工房を編集しても既存Agentを別ホストへ付け替えません。

| API | 内容 |
| --- | --- |
| GET `/api/direct` | 工房、Agent、実行履歴、通知状態 |
| POST `/api/direct/workshops` | `{name, connectionType: "local" または "ssh", sshHost, baseUrl, workplaces: ["/path"]}` |
| PUT `/api/direct/workshops/:id` | 工房の編集（同じ入力形式） |
| POST `/api/direct/agents` | `{workshopId, cwd, name, requestId, provider: "codex" または "claude", location: "workshop" または "mayor"}` |
| POST `/api/direct/agents/:id/runs` | `{instruction, requestId}` |
| POST `/api/direct/agents/:id/stop` | `{}`、対象Agentのみ終了 |

`requestId` は呼び出し側が発行する8〜100文字の英数字・underscore・hyphenの識別子です。通信結果不明の同一操作を照会するときは同じID・内容を使います。画面はUUIDを発行します。異なるAgentには並行送信できます。同じAgentには未確定の実行を重ねられません。将来の秘書もHTTP APIまたは `DirectAgents` サービスを呼べます。

既存の `WorkshopBridge.remote`（SSH、シェル引数quote、監査）、`VillageNotifier`（Notify CLI、通知履歴）、プロセス所有権確認を再利用しています。直接操作は旧bridgeの `job` には依存せず、hostとAgent IDを常に明示します。アクセス制限は既存HTTPサーバーのHost/Origin検査と認証設定を引き継ぎます。

## 復旧・完了判定

- JSONを一時ファイルへ書き、fsync、rename、ディレクトリfsyncで永続化します。書き込みとAgent単位の操作を直列化します。
- workspace/tab作成と指示送信の前に意図を保存します。作成・送信結果が不明でも自動再試行しません。Agent作成失敗時には保存済みworkspace IDとPurpleMux側の `AI村 direct <Agent UUID>` を確認してください。
- 送信前のネイティブ記録位置と送信確認を永続化し、入力イベントをnative turn IDに対応付けます。同じturnのランタイム終了イベントだけで応答完了を判定します。本文への識別子の付加・検査は行いません。
- Codexの作業場所の信頼確認画面は、PurpleMuxがidleと返しても送信をブロックします。PurpleMuxリンクから確認してください。
- SSH障害は接続不明として監視を継続します。応答完了、通信不明、終了、送信結果不明を区別します。中断は完了にしません。未確定の実行を解消できない場合は対象Agentを明示終了し、新しいAgentで進められます。
- 応答完了でも `achievement: unverified` です。返答を読み、人間が依頼の達成を判断します。成功をモデルで推測する処理はありません。
- 再起動時は既存tabの監視を再開し、指示は再送しません。完了後もAgentを保持します。
- 終了は保存済みtab ID・tmux session名を照合し、そのプロセス木をPIDと開始時刻で追跡して停止します。別プロセス群へ移った子プロセスも追跡します。同じ作業場所の別Agentを停止対象にしません。初期terminal tab、workspace、作業ファイルは保持します。

## Notify

2026-11-04追記: 送信先を `/ntfy` に変更し、Agent別のVPN通知リンクを追加しました。トークン入力・通知テストの最新手順は [Notify連携](notify-direct.md) を参照してください。以下の404は変更前の検証記録です。

既存の `notify send --title ... --message ... --click ...` を使用します。`~/.config/notify/config` または既存の `NOTIFY_CONFIG` / `NOTIFY_*` 設定をCLIが解決します。秘密情報をUIへ渡しません。`VILLAGE_OFFICE_URL` は `/office` または `/agents` のHTTP(S) URLを受け付けます。通知端末から開く場合は、その端末から到達可能な認証済み公開URLを指定してください。localhostは村長PCからのアクセス用です。

指示ごとの実行IDで通知を重複排除し、`notifications.jsonl` に送信前のclaimを保存します。送信途中でバックエンドが停止した場合も再送せず、配送結果不明の可能性を残します。厳密なexactly-once配送は保証しません。`sent`はNotifyサーバー受理であり、端末への配送・クリックの確認ではありません。通知失敗でも返答と完了状態は保存します。

## 2026-11-04 実環境検証

- main `3276b47` を新規cloneし、既存チェックアウトを上書きせず `feat/direct-workshop-agents` を作成。リポジトリおよび親ディレクトリに適用されるAGENTS.mdはありませんでした。
- E-frontier: PurpleMux 0.5.2、ログインシェルのCLIは `/home/eletim/.local/share/pnpm/bin/purplemux`。`help`、`api-guide`、workspace一覧、タブ状態、設定キー、待受ポートを確認。秘密値は出力していません。
- PurpleMux URL: `http://e-frontier.tail6bc726.ts.net:8022/`。HTTPアクセスは認証画面への307。リンクは `?workspace=...&tab=...`。ブラウザログイン後の操作は未確認。
- 画面からE-frontierを登録し、実Agentを起動して `DIRECT_FIRST_OK` を取得。同じAgentの追加指示で `DIRECT_SECOND_OK` を取得。
- 初回に新規ディレクトリの信頼確認を検出。専用の `/home/eletim/ai-village-direct-check` のみCodexの信頼対象に登録。初回の未確定Agentは明示終了し、再送しませんでした。
- 2つのAgentへ同時に `sleep 25` を含む指示を送信。全ブラウザページを閉じたまま村長バックエンドを再起動し、instanceIdが変わったことを確認。両方で `RECOVERY_0_OK` / `RECOVERY_1_OK` を取得。物理工房はE-frontierのみで検証、複数工房の分離は自動テストで確認。
- 復旧検証実行ID: `36c68895-db8c-477f-a428-0a234a47aaee` / `bcc8e51b-ffd4-4f7c-ba4c-f40bd999bfd2`。同じ実行を維持して完了し、自動再送なし。
- 検証用の片方をAPIで終了し、`remainingOwned: 0` を確認。他方の `bdeab87b-6247-4355-9b5c-3a17c1a3c955` は待機状態で保持。workspace `ws--ot58m` / tab `tab-h3Ikog` で追加指示可能です。無関係な既存Agent/workspaceは終了していません。
- 完了ごとにNotify CLIを呼び出したものの、既存設定 `NOTIFY_SERVER=https://eletim.jp` の送信先がHTTP 404、CLI終了コード22。実配送は未完了です。有効なNotify配信エンドポイントとtopic設定の確認・修正が必要です。トークンの有効性は404のため判定できていません。
- 実機の証跡は `.runtime/validation/`（スクリーンショット、ブラウザエラー一覧、復旧結果）、操作履歴は `.runtime/ssh-audit.jsonl`、通知結果は `.runtime/notifications.jsonl`。ランタイムデータはcommit対象外です。

自動検証: `npm run check`、`npm test`（103件）、`npm run build`。ブラウザ検証は `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome VILLAGE_TEST_PORT=5184 npm run test:ui`。登録・編集、入力保持、HTMLの文字列表示、モバイル幅も確認しています。既存画面を含むブラウザテストは19件成功、1件skip（既存の条件付きテスト）でした。

## 不要なAgentの個別削除

プロフィールの「Agentの管理」→「Agentの登録を削除」、または `agents delete AGENT_ID '{"operationId":"unique-delete-operation","revision":0}'` で、許可された対象を管理一覧から除外します。HTTPは `POST /api/direct/agents/AGENT_ID/delete`（同じJSON）です。未完了仕事・未配送結果・リーダー指定は先に正式に整理します。待機確認・タブ存在は登録整理の必須条件ではありません。

所有PID世代を保存済みの場合だけ、再利用を照合して停止を一度試みます。PID世代を確認できない、タブ不在、遠隔不通、停止失敗でも、`status:deleted` / `managementResult:retired` として登録を整理します。`stopResult.status`（confirmed/unconfirmed）と `residualCandidate` を別々に確認してください。登録削除は停止成功を意味しません。履歴・成果物・作業ファイルは保持し、旧Agentの操作権限と配送を拒否します。

応答不明なら `agents deletion AGENT_ID` または `GET /api/direct/agents/AGENT_ID/delete` で保存済みreceiptを読取確認し、自動再送しません。同一operationIdで記録を照合する場合、既に試みた停止は繰り返しません。過去版のpartialや停止中断も不明として記録し、停止再送なしで登録整理します。後日の残存停止は、保存PID世代・所有を確認した別の明示操作です。同じOS権限での直接ファイル/外部操作は管理フェンスだけでは隔離できません。[移行案内](upgrading.md) の残存実行の扱いに従ってください。

### 接続不能なAgentを秘書が登録解除する

対象が故障していても、停止や復帰を待つ必要はない。村長が削除を指示した対象を、秘書が次の手順で整理する。

1. `village agents unregister-plan AGENT_ID` で名前、Project、ID、revisionを照合する。接続先への問い合わせは行わない。
2. `canUnregister` が true なら、登録だけを外せる。通常削除が途中で止まった場合も使える。
3. 未完了の仕事やリーダー指定がある場合は、`impact` の内容を村長の指示と照合する。対象の仕事に従属する子仕事も打ち切る。秘書自身を削除する場合は、その会話から依頼した未完了の仕事も対象になる。範囲外の仕事まで巻き込む場合は実行前に判断を求める。
4. 下記のどちらか一方を使う。revisionとretirePlanHashには計画の値を、operationIdには今回専用のIDを使う。

```sh
# 登録だけを削除
village agents unregister AGENT_ID '{"operationId":"example-registration","revision":0}'
# 計画に含まれるリーダー指定の解除、仕事の打ち切り、登録削除をまとめて保存
village agents unregister AGENT_ID '{"operationId":"example-retirement","revision":0,"retirePlanHash":"計画に表示された値"}'
```

計画が変わった場合は対象を照合し直す。応答不明なら `village agents deletion AGENT_ID` で保存済みreceiptを読取確認し、自動再送しない。`village agents list` から対象が外れたことを確認し、解除した役割と打ち切った仕事を報告する。村の追跡を終えても接続先で処理が続く可能性がある。未送信分は取り消し、送信済みの仕事は停止未確認として扱う。履歴と成果物を残し、同じ入力を再送しない。

### 既存セッションで登録解除経路を見つける

停止失敗のerror/outcome.next、停止照合の拒否とoutcome.next、help、`agents instructions AGENT_ID` のregistrationGuidanceに同じ手順を表示します。現行契約5の既存会話セッションには次の通常入力の運用案内にも追加します。人間入力本文や保存済み履歴、起動契約hashは変更せず、案内だけの追加入力・再送・再初期化はしません。

人間が削除を指示し対象が一意なら、停止確認を待たず `agents unregister-plan` で照合できます。canUnregister=trueならoperationId/revisionによる登録解除、影響がある場合だけ許可範囲を照合してretirePlanHashを使用します。単なる停止指示は登録解除の許可ではありません。案内は自動削除や意味判定の仕組みではなく、秘書が指示と計画を照合するためのものです。人間の実機再試験は別途必要です。

旧契約3等の入力形式は維持します。旧セッションでもhelp・agents instructions・停止失敗案内は現在の実装から読めます。
