## 1. Session code projection

- [x] 1.1 Add regression tests proving that QR-created sessions persist a staff-visible code without returning that code from the public QR endpoint.
- [x] 1.2 Update the authorized table-operations projection to return the current session code for occupied tables and render it in each applicable Operación y Reservas card.
- [x] 1.3 Align manual-open and regenerate-code responses with the projected session-code contract, then refresh the operational view after either action.

## 2. Role-safe notifications

- [x] 2.1 Add component or route tests covering administrator and waiter loading of the shared floor panel.
- [x] 2.2 Request assignment notifications only for authenticated waiters while retaining the server-side waiter authorization boundary.
- [x] 2.3 Verify that administrator navigation no longer produces `/api/table/notifications` authorization failures.

## 3. Forced-close reliability

- [x] 3.1 Reproduce the current forced-close failure with a transaction-focused route or service test and capture the underlying failure path in structured server logging.
- [x] 3.2 Correct the forced-close transaction so approved pending items, orders, session, grouped tables, and audit event commit together or all roll back.
- [x] 3.3 Return safe, actionable domain errors for expected forced-close failures instead of a generic internal-server error.
- [x] 3.4 Add regression tests for successful forced close, incomplete approval, forbidden waiter attempts, and rollback after an injected persistence failure.
- [x] 3.5 Normalize platform-administrator audit actors against tenant staff records so forced close and assignment notifications cannot violate staff foreign keys.

## 4. Verification

- [x] 4.1 Run focused unit and route tests for QR/session, table operations, and notifications.
- [x] 4.2 Run lint, type/build validation, and the migration verification applicable to any identified schema dependency.
- [ ] 4.3 Perform an end-to-end manual verification: QR scan, staff code visibility, admin and waiter floor loading, and forced close of a grouped table session.
