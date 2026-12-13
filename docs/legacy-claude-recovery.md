# Closed legacy Claude recovery

A local legacy Claude without an explicit native session UUID must not be rebound
from a saved layout or PID alone. After preserving its draft and native records,
an authorized operator can stop only that Agent using the existing owned-process
stop operation, then use `agents adopt-runtime AGENT_ID` with
`{operationId, revision, handover, preserveClosedHistory:true}`.

This explicit option accepts only local, unmanaged Claude whose previous purposes
and assigned work are closed. Queued/running work, pending reservations, unknown
transport acceptance, and missing request records refuse migration. Ended
unconfirmed results remain unconfirmed, with immutable digests in the migration
receipt. Old purposes cannot dispatch again through the new session.

The normal stop proof and repeated old-tab/process absence checks still apply.
The operation installs the current startup contract in a fresh workspace, launches
Claude through PurpleMux, and requires a matching native session, session-start
hook, idle observation and empty native input/turn history before adopting it.
No business input or preserved draft is sent. A lost launch response leaves a
pending candidate; repeated calls do not launch another session.

Verify the new native identity and official harmless input/response separately.
Do not interpret migration completion or historical human closure as successful
completion of an old unconfirmed run. This option is an operation, not permission
to stop an Agent or discard a user's draft.
