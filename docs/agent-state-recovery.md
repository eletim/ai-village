# Agent lifecycle display and unstarted registration cancellation

Agent panels, sidebar icons and the village map share `agentStatus`. Normal idle,
active stopping/deleting, failed deletion, unconfirmed stop/send and unavailable
observation have distinct labels and explanations. Historical answer/review flags
do not override lifecycle warning colours. These are presentation fields only;
no lifecycle, native outcome or dispatch control is rewritten.

A Project deletion can explicitly include `cancelUnstarted: [agentId, ...]` for
its unused failed registrations. It does not stop processes or mark them stopped.
Only local, unmanaged registrations with a creation record/time and failure, no
runtime/Workspace identity and no input/run/conversation/migration history qualify.
The existing deletion operation ID/revision/member checks still apply.

The operation checks two matching current Workspace inventories, saved layouts
for the registration ID, and local processes that could have been created by the
registration. Processes predating the persisted creation timestamp by more than
five seconds cannot be its launch; their newer descendants are still checked.
A root-sshd-owned SSH login process is unrelated to a local PurpleMux launch; its
children are independently checked. Other unreadable candidate processes refuse
cancellation. Matching cwd/arguments, unknown ownership, changed inventories or
new history also refuse it. No process is signalled. A cancellation receipt and
tombstone preserve the original launch uncertainty and failed stop history.

This is distinct from normal runtime adoption and does not grant permission to
remove registrations, reuse workspaces or resend unknown inputs.
