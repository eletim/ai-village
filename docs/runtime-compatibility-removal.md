# Removal after explicitly approved production reinitialization

These are planned removals, **not removed by this change**. Deploying this PR does
not authorize resetting production Agents. Preserve history readers permanently.

| Runtime compatibility | Location | Removal gate | History to retain |
|---|---|---|---|
| startup versions 1–4 generation | `server/agent-rules.mjs`, `DirectAgents.startupInstructions` | every current Agent uses the reviewed new generation and native acceptance is verified | installed version/hash and migration receipts |
| legacy non-managed prompt installation | `server/input-envelope.mjs` install/verify scripts; `DirectAgents.installInstructions` | all active Agents have managed slots, no old unused shell awaits launch | old envelope hashes, prompt provenance |
| old finish/accept operations | `server/operations.mjs`, `server/secretary-commands.mjs` | no open contract5 scopes, no unresolved old submissions/delivery; explicit migration review | submitted outcomes and deliveries remain readable |
| old run marker correlation | `server/input-envelope.mjs` runMarker/matchesRunInput | no active/unknown old run requiring observation | historical marker and native evidence reader |
| historical runtime adoption exceptions | `server/closed-runtime-history.mjs`, `server/legacy-retirement.mjs`, `server/adopted-fresh-runtime.mjs` | every current generation inventoried and reinitialized, old queues/unknowns independently accounted for | immutable old runtime correspondence and unresolved status |
| project workspace legacy migration preparation | `server/project-migration.mjs` prepareProjectMigration | all live Projects managed; old resources ownership audited | legacy binding and deletion safeguards; reset archives still protect orphan resources |

A new Agent runtime is not permission to mark old work completed or reinterpret
unknown input as unsent. Old submission delivery may continue without rerunning work.
Removal requires a separate reviewed change after human-authorized reset acceptance.
Retained parsing/display of old states is archival support, not permission to launch
old agents or to add more old runtime execution branches.
