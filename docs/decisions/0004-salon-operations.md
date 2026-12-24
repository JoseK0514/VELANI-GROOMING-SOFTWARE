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
- **The steps of a visit.** Check-in, start, ready and pickup each hold
  the appointment, check its status, write the history entry and change
  the status in one transaction. The database refuses a status change
  without its entry, and refuses a step the list of allowed steps does
  not have, so the API cannot skip either.
- **Two times on every step.** The entry keeps the device's time and the
  server's. A device can be late telling the server and never early, so a
  device time ahead of the server's clock is stored as the server's. No
  step is refused because of a clock.
- **A step out of turn.** It is refused with the current status and who
  set it. When the visit is already at or past the status the step leads
  to, that is all: the work was done, and two people tapping the same
  button is not something for the office to review. Any other step out
  of turn, such as a check-in for a cancelled appointment, is also kept
  as a flagged change. The record is written in the same transaction
  that refuses the step, after a savepoint undoes whatever the step had
  written. Sending the request again returns the same refusal, and the
  refusal says whether it was kept.
- **History in the order things happened.** History entries and prices
  are ordered by when their change began. A change that began first can
  finish last, if it was held up while someone else changed the same
  appointment. Such a change notices once it holds the appointment and
  starts over, so its entry lands at the end, where it belongs.
- **Returning a pet that was never groomed.** A pet marked ready because
  the service could not start can be returned to grooming, and that is
  the start of its groom. It waits for the price, the agreements and the
  documents like any other start. Without this, marking ready and
  returning would be a way around them.
- **A price acceptance is always kept.** One that arrives outside a visit
  is refused and flagged whatever the status, because a customer's yes to
  a price must not be lost.
- **What a price is checked against.** A booked service against the range
  quoted at booking. A service added during the visit against the catalog
  as it is now for that pet. A surcharge against its catalog amount. A
  discount or an adjustment against nothing, so it always needs an owner.
  The owner's name goes on each line outside the rules, not on the whole
  price. A price that leaves out a main service that was booked also
  needs an owner, because it charges less than was quoted. An add-on can
  be left out by anyone: customers change their minds at the counter.
- **Messages about a visit.** One helper queues every message
  (`server/salon/messages.ts`). It writes nothing when the household's
  primary contact has no channel or has not agreed to appointment
  messages. Sending is a later slice; until then messages stay queued.
- **Money.** An entry is added and never changed. The appointment is held
  while an entry is checked, so two refunds of the same money are checked
  one after the other. A refund is limited twice: by what is left of the
  entry it names, and by what is left on the books. A payment is not
  reversed while money returned from it is on the books, so the order in
  which a refund and a reversal arrive cannot return more than came in.
- **Who a message goes to.** One helper answers it (`recipient`): the
  household's primary contact, when that contact has a channel and has
  agreed to appointment messages. It is asked when a message is queued and
  again when one is retried, and a retry goes on the contact's current
  channel. Whatever sends messages must ask it once more before each one
  goes out, because a customer can opt out while a message waits.
- **A failed message can be retried, so a stale one must not stay failed.**
  Messages that have not gone out are withdrawn once they have nothing
  left to say: all of an appointment's when it is cancelled or marked a
  no-show; a booking notice, reminder or notice of a new time at check-in;
  those and any ready message at pickup. A receipt is never withdrawn at
  pickup, because that is when it goes out.
- **A change kept for a person to look at.** Resolving it applies nothing.
  It records who dealt with it and their note, and whoever was first stays
  on the record. The app that sent the step still gets its original
  refusal if it asks again.
- **The offline bundle.** Today and tomorrow are the location's own days.
  A day's groom cards are read together in a fixed number of queries,
  whatever the number of pets. It carries what the day view shows and no
  more: it does not say which agreements or documents a pet still lacks,
  so a groom started offline can still be refused when the device syncs.
- **Commission.** Worked out for each appointment at the rate copied when
  the pet went home, rounded to the cent, then added up, so a later raise
  changes nothing already earned. The charge is the price the customer
  accepted last. A refund does not lower it. A tip counts for the person
  it names, which need not be the groomer. The multiplication is done on
  exact decimals: whole numbers overflow at a few thousand dollars.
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
