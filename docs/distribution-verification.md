# 配布物の確認

観測は `.runtime/distribution-manifest.json` を読取るだけで、現在fileを期待値へ採用しない。
承認固定commit/treeをbuildした隔離環境で `node scripts/distribution-manifest.mjs COMMIT TREE OUTPUT` を実行し、反映時に整合backupとtree照合後、その出力を配置する。
manifestは配布artifactの説明であり業務状態ではない。server/scriptsの期待hashとdistのfile集合/hashを保持する。

起動時server hash、現在server file、承認server hash、承認staticと現在distを区別する。
staticだけの正規更新はserver hashを維持する必要がある。serverを変更した場合はHTTPサービスの通常更新が必要。
manifest不在/不正/取得不能は未確認。未知を現物から正常化しない。配備側はHTTP実応答とdistの照合も行う。
rollbackは以前の互換code/dist/manifestへ戻す。進行後の業務DBを古いbackupで上書きしない。
