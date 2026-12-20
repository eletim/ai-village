# Reinitialization validation boundaries

- PurpleMux accepts opaque plain text; complete-body mismatch refuses both managed
  prepare and initial launch before runtime creation. Village owns single supported
  instruction-block validation before workspace/slot creation. Optional full-body
  transport fingerprint is immutable launch identity; old stored contract hashes stay.
- Isolated actual PurpleMux uses a separate store and tmux socket; test-only path shim
  does not change HOME or production credentials. Dedicated generated hooks were
  inspected and their path resolved to the isolated port/token; normal UI confirmation
  was used for only these hooks. No broad trust or sandbox bypass was configured.
- First isolated attempt chose no hooks. The CLI replied but formal session correlation
  stayed unobserved. Those inputs/resources remain preserved, not retried or declared
  formally accepted. A fresh test village and new inputs were used afterward.
- Earlier actual Codex test (before the later force/default policy supplement): dedicated secretary and worker, native normal replies
  before reset; backup/fence; two new never-sent inputs retained; formal stop with
  process evidence; new workspace owner/slots; same Agent IDs and role; HTTP restart
  retaining fence; explicit resume; each same queued ID receives exactly one native
  input/normal terminal in a different session. Old requests/run models and workshop
  registrations unchanged. Four real runs, not simulated provider responses. The preserved-queue continuation is now withdrawn from the product design; this older evidence is not acceptance of the final policy.
- Fixtures cover active/unknown refusal, stale inventory, stop uncertainty, adoption
  lost reply versus missing receipt, explicit release, quarantine and legacy listing.
  Actual provider crashes and remote/Claude reset are not tested by local Codex.
- Online inventory of production is read-only. No production reset, Agent stop/delete,
  old-input replay or old-hash overwrite occurred. Reset keeps archived workspaces;
  cleanup needs separate ownership review and Project deletion refuses retained ones.

Evidence: `/tmp/village-reinit-20261221`. Read-only real verification:
`python3 /tmp/village-reinit-20261221/real2/verify-real.py`.
Never rerun scripts named setup/send/reset/resume/generic/mismatch: their operation
attempt files are one-time records. Keep first failures and captures.

Initial failures retained: Turbopack rejected external dependency symlink; webpack
alternative failed at existing login page `self` reference; standard build used local
copied dependencies. Stop fixture used wrong intent shape, corrected without weakening
production predicate. Production legacy inventory exposed missing inbox handling;
legacy rows now remain listed and quarantined history blocks execution. Wrong-directory
typecheck invocation is recorded separately from corrected validation.

The later human supplement removes business continuation: default rejects open work;
force records withdrawal, preserves unknowns and never replays old input. Final force
acceptance and current totals are recorded separately in REVIEW.txt; the earlier real
queue-continuation experiment remains historical evidence, not the final specification.

## Final supplemented acceptance evidence

| Case | Evidence / result | Boundary |
| --- | --- | --- |
| Opaque text with no Village tags | `generic-native-verification.json`: one native input/final/normal terminal | Real local Codex, direct PurpleMux |
| Wrong full-body fingerprint | `bad-prepare.txt`, `mismatch-status.txt`: refused before launch | Real isolated PurpleMux |
| Unsupported Village format | `format-reject-final.json`: explicit reason, zero Agent registrations, workspace list unchanged after Project setup | Real backend; controlled generator fault |
| Default with a waiting request | `real2/default-refused.json`: error lists remaining work; requests/run models unchanged | Actual Codex work, wait registered by isolated operator |
| Force with waiting work | `real2/force-prepared.json`, `force-advanced.json`: explicit withdrawal, owned stops, regenerated slots | Real local Codex |
| Force during a running turn | `real2/force-active-after.json`: `unconfirmed/agent-stopped` retained, work withdrawn | Real local Codex; not provider success |
| New work after reset | `real2/force-verification.json`: four fresh runs each input/terminal once, no runtime handover | Real local Codex |
| Normal job and formal return | `real2/conversation-verification.json`: human turn, worker and result-recipient each dispatch/input/normal terminal once | Job registered by isolated operator via ordinary API; responses real |
| Operator/coordinator recovery | `force-before-restart.json`, `force-reloaded.json`: HTTP restart preserves prepared fence, explicit release | Dedicated isolated HTTP only |
| Stop/adoption reply loss | `tests/runtime-reset.test.js`: known receipt reconciled, unknown creation blocked; no repeated creation | Fixture, not provider crash |
| Default refusal/force withdrawal and unknown preservation | Same suite, including saved unknown facts/input and withdrawal reason | Fixture plus real cases above |
| New post-inventory work | Rejected without silently withdrawing/continuing it | Fixture |
| Final dispatch race | `fence-before-fix.log` fails without final check; regression passes with it | Controlled fixture |
| Automatic closure after forced withdrawal | Reset marker prevents automatic secretary successor work; audit remains readable | Fixture; normal non-reset delivery also tested |

