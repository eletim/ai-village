# 更新と、引継ぎなしで新しく始める移行

通常更新はAgent・セッション・履歴を消しません。**引継ぎなし移行は管理者が明示的に選ぶ別操作**です。未完了仕事を打切り、旧Agent/Workspaceの管理権限を退役させます。停止結果が不明でも管理整理は進められますが、停止成功にはしません。旧仕事を再配送せず、新Agentと新Workspaceから開始します。登録済みProject・方針・作業場所は利用できます。旧Agent IDへの入力は拒否されます。

## 対応する取得先と配備

- Village: `https://github.com/eletim/ai-village` の `integration/event-driven-requests`。`runtime-reset prepare` のhelpに `freshStart` がある版を使用。
- PurpleMux: `https://github.com/eletim/purplemux` の `integration/project-workspaces-20261211`。CLIに `management-migration`、backendに `/api/cli/management-migration` がある版を両方使用。
- この機能を含むPR/commitを各環境の配備記録に固定してください。mainやnpmの `purplemux`、`subicura/purplemux` に機能が入っているとは仮定しません。package versionだけでは区別できません。
- VillageはNode 22.23.2以上の22系。managed runtimeはLinuxのCodex/Claude。フック信頼機能はCodex app-serverのhooks/config APIを必要とします。旧CLIの全版を保証していません。各遠隔ホストでCLI/backendの能力を確認します。

最初にこの操作を持つ互換版を**通常更新として**配備します。PurpleMux API/CLIを各ホストで先行し、Villageを後に更新します。ビルドと実行版を照合してください。コード配備だけでは移行操作は走りません。更新先がさらに先の版なら、以下の管理整理後にその版へ進めます。

## 事前確認とバックアップ

1. 新規投入を控えるメンテナンス時間を決めます。対象は村の現役Agent全体、PurpleMux操作はそのホストの現役Workspace全体です。共有PurpleMuxでは村以外のWorkspaceも対象になるため、計画を必ず確認し、許可されていなければ実行しません。遠隔ホストも個別に対象を確認します。
2. repository/commit、ビルド、Node/provider CLI、起動コマンド/サービス停止単位、状態ディレクトリ、Project/Agent、未完了・受付不明・待ち、遠隔接続先を記録します。サービス停止がtmuxやAgentも停止する設定か確認します。
3. [SQLite保存と復旧](request-storage.md) に従い状態全体をバックアップします。稼働中DBはSQLite backup機構を使い、DB単体の単純コピーを避けます。添付、設定、通知、コード/ビルド、PurpleMux設定/管理情報、native履歴も保存し、アクセス権を保ちます。自動生成のbefore.sqlite/移行receiptはこの全体バックアップの代わりではありません。
4. 実サービスへ接続できない隔離コピーで対象版の移行を検証します。認証、通知、SSH、provider実行をモック/隔離します。portや環境変数だけ変更した実データコピーで起動しないでください。

## 明示的な移行手順

以下は利用者が別途実行する手順です。コード配備の指示だけでは実施しません。Agent内ではなく独立した管理端末から行います。`village` は利用環境の正式CLIを指し、個人パスや本村IDを転記しません。

1. `village runtime-reset plan` を保存し、対象・未処理入力・仕事・停止先を確認します。
2. 新しい一意のoperationIdと取得したplanHashで実行します。
   ```text
   village runtime-reset prepare '{"operationId":"YOUR-UNIQUE-OPERATION","planHash":"FROM-PLAN","reason":"承認済みの引継ぎなし移行","force":true,"freshStart":true}'
   ```
   SQLite整合バックアップとinventoryを保存してから、未完了仕事を打切り、未送信入力を取消し、旧Agentの操作権限を退役させます。原入力・受付不明・履歴は保持します。`force` だけの従来モードとは別です。
3. `village runtime-reset advance YOUR-UNIQUE-OPERATION`。各旧runtimeの正式停止を一度試し、確認済み/不明を記録します。不通・停止失敗でも旧管理情報を保管し、Project所有世代/Workspace bindingを更新、旧リーダー指定を解除します。新Agentを自動起動しません。
4. `village runtime-reset get YOUR-UNIQUE-OPERATION` で `managementResult: retired`、各 `stopAttempt` と `residualCandidate` を保存します。`prepared` なら `village runtime-reset resume YOUR-UNIQUE-OPERATION` で新規開始のための保留を解消します。旧Agent/仕事の復帰や再送はしません。
5. 各PurpleMuxホストで `purplemux management-migration plan` を保存し、**全対象Workspace**を確認します。次に `purplemux management-migration apply '{"operationId":"YOUR-PMUX-OPERATION","planHash":"FROM-PMUX-PLAN","reason":"承認済みの新規開始"}'` を実行します。世代・所有を確認できるsessionだけ停止を試みます。管理snapshotと退役記録を保存し、旧Workspaceは一覧・起動時自動再開・旧IDへの操作から除外します。作業ディレクトリ、native履歴、layout、managed bindingファイルを削除しません。
6. `purplemux management-migration get YOUR-PMUX-OPERATION` で結果を取得します。`retired` は管理整理完了であり全プロセス停止ではありません。`group-stop-confirmed` も切り離された子の終了を証明しません。全sessionについて残存候補欄を確認します。不通の遠隔ホストは「PurpleMux側未実施」のまま記録し、復旧後にそのホストで実施します。村側の管理整理完了と混同しません。
7. 必要なら最終更新先を配備し、通常のProject/Agent作成で新しいID・セッションを作成します。旧履歴にある元依頼を自動転送せず、新しい正式入力で開始します。管理者が許可した新規確認入力で受付・実行・配送を確認し、旧runが再送されないこと、旧IDへの書込が拒否されることを確認します。

応答が不明なら同じ送信を繰り返さず、まずgetでreceiptを読みます。receiptの進行再開に同じoperationIdを使う場合も、保存された `attempting` は「不明」にして停止を再送しません。plan変更、保存失敗、新規入力混入、quarantineは停止条件です。新IDを発行して未知の旧操作を迂回しないでください。残存プロセスへの後日の停止は、PID世代/所有を確認した別の明示操作です。

## 残存実行と復旧の限界

旧runは退役Agentの権限境界で拒否し、旧Workspaceは退役IDでフェンスします。旧hookは無視し、旧管理情報を新しいIDへ結び直しません。**同じOSユーザーが任意ファイルや共有管理資格情報に直接アクセスできる場合、この管理フェンスはOSサンドボックスではありません。** 残存実行が作業ファイル・外部サービスへ直接作用できる環境では、新しい仕事と共有させず、別ユーザー/隔離した新作業場所で開始するか、残存停止確認まで業務開始を保留してください。認証情報の削除・自動ローテーション・作業ファイル削除は本機能では行いません。

管理整理後に旧版へコードだけ戻すと退役フェンスを理解しない場合があります。旧プロセスが残る間はその巻戻しを行わず、対応版での前進復旧を優先します。全体復元は新しい入力・送達・外部効果も保存してから、整合するコード/DB/設定を隔離環境で照合します。before.sqliteや古いJSONの無条件上書きはしません。

## 検証範囲

隔離fixtureで停止失敗、不通相当、旧実行/旧操作権限、再実行、停止中断、履歴保全を検証します。実ホスト全停止や実移行、全provider/OS/SSH構成の完走保証ではありません。既存セッションを保つ通常更新・同一Agent交換が必要なら [事前診断](runtime-handover-preflight.md) を使用します。引継ぎなし移行に旧ドナーAgent方式を使わないでください。
