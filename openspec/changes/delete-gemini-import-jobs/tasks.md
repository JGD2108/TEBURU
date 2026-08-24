## 1. Authorization and deletion contract

- [x] 1.1 Confirm the import delete route accepts restaurant administrators and selected-restaurant platform administrators while rejecting meseros and unauthenticated requests.
- [x] 1.2 Define the allowed deletion states and return a conflict for actively processing or otherwise protected jobs.
- [x] 1.3 Add safe audit logging for actor, restaurant, job, outcome, and bounded failure details.

## 2. Transactional cleanup

- [x] 2.1 Lock the target job within a transaction and verify the restaurant scope before collecting cleanup paths.
- [x] 2.2 Delete upload authorizations and the job so all dependent drafts, evidence, lineage, metadata, runs, and image suggestions are removed by the established relationships.
- [x] 2.3 Verify the transaction cannot affect published menu items, categories, orders, sessions, or order history.
- [x] 2.4 Attempt validated private source and generated-image storage cleanup only after commit, with bounded warning logging on storage failure.
- [x] 2.5 Add worker/lease safety checks or tests proving a deleted job cannot continue persisting analysis results.

## 3. Administrator interface

- [x] 3.1 Add a distinct destructive delete-job button to the Gemini import panel, visible only when the projected staff role is authorized.
- [x] 3.2 Add explicit confirmation naming the selected import and warning that import artifacts cannot be recovered through the application.
- [x] 3.3 Refresh/remove the deleted import from the UI on success and preserve it with an actionable error on failure.

## 4. Verification

- [x] 4.1 Add route tests for restaurant admin, platform admin with restaurant context, mesero denial, unauthenticated denial, missing job, and cross-tenant access.
- [x] 4.2 Add transaction tests for protected processing jobs, dependent-record cleanup, rollback, idempotent repeated deletion, and published/order preservation.
- [x] 4.3 Add storage cleanup tests for valid paths, path traversal/cross-tenant paths, missing objects, and storage failures after commit.
- [x] 4.4 Add component tests for visibility, confirmation cancellation, success refresh, and error retention.
- [ ] 4.5 Run focused tests, typecheck, lint, strict OpenSpec validation, and `git diff --check`.
