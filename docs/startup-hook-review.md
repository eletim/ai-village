# Hook review and ended-runtime recovery

When an alive runtime has no readable native session, village captures the terminal and distinguishes `Hooks need review` from directory trust. The Agent remains input-needed and cannot receive a normal send; the error names the hook review gate. This observation does not acknowledge or replay an input. Once the gate disappears the diagnosis clears.

An already managed Project Agent may explicitly `prepare-runtime`, then stop and `adopt-runtime` with `preserveEndedHistory:true`, even if the Project was created directly in managed mode. This retains all terminal unknown history and still refuses sent/running inputs. It does not remove the existing live tab/process absence, revision, ownership or contract checks. Preparation alone never stops a session. No other Agent is migrated implicitly.

Validated with setup observation and managed history tests, native-hook trust checked separately in PurpleMux. Production recovery must query exact Agent IDs and preserve unknown prior outcomes; do not infer application delivery from transport acknowledgement.
