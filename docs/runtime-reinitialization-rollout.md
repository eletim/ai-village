# Paired rollout and recovery review

現在の更新入口は [upgrading.md](upgrading.md) です。以下の既存モードは停止確認と同一Agent交換を要求します。引継ぎなし移行は明示的な `force:true,freshStart:true` モードで、停止不明を残したまま管理権限を退役させ、新Agentから開始します。通常更新では実行しません。

This document authorizes no operation. Follow the explicit task and human approvals.

## Baselines and boundaries

Village deployment baseline is integration `4d1020268c315f6530b9fc1be027115c533a9b27`,
remote main `912cde99dfe86e0aa84c8a630b61c584730ce342` (same tree).
PurpleMux deployment baseline is integration
`15d4eee2870ba2d5de3a571d55c6c2ec3cdd8520`; main is
`f054b1bea269937849cf0e35c681f5ad340ef644`. Its prior deployed PR125–128 changes are
not part of this new patch. They affect nine files (canonical built CLI/server route,
workspace endpoint guard and packaged Claude executable detection). Do not silently
include those commits in the new main merge; compare/cherry-pick the reviewed new
patch onto main or explicitly resolve the dependency scope during review. Report any
remaining main/runtime difference honestly. Preserve current main-side changes.

## Before deployment

1. Secretary reviews both fixed PR heads, the supplemented force/default behavior,
   evidence and limits. No deployment or main merge before review acceptance.
2. Re-read latest remote heads, dirty trees, runtime build fingerprint, health, Agent
   contract/session/ownership, Projects, work/run models and unknown histories. Save
   snapshots and operation status under the shared evidence directory.
3. Online-backup Village SQLite (including WAL-consistent state), archive both exact
   code/build revisions and relevant private configuration with restrictive permissions.
   Do not print credentials. Save service start commands, fingerprints and restore gates.
4. Update `DEPLOY-STATUS.txt` before each step with stage, target, receipt, evidence path
   and next safe inspection. Secretary can read it if formal delivery is interrupted.

## Compatible deployment, not reset

Deploy only reviewed changes, PurpleMux first then Village, using their existing service
entry points. Preserve authentication and existing tmux/provider sessions; do not invoke
`runtime-reset`, Agent stop/delete, Project removal or history migration. Check whether
remote endpoints need the same version before declaring both-host compatibility.

Verify actual running build/health, existing UI work states, session/contracts and unknown
histories against snapshots. Use this same work's normal waiting/report delivery, then
secretary followup, to verify both actual native acceptance/response/formal delivery.
Do not substitute HTTP health or saved acceptance for that exchange. Unknown sends are
never retried. If notification fails, record the stopped stage and use the existing
formal ask/report route with an explicit failure statement.

After acceptance, merge only authorized reviewed patches into each main and confirm
remote containment and runtime tree differences. No unnecessary restart if trees match.

## Recovery

On deployment failure, preserve the current DB, newly received inputs and saved operation
receipts. Stop further deployment, not the existing Agents. Inspect service health/logs,
code fingerprint and contract compatibility before deciding a roll-forward repair.
Never point old code at a changed DB or restore the old DB over newer inputs unconditionally.
A failed reset is resumed only from the independent operator terminal and the same saved
operation; unknown external creation requires evidence inspection, not another create.
See [runtime-reinitialization.md](runtime-reinitialization.md) for commands.

Production reset (including force) remains **human report/permission pending**. Report the
full remaining request list and reasons, fixed target IDs, protected resources, backups,
operator/recovery route and [compatibility removal gates](runtime-compatibility-removal.md).
No dependent compatibility removal is implemented in this change.
