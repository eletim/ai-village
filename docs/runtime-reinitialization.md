# Runtime reinitialization for version migration

現在の更新入口は [upgrading.md](upgrading.md) です。以下の既存モードは停止確認と同一Agent交換を要求します。引継ぎなし移行は明示的な `force:true,freshStart:true` モードで、停止不明を残したまま管理権限を退役させ、新Agentから開始します。通常更新では実行しません。

A reset replaces runtime ownership, not business history. Project and Agent IDs/roles,
workshop/cwd registrations, conversations, work, inputs, failures and unknown evidence
remain. Files in user cwd are never touched. Old runtime mappings and Project workspace
bindings are archived in the operation; new Project owner generations create new
workspaces, with new per-Agent slots/contracts. Old empty resources are not deleted by
reset: cleanup requires separate ownership review.

```mermaid
stateDiagram-v2
  [*] --> held: prepare / current inventory + backup + dispatch fence
  held --> prepared: advance / all formal stops and same-Agent adoptions proven
  held --> blocked: failed/uncertain step or changed inventory
  blocked --> prepared: advance / inspect saved receipts and complete remaining steps
  blocked --> blocked: unresolved ownership or creation
  prepared --> released: explicit resume / ownership unchanged and no new pending work
```

Within advance, each member has durable stages `held → stopping → stopped → adopting
→ adopted`. `stopping` without confirmed stop evidence and `adopting` without a receipt
stay blocked. No timeout replays an external operation.

The same synchronous invariant is checked after asynchronous operations, before each
next stop/prepare/adoption, inside the owner-rotation and adoption save boundaries,
and before returning `prepared`. It compares the current Agent set and a detached
registration snapshot (including nested connection settings), open work, and new
pending/unknown execution. A change returns `blocked` with its reason. An in-flight
external operation cannot be undone: its stop proof or created workspace/slot/candidate
receipt is saved first. No subsequent effect or adoption commit is authorized by that
receipt alone. A created candidate stays recorded and fenced for inspection, not
silently retried. Normal Agent addition/settings changes are subject to the same checks.

The adoption implementation accepts an internal synchronous boundary check from reset;
this is not a new public flag or operation. Managed workspace creation records its
receipt before checking again, then checks before slot creation; slot receipts survive
a conflict before the final adoption commit. Whole-Project rotation validates all
bindings before changing any owner. Final `prepared` and release also recheck the
inventory. Recovery reuses saved preparation/stop/adoption evidence rather than
repeating an operation whose result is unknown.

Inventory lists all open requests, pending inbox, children, waits, undelivered outputs,
queued runs and unknown execution. There are exactly two business-scope policies:

- Default: any active/waiting/review/submitted work or pending execution rejects prepare
  with the remaining request/work/run IDs and reasons, before backup/fence/stop mutations.
- Explicit `force:true`: backup first, then atomically save the fence and withdraw open
  work with reason **再初期化で打ち切り**. Never-sent reservations are cancelled by the
  existing run transition. Inputs, failures, unknown facts and work history remain.
  Formal owned-process stop is still required. Force is not an ownership bypass.

There is no business handover, automatic continuation or automatic successor work.
New work arriving after inventory blocks advance/release and remains visible; the
operator must inspect it and explicitly dispose of it, not silently include it in a
previous force authorization. Release opens the new runtime only for subsequent new
requests. It does not replay old inputs.

Operation recovery concerns only interrupted reset steps. Same-operation advance
inspects saved stop/adoption receipts and never blindly repeats unknown external
creation. Historical unconfirmed runs remain unconfirmed. Only a force-reset member
with recorded old run IDs, withdrawn work, a stop receipt and confirmed process absence
may retain that unknown history while adopting a new slot. Missing ownership or lost
creation receipt remains blocked; use existing evidence inspection, not record edits.

The executor is the village HTTP process, not an Agent. An operator uses the normal
village CLI from an independent terminal, with the operation ID persisted on disk.
Default mode requires no open request. Explicit force mode records each open request as withdrawn before stopping owned runtimes, including secretary/leader.
If the coordinator stops, inspect the operation from that terminal and resume the
same operation. HTTP restart reloads the durable fence and operation. Never restore
an old DB over newly received inputs. Keep an online SQLite backup and code revision,
plus pre/post snapshots. Roll forward on failures with evidence; old code must not
connect blindly to a newer DB.

This implementation does not authorize production reset. Before production execution,
report the live inventory, target IDs, unknowns, protected resources, backup paths,
exact operator commands and recovery route to the human and wait for explicit consent.
The current task only authorizes isolated resets and deployment that preserves live Agents.

Fresh adoption prepares an unused runtime slot. `prepared` is not a provider session
acceptance claim; after explicit resume, new authorized input must demonstrate native
input/response before calling that Agent usable. Authentication or trust may remain
blocked and must not be bypassed.

## Operator commands and recovery

Use an independent human terminal with the same `VILLAGE_URL` as the target village:

1. `village runtime-reset plan` — save the full report and obtain human authorization
   for production. Resolve active execution evidence before changing anything.
2. `village runtime-reset prepare '{"operationId":"UNIQUE-ID","planHash":"FROM-PLAN","reason":"AUTHORIZED-SCOPE"}'`
   — rejects open work by default. Only explicitly authorized force adds `"force":true`;
   backup and inventory precede atomic withdrawal records and the dispatch fence.
   Operation IDs are 8–55 letters/digits/underscore/hyphen characters.
3. `village runtime-reset advance UNIQUE-ID` — inspect every returned stage. Stop on
   `blocked`, do not substitute a new operation ID. Recover from outside the Agents.
4. `village runtime-reset get UNIQUE-ID` — query after lost HTTP response/restart.
   A persisted stop/adoption receipt can be used by advance; an unknown creation
   cannot be repeated. Explicit normal stop may reconcile a failed stop after ownership
   inspection. An unknown candidate needs existing ownership/evidence investigation.
5. `village runtime-reset resume UNIQUE-ID` — only after all runtime adoptions are
   verified; opens only new work. Old work stays withdrawn; no old input is resent.
6. Use a new authorized input to verify each required Agent's native session and reply.
   Report blocked authentication/trust separately. The operation remains an audit trail.

Backup is under the target village state directory `runtime-reset/UNIQUE-ID/`.
The command registry/HTTP process survives Agent shutdown. Preserve this path and
operation ID outside the Agents. No reset command removes work files or external
workspace directories. Reset history participates in Project deletion safeguards.

## Compatible two-product rollout

Deploy reviewed PurpleMux first, then Village. PurpleMux validates the entire opaque
instruction text. Village validates its own single supported instruction block before
external preparation and sends the whole-text transport fingerprint where an existing
legacy ownership hash refers only to the block. Never rewrite saved hashes/slots/history.
Existing live sessions are not restarted by this change. An old caller attempting a
fresh block-only launch during the brief mixed-version window is rejected before launch;
inspect that rejection, never resend unknown input. Test/review the paired deployment.

Production full reset (including force) and dependent compatibility deletion require
separate human permission after inventory and recovery instructions are reported.
