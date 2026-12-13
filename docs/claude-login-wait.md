# Claude login wait

A current, available native session whose latest turn explicitly ended with
`authentication_failed` is a login wait, not an unknown process. The process may
remain idle, while send/queue/steer controls are blocked. The display is yellow,
with `/login` instructions and a link built from the current Workspace/tab IDs
and configured PurpleMux host. Missing targets never produce invented links.

To observe recovery without another failed conversational request, a read-only
`claude auth status --json` probe uses the executable/environment of the single
live Claude process with the exact native session argument. It exports only
availability and logged-in booleans, checks the process generation, and never
outputs credentials. An unavailable probe does not unblock sending. The existing
observation backstop rechecks login waits; a matching fresh logged-in observation
allows a new diagnostic input. It does not turn the failed historical run into a
success or prove the original password/API response succeeded. A later successful
native turn clears the classification normally. Unknown or stale native ownership
remains unknown rather than being displayed as login wait.
