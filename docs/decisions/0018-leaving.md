# 0018. Deleting an account, leaving a salon and closing one

## Decision

These are four different things, and the app names each one.

- **Leave a salon.** The person loses access to that salon and keeps their
  account and their other salons.
- **Hand over ownership.** An owner makes another active person an owner in
  Team, as before. There can be several.
- **Close a salon.** Everyone loses access at once and scheduled
  appointments are cancelled. No message goes to clients. It is refused while
  a pet is in the salon. The owner can open it again for 30 days. Then its
  records and files are erased.
- **Delete the account.** The sign-in, email, password, codes, PINs and
  sessions are erased at once and the person leaves every salon.

**The last owner decides first.** A salon always has an owner. Its last one
hands it over or closes it, and can then leave or delete the account in the
same place, without writing to anyone. Handing it over asks again who it is.
Opening a closed salon holds it first and then checks that the person still
owns it, so leaving at the same moment never opens a salon without an owner.

**What stays.** Who groomed a pet, took a payment or recorded a consent is the
salon's own record. It keeps the name the salon wrote for that person and
nothing that identifies them elsewhere. Clients, pets, photos, signatures and
payments belong to the salon and leave when the salon is erased.

**Appointments never block a person from leaving.** They stay on the
calendar and the salon is asked to choose another groomer. Each one is on
"Needs attention" for an owner or the front desk (`groomer_left`), on its own
day and, until someone takes it, on today's list. An owner who removes someone
else still gives that person's appointments away first.

## What the owner still decides

How long a salon's records are kept after closing, and whether the law asks
for longer. Thirty days is the app's starting value, not legal advice.

When one salon cannot be erased the job goes on with the others, ends with an
error that the host shows, and tries that salon again the next day.

Erasing on time needs a daily job on the host, which is not switched on
(`docs/environments.md`).
