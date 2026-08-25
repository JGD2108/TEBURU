## Context

The repository already has a tenant-scoped import deletion route and a Gemini import panel, while the import schema uses cascading foreign keys for most analysis records. Deletion must remain separate from published-menu management and must not race with the analysis worker.

## Goals / Non-Goals

**Goals:**

- Make the existing job deletion behavior explicit, role-safe, and complete.
- Keep database deletion authoritative and storage cleanup best effort.
- Ensure active workers cannot continue a deleted job.
- Give administrators a clear, separate UI action with confirmation and feedback.

**Non-Goals:**

- Deleting or editing the published menu.
- Deleting orders, bills, sessions, or historical records.
- Adding a general-purpose purge tool for all restaurant data.

## Decisions

- Use the existing job-level DELETE operation as the single deletion boundary instead of adding separate endpoints for each child table. This preserves transactional cleanup and avoids partial UI workflows.
- Keep restaurant administrators and platform administrators in scope through the existing restaurant-scoped authorization context; meseros remain excluded even if they can view table operations.
- Reject `processing` jobs initially rather than inventing cancellation semantics. A later cancellation feature can be added only with worker lease/claim checks and terminal-state guarantees.
- Delete validated private storage paths only after a successful database commit. This avoids rolling back authoritative relational cleanup because an object is already missing or storage is temporarily unavailable.
- Add safe audit metadata for actor, restaurant, job, and outcome; do not retain PDF contents, provider payloads, tokens, or credentials in the audit event.

## Risks / Trade-offs

- [Worker race] → Lock the job during deletion and retain the processing-state guard; add worker-side terminal checks in the implementation tests.
- [Storage orphan] → Perform best-effort cleanup after commit and log a bounded warning for later operational cleanup.
- [Over-broad deletion] → Require restaurant scoping on every database query and validate storage paths against the restaurant prefix.
- [Accidental deletion] → Use a destructive confirmation naming the import and expose the control only to authorized administrators.

## Migration Plan

Implement the route/UI/tests, deploy behind the existing administrator authorization, validate deletion on non-published jobs, and verify published menu/order preservation. Rollback is code rollback; already deleted import artifacts are not recoverable through the application.
