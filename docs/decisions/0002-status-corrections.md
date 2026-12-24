# 0002. Status corrections add to the history, and the database holds the lifecycle

## Decision

Authorized staff can correct two mistakes:

- Undo an accidental check-in, while no price has been accepted and grooming
  has not begun.
- Return a ready pet to grooming when more work is needed.

A correction is a new entry in `appointment_events` with the employee, the
time and a reason. The original entries stay. Completed, cancelled and
no-show remain final; a customer who arrives after a no-show gets a new
booking.

The same migration (`backend/drizzle/0003_status_corrections.sql`) moves three
rules from "the API will check this" into the database:

1. The full list of allowed status steps. Anything off the list is refused.
2. A status cannot change without a history entry written in the same
   transaction.
3. A history row cannot name anyone but the signed-in employee, who must be an
   active member of the salon. This covers status entries, accepted prices,
   payments, signatures, consents, notes and photos.

A correction entry must be written by an Owner or Front desk. A Groomer's
correction is refused.

## Why

Wrong taps happen in a salon: two dogs named Luna, a phone in a wet hand. With
no correction, staff would work around the app, and the record would be wrong
with no trace of why. A correction that adds an entry keeps the record honest:
what happened, who fixed it, when and why.

The rules sit in the database for the same reason salon isolation does. A rule
in application code protects the requests that remember to apply it. A rule in
the database protects every request, including one written with a mistake.

## Messages

Before this change the database allowed one ready message per appointment,
ever. A pet that returns to grooming and becomes ready again needs a second
one. A message now belongs to the status change it announces
(`message_log.appointment_event_id`), and each status change sends at most one
message. So:

- Each time a pet becomes ready, the ready message can be sent once.
- When a ready pet returns to grooming after the customer was told, staff see
  that the customer was already told, and can send one message saying the pet
  needs more time (`ready_withdrawn`).
- A ready message that was queued and never sent is marked `cancelled`.
- Every other message still goes out at most once per appointment.

Sending is not built yet. The database is ready for it, and the API contract
describes the behavior.

## Consequences

- The API writes the history entry in the same transaction as the status
  change. Forgetting it fails the request, by design.
- The API runs each request as the signed-in person (`withBusiness` with the
  user id). A background job that changes history needs its own decision.
- A change made offline and sent later is recorded by the same signed-in
  person, with the device time in `occurred_at` and the server time in
  `recorded_at`.
- Roles other than this one correction rule are enforced by the API, not the
  database. That work belongs to milestone 2.
- `backend/tests/lifecycle.test.ts` proves every rule above, including every
  one of the 42 possible status steps, allowed or refused.
