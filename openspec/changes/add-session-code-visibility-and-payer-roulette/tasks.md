## 1. Session code and roulette data contracts

- [x] 1.1 Add a migration for one payer-roulette result per table session and its selected participants, including restaurant/session foreign keys, uniqueness and indexes.
- [x] 1.2 Add shared typed models and transactional roulette logic that validates active named participants, snapshots the sent-order total, chooses a server-side winner and returns an existing result idempotently.
- [x] 1.3 Add guest-authorized read/spin routes and staff-authorized read projections, enforcing restaurant isolation and safe concurrent requests.
- [x] 1.4 Update QR/session entry validation to reject blank names, and update authorized floor queries so active session codes are available for every active table in the selected restaurant, including reservation-created sessions only once active.

## 2. Staff and customer experience

- [x] 2.1 Update waiter, restaurant-admin and selected-platform-restaurant views to display the session code for every active table regardless of waiter ownership.
- [x] 2.2 Replace the local hard-coded roulette demo with a mobile participant selector that supports all participants or an explicit subset and validates the initiating cart is empty.
- [x] 2.3 Add a confirmation step, accessible spin animation, pending state and persisted result card showing the selected payer, participants and frozen payable total to every table customer.
- [x] 2.4 Surface the roulette result to authorized staff and retain all existing account and bill-split actions after a result exists.

## 3. Verification and hardening

- [ ] 3.1 Add unit and route tests for name validation, reservation session-code visibility, role/restaurant isolation, participant validation, idempotency and concurrent roulette attempts.
- [ ] 3.2 Add component tests for full/subset selection, cart blocking, confirmation, animation/result states and continued bill-split access.
- [ ] 3.3 Run migration verification, focused tests, lint and production build; perform phone-sized customer flow and waiter/admin/platform selected-restaurant checks.
- [x] 3.4 Perform a security review of session-code exposure, guest authorization and cross-tenant roulette/result access.