Read-only verification: `python3 /tmp/village-reinit-20261221/real2/verify-force.py`
and `python3 /tmp/village-reinit-20261221/verify-conversation.py`.
The first wait-command attempt from the isolated Agent failed to connect; it was not
resent or declared accepted. A fresh request used an explicitly described operator-side
wait registration. The first format fault targeted the wrong generator; the next
assertion included the legitimate Project workspace creation. Both failed test records
remain. Final rejection moves validation before the Agent registration boundary as well
as before prepare, and measures workspace state after Project creation.

Production inventory includes legacy/unassigned work too: 11 current Agents, 5 Projects,
957 recorded work nodes, 85 nonterminal nodes and 86 blocking entries at review preparation.
These are read-only counts, not authorization to withdraw or reset them. Later inventory
must be re-read before any separately authorized production operation.

Remote/Claude reinitialization and real provider crash/reply-loss are not claimed tested.
An additional fixed-head reset retained a dedicated file byte-for-byte, all request/run
models and workshop registrations (`real2/file-preservation.json`). Its new slots remain
unused shells; native acceptance is evidenced by the earlier fresh-input cases, not
inferred from slot creation.

After the actual tests, only the two successful dedicated test Agents were formally
stopped with remainingOwned=0; run models stayed unchanged. They were subsequently
reinitialized for the file-preservation test and left as unused isolated shells.
The first trial's unknown Agent sessions were not stopped or replayed. Its isolated
HTTP observer was paused, preserving DB and native logs. No production Agent was stopped.
The extra file test does not turn the earlier unknown run into success.

Full-suite timing/connection failures occurred when the OS inotify instance count reached
its configured 128 limit. This was observed, not inferred from test time alone. Releasing
only owned successful test runtimes reduced it to 123; final rerun logs are kept separately.
No global OS limit, production process or safety assertion was changed to make tests pass.

## Review correction: asynchronous inventory races

The first candidate (8b84074) checked new work/membership/registration only at entry to
advance. A legitimate stop could save new work while awaited, and the reset still
rotated ownership/adopted and returned prepared. The earlier pre-entry late-work test
missed this. The secretary's reproduction was accepted; production was not changed.

Regression matrix uses two members and injects open work, top-level registration,
nested connection changes, or Agent addition at five boundaries: first stop await,
prepare await, adopt await, rotation persist, final prepared persist (20 cases).
Three additional cases exercise the real adoption implementation with mocked external
transport: after workspace creation, after slot preparation, and inside adoption save.
Assertions cover blocked/reason, no next stop/adoption, preserved incoming input and
external receipts, and no second creation on retry. These are controlled fixtures,
not real provider-failure claims. The same new tests fail on the old product source.

Reproduce without live inputs:
`node --test tests/runtime-reset.test.js tests/stopped-runtime-adoption.test.js tests/project-workspaces.test.js tests/project-migration.test.js`

Initial failing output and revised results are retained under
`/tmp/village-reinit-20261221/revision-baseline-races.log` and the revision logs.
Previous isolated native evidence remains historical evidence for the original
candidate; it is not relabelled as native execution of this correction.

During this correction's full-suite run, the HTTP adoption rejection test detected a
new regression: the existing third argument `{human:true}` was mistaken for the new
internal boundary callback (500 instead of the required reasoned 409). The correction
preserves that existing argument and carries the internal check separately. The same
HTTP test then passed end-to-end; the failed run remains in `revision-node-all.log` and
`revision-http-recheck.log`. No expectation or protection was relaxed.

The separately composed PurpleMux main candidate is PR131, cherry-pick
61b2727b from PR130 onto f054b1be. Its stable patch ID equals PR130; no conflict edit
or prior PR125–128 content is included. Production build passes. The composed full
suite has 667 passes and 8 failures; all eight reproduce on unchanged main (six status
mock, one child-session mock, one provider launch expectation). The deployment tree
and composed main tree retain the known nine-file difference from PR125–128. This is
not a claim of deployment/main tree equality or remote/Claude native coverage.
