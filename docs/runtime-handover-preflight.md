# Runtime handover delivery and pre-stop diagnosis

Same-Agent session adoption preserves existing work contracts and history. Its saved
handover is material, not additional authorization.

On the first dispatch after adoption for each existing work, the input includes
operator notes and the required request/input/result reads. Plain contract-5
coordinator prompts include these too. For each secretary conversation, its first
dispatch includes the notes and an executable conversation read bound to that
conversation and current run. Needed full materials are read from that index.
Legacy work keeps its existing envelope and procedure.

The handover is part of the exact transport text and input fingerprint, including
initial-launch reservations. A dispatch attempt is not retried just because its
receipt is unknown. This does not repair past missing deliveries or rewrite past
work contracts.

`agents instructions AGENT_ID` exposes `runtimeAdoption.blockers`. These are the
same saved prerequisite predicates used by adoption, including all historical
unconfirmed runs with their IDs and states. Read every blocker before stopping:
`stop-unconfirmed` does not hide other blockers. This is a read-only snapshot,
not permission to stop or a guarantee of exchange. Revision/operation ownership
and writable-Agent checks still apply; capability and physical tab/process absence
are checked during the actual exchange, with the existing final rechecks.

Regression coverage: `tests/runtime-handover-preflight.test.js`, plus existing
stopped-runtime-adoption, coordinator-reply and running-session-contract suites.
No live Agent exchange is needed to validate transport text.
