## Context

See `proposal.md` for motivation. The public catalog already returns dish names, descriptions, prices and images, but the client menu uses compact horizontal cards and untyped presentation data. The customer call route validates the guest-table session, while the waiter panel sends a staff bearer token to that same guest-only route to clear attention, producing `401` responses.

## Goals / Non-Goals

**Goals:**

- Make customer ordering legible and comfortably tappable on phone-sized screens.
- Preserve full dish context from discovery through cart, submitted orders and account views.
- Separate guest call creation from staff call acknowledgement with tenant and ownership checks.
- Detect regressions in dish rendering, cooldown behavior and authorization.

**Non-Goals:**

- Redesign the staff floor beyond the call acknowledgement control.
- Change menu import, pricing, order persistence, payment processing or table-session credentials.
- Add browser push notifications or a persistent cross-device call cooldown.

## Decisions

### Use vertical mobile dish cards with an accessible detail sheet

The menu will use a single-column, vertical card on narrow viewports: image area, text hierarchy and primary add action. Descriptions are clamped to two lines in the catalog; selecting the card opens a focus-managed detail sheet with the complete description and existing customization controls. This gives the name and price fixed visibility while keeping category scrolling efficient.

The alternative of retaining horizontal, fixed-height rows was rejected because it is the current layout and constrains text visibility on smaller devices.

### Normalize customer-facing menu presentation at the boundary

The client will transform catalog responses into a typed dish model that treats names and prices as required display values, trims optional descriptions and handles missing images without replacing textual identity. Catalog, cart, submitted-order and bill components will share display helpers for dish names, amounts, empty states and status labels.

The alternative of duplicating fallbacks within each render branch was rejected because it is what allows inconsistent or empty-looking cards to reappear across tabs.

### Keep customer calls guest-authenticated and add a staff acknowledgement operation

`POST /api/table/attention` remains the guest-session operation that sets `needs_attention` to true for the active table/session. A separate staff-only acknowledgement route will require an admin or waiter session, lock and tenant-scope the target table, allow admins for their selected restaurant, and allow waiters only when they own the table or active session. It will clear attention only for the approved table/session scope.

This avoids making the guest endpoint accept bearer tokens, which would mix two trust models and make permission review harder. Reusing a single endpoint with conditional authentication was considered but rejected for the same reason.

### Represent repeated customer calls as local UX state plus idempotent server state

After success, the menu records a 60-second cooldown in its page state, changes the control label to a confirmation state and disables the call action. The server update remains idempotent: a repeated valid call only leaves `needs_attention` true. This preserves a simple schema-free flow while avoiding accidental repeated taps in the common single-view case.

The trade-off is that a page reload or a second device can make another valid request; this is acceptable because the server state does not duplicate an alert record and no persistent cooldown was requested.

## Risks / Trade-offs

- [Published items have empty names or invalid prices] → Preserve a stable fallback in the client and add catalog contract tests; separately surface invalid menu data to the existing admin workflow.
- [A waiter is reassigned while acknowledging a call] → Recheck assignment within the staff acknowledgement query/transaction and reject stale ownership.
- [A grouped session has attention on more than one table] → Clear only the documented table/session scope after locking it, with tests that prove no cross-tenant or unrelated-table update.
- [Detail sheet obscures navigation on small screens] → Use a scrollable, focus-managed sheet with an explicit close control and maintain a minimum touch target size.

## Migration Plan

1. Deploy the customer UI and staff acknowledgement endpoint together.
2. Verify a customer can see complete dish data, call the waiter once and receive confirmation.
3. Verify the assigned waiter and administrator can clear the call, while another waiter receives `403`.
4. Roll back application code if needed; no database migration or data backfill is required.
