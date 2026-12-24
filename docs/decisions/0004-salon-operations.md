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

## What it does not do

A request already running at the instant its sender is removed or loses a
role still completes. It was allowed when it arrived, and the next one is
refused. Closing that last instant would mean holding each person's
membership for the length of every change, which makes owners block one
another.
