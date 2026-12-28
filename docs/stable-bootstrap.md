# 起動契約とセッションの更新

起動済みモデルの固定指示は、ファイルやコードの更新だけでは置き換わりません。通常更新はセッションを保持し、起動契約が不一致なら未送信の同じrunを保留します。

現行の案内は [更新・明示的な新規開始](upgrading.md) と [セッション交換の事前診断](runtime-handover-preflight.md) です。

- 引継ぎなしで始める場合：明示的 `runtime-reset prepare` の `force:true,freshStart:true`。旧Agent管理権限を退役させ、新しいAgentを作成します。停止不明は残存候補として保持します。
- 同じAgentを継続する場合：診断、prepare-runtime、正式停止確認、同じAgentへのadopt-runtime `{operationId,revision,handover}`。未送信の同じrunを保持します。履歴保全オプションと阻害条件を現行helpで確認してください。
- `replacementAgentId` / `replacementRevision` を指定する別Agentドナー方式は廃止され、現行APIは400で拒否します。新しいドナーを作らないでください。
- 既存の旧契約仕事は保存された契約を維持します。最新契約は [work-state-contract.md](work-state-contract.md) が正本です。

以前この文書にあったcontract 2導入時のドナー操作・旧互換処理・性能測定はGit履歴に残っています。現在の操作手順としては使用しません。過去の実機測定は [stable-bootstrap-live.md](stable-bootstrap-live.md) の実施時点の記録です。
