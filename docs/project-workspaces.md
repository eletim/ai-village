# Project workspace lifecycle

New Project creation from the public API, CLI and UI requests a physical PurpleMux workspace. `workspaceMode: "legacy"` is an explicit compatibility option for automation using the old dedicated-agent model; existing records are never implicitly migrated. The internal `putProject` helper preserves legacy callers unless they request the new mode. The UI always requests the new mode.

A Project owns one binding per stable PurpleMux endpoint identity, not per workshop alias. The first binding uses the configured local workshop; additional endpoints are allocated on first Agent creation. Unsupported/offline endpoints leave a visible preparation error, never silently create legacy resources. Current managed launch capability is Linux Codex without a custom launchProfile. Claude/profile launches are explicitly rejected before creating an Agent.

A slot binds Agent + immutable generation, cwd, startup contract hash, shell identity and initial-launch receipt. Agent stop closes only the owned process tree and its recorded unused shell; ordinary turn completion leaves the tab open. `adopt-runtime` retains the same workspace, archives the old generation and prepares a new slot. Existing work/reply contracts and native history are preserved. The new contract does not edit a running session.

Project/Agent rename synchronizes managed workspace/tab names without changing identity. Sync errors are retained as `workspaceBindings[].nameError` / `nameSyncError`. Moving an Agent into/out of managed Projects is rejected until a separately approved stopped-generation migration is available. This prevents a metadata-only transfer from misrepresenting ownership; live cross-workspace movement is not implemented.

Deletion persists the existing Project deletion operation before external effects. Unconfirmed/sent-without-native-input executions block destruction. All endpoint fences must succeed before stopping any member. Manual or runtime tabs outside the recorded owned resources block final workspace deletion. Each endpoint is verified independently; one unavailable endpoint keeps the Project visible as partial. Successful endpoints are not recreated or deleted again. Repeated deletion requests first read the binding; the server's recorded intent, resource identities, process absence and atomic if-empty check determine whether forward recovery is possible. Unknown creation/launch is query-only, never automatically replayed.

Deleted Project/Agent records and native histories are retained. PurpleMux retains binding and deletion snapshots outside workspace layout. Code, Git and cwd contents are never removed. A missing tab alone does not prove process termination. Missing ownership evidence fails closed. A process crash leaving a lock requires manual read-only reconciliation; there is no timeout takeover.

## Verification and operation

Tests: `node --test tests/project-workspaces.test.js tests/project-deletion.test.js tests/runtime-handover-preflight.test.js`. The new unit tests cover lost create receipt without replay, per-agent slots/cwd, multiple endpoints with partial failure and endpoint replacement refusal. Existing deletion tests cover version conflicts, failed process verification, restart/retry, dispatch fences and immutable history.

The isolated live test (2026-12-11) exercised `DirectAgents` with the real PurpleMux CLI/API and native Codex: two READY responses, same-workspace stop/adopt/continuation returning EXCHANGED, another Agent retained, then Project deletion confirmed workspace absent. Evidence and the test corrections are in `/tmp/pw-live-evidence`. This is local Linux evidence; remote transport failure has fixture coverage, not a live remote acceptance run.

Deploy the PurpleMux API+CLI before enabling new managed Projects. Back up SQLite using its online backup API and preserve filesystem state, native indexes and PurpleMux layout/ownership. Restart only the HTTP backend after confirming native processes live outside its termination scope. Never restart tmux or stop Agents as deployment steps. Rollback new feature code only after checking for managed bindings: an older backend cannot safely manage them; keep managed Projects fenced until restored. Do not restore stale state over current native effects.

## Existing workspace migration (dry-run only)

Latest inventory: `/tmp/village-project-workspace-evidence/migration-dry-run.json`. No existing workspace was renamed, moved, stopped or deleted. Workspace names do not establish ownership. Unattributed/mixed/manual resources remain on hold.

For each Project, review current and archived Agent references against actual tabs and PID generations. Select target endpoint workspace, list every Agent requiring interruption and preserve its handover/unfinished work. Migration needs separate authorization. Use stop + generation exchange, not live tab movement; preserve the old workspace as a legacy binding until every recorded process is absent and all manual resources are resolved. Recovery is forward reconciliation, not restoring old metadata to claim a killed session is alive. A bulk apply command is intentionally not supplied.
