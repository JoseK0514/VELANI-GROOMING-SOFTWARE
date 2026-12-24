# 0004. Every operation inside a salon passes through one set of checks

## Decision

No route under `/api/v1/businesses/{businessId}` checks access itself. Each is
built with `salonRoute` (`backend/src/server/salon/scope.ts`), which does the
same things in the same order:

1. The token names a person. Otherwise 401.
2. The person is an active member of this salon. Otherwise 403, with the same
   answer whether the salon exists or not.
3. One of their roles may call the operation. The allowed roles are read from
   the definitions that generate `contract/openapi.yaml`, so the server
   enforces what the contract says.
4. For a change: the request has a key and a valid body, a key seen before
   returns its stored answer, and the subscription is active.

The work, the stored answer and the audit entries share one transaction
scoped to the salon. A refused change leaves nothing behind.

A test sends every built operation as an owner, as front desk, as a groomer,
as a signed-in stranger, as a member of another salon and with no token, and
compares each answer with the contract file.

## Details that are easy to get wrong

- **Copies of one request.** Requests with the same key wait for the first
  one to finish and are then answered from its record. A lock on the key,
  held for the transaction, does this.
- **Ids.** The iPhone writes ids in capital letters. Ids are lowered on the
  way in, in paths, bodies and keys, so the same id always compares equal.
- **Ownership.** Changes to who owns a salon wait for one another, so two
  owners cannot both step down at once. The salon's row is held with a lock
  that does not block ordinary inserts.
- **Limits.** Numbers, dates, text and time zones are refused with
  `validation_failed` when the database could not store them. A 500 means
  "try again" to the app, so it is kept for real failures.

- **Merging households.** A merge moves the people and the pets, and each
  pet's appointments in the same statement, because an appointment must
  name its pet's household. Consents and no-shows stay where they were
  recorded and are read through the pointer the merged household keeps.
  A salon's merges run one at a time, since a merge also repoints the
  households merged earlier into the one that goes away.
- **What a groomer sees of a household.** Only the pets on their own
  assignments, and nothing recorded about the others: their consents and
  their no-shows are left out too. A household or pet that exists but is
  not theirs answers `forbidden`, so the app can say why. Ids are random,
  so that answer cannot be used to find one.
- **Lists.** Lists in a request have a maximum, so a request that passes
  the checks always fits in one statement.
- **Booking and the limits.** A booking checks the groomer's pets per
  day, the groomer's pets in care at once and the location's holding
  places, and writes the appointment in the same transaction. The rules
  themselves are plain functions with no database in them
  (`server/salon/capacity.ts`), so they are tested on their own.
- **What a booking holds while it runs.** The day it is for and the day
  after, because a visit can run past midnight; the pet; and the rows of
  the groomer and the bather, so that removing a staff member and booking
  them cannot pass each other. A change to an appointment first waits for
  any merge of households, then holds the appointment, then the days. A
  merge holds the same things in the same order. The names of these locks
  are built from the salon's id in lower case, whatever the address used.
- **Times of day.** A location's opening hours, drop-off windows and
  shifts are times at the location. The database turns them into moments
  with the location's time zone, so daylight saving is its job and not
  the app's.
- **A move is a change of time.** Moving an appointment takes the
  customer's confirmation back and queues one message. New staff at the
  same time does neither.
- **No price, no booking.** A service with no price for the pet's size,
  and none agreed for that pet, is refused instead of booked at zero.
- **Not indexed yet.** The capacity check reads a salon's appointments by
  time. Every index begins with the salon, so the read stays inside one
  salon, which is fast at the size of a small salon. An index by time is
  the first thing to add if a salon's history grows large.

## What it does not do

A request already running at the instant its sender is removed or loses a
role still completes. It was allowed when it arrived, and the next one is
refused. Closing that last instant would mean holding each person's
membership for the length of every change, which makes owners block one
another.
