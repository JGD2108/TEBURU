## 1. Customer menu data and interaction contract

- [x] 1.1 Define and test a typed customer dish presentation model that preserves names, prices, optional descriptions and missing-image fallbacks from the public catalog.
- [x] 1.2 Add customer-menu tests for visible dish identity, two-line description summaries, complete detail content and existing customization behavior.
- [x] 1.3 Add guest-session tests for waiter-call success, expiry handling and idempotent repeated server calls.

## 2. Mobile customer ordering experience

- [x] 2.1 Redesign catalogue cards for narrow screens as vertical, touch-friendly cards with image, name, description summary, price and primary add action.
- [x] 2.2 Implement an accessible dish detail sheet with complete description, image fallback, close/focus behavior and customization before adding.
- [x] 2.3 Apply the same readable dish context, empty states and touch hierarchy to cart, submitted orders, preparation status, account and bill-splitting views.
- [x] 2.4 Add a visible 60-second customer call confirmation/cooldown state that prevents repeated taps while retaining safe handling of expired sessions.

## 3. Staff acknowledgement of customer calls

- [x] 3.1 Implement a dedicated staff-authorized acknowledgement operation that clears attention only for an active table in the caller's restaurant.
- [x] 3.2 Enforce acknowledgement ownership: the assigned waiter may clear its table or group call; restaurant and platform administrators may clear authorized restaurant calls; other waiters receive a safe denial.
- [x] 3.3 Update the waiter and administrator floor actions to use the staff acknowledgement operation and surface success or authorization feedback without relying on a guest cookie.
- [x] 3.4 Add route and component regression tests for assigned waiter success, administrator success, foreign waiter denial, cross-restaurant isolation and the absence of the previous `401` path.

## 4. Verification

- [x] 4.1 Run focused unit, route and component tests for catalog presentation, customer calling, staff acknowledgement and all affected order/account views.
- [x] 4.2 Run lint, type/build validation and verify no schema migration is required.
- [ ] 4.3 Perform responsive end-to-end verification on a phone-sized viewport: browse, inspect detail, customize, add, submit, review order/account, call waiter, and acknowledge the call as each authorized staff role.
