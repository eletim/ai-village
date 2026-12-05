# Contract 5: replies and scope submission

New sessions use startup contract 5. Only newly created non-diagnostic work nodes record `replyContract: 5`. Existing contracts, nodes, submissions, diagnosis reservations and historical decisions are not migrated. Old work delivered into a new session carries the old procedure explicitly. PurpleMux must support contract 5 before enabling new sessions.

A native-normal coordinator reply acknowledges only its actually delivered inbox batch. This is technical reply correlation (`handledBy`), not semantic acceptance, quality or achievement. No input claims or accept claims are synthesized. An ordinary worker continues to reply through the existing response path. Coordinator progress and final replies use existing submissions and recipient delivery records, including existing idempotency and persistence transactions.

A coordinator calls `finish --run RUN` only when its assigned scope has no work or wait left. The service resolves ownership, inputs and current result versions. The declaration records the inbox/child/reservation boundary and is committed only on that run's normal native terminal. Late input, a child continuation or result revision invalidates the declaration. Pending or unconfirmed children, undelivered results and scheduled reservations block closure. A known failure can be explained and the scope submitted; its failure outcome remains a failure. No prose is parsed as completion.

Secretaries independently check results and either follow up, ask or reply normally. They do not call accept or a replacement approval operation. The conversation displays “提出・返答済み”; automatic achievement/adoption is not asserted. Old purpose decisions remain unchanged. Normal replies alone do not close a coordinator's scope.

The canonical request graph, run facts and conversation deliveries remain authoritative. There is no additional lifecycle store, result-delivery ledger or timer. Unknown receipt never authorizes retransmission. Global help retains legacy operations because old sessions and diagnosis still use them; contract-5 prompts provide the smaller current operation set.

Validation covers exact input correlation, late supplements, partial children, result revision, failure, reservations, persistence rollback/restart, unknown sends and secretary reply delivery. Real-service evaluation must separately verify prompts, village operations, timing, display and cleanup; fixtures do not establish model performance.

Task-local reply waiting: a derived reader in reply-wait.mjs gates ordinary coordinator progress delivery and feeds the human projection. A pending child includes a terminal child whose current version has not yet been handled in the parent's inbox. Stored output/submissions remain audit evidence. Failures retain their attention delivery path; unknown/planned waits do not advertise automatic resumption. Other work owned by the same Agent cannot suppress this work's reply. Existing inbox pump resumes the parent; no timer or new persisted lifecycle is introduced. Legacy reply contracts are unchanged.

UI retains all role/icon shapes. Quiet waiting is grey and automatic reply waiting is light green; running/error colours remain separate.
