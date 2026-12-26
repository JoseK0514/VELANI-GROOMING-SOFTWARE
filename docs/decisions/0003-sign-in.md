# 0003. Sign-in runs inside the backend, with an emailed code and one token

Decision 0017 adds passwords, an emergency code, PINs and shorter sessions.
What is written here about codes, limits, tables and roles still holds.

## Decision

Staff sign in with their email and an eight-digit code. There are no passwords.
Signing in returns one token. The app keeps it in the Keychain and sends it as
`Authorization: Bearer` on every request. It stays valid for 30 days after its
last use and stops at sign-out.

The backend runs sign-in itself, with the Better Auth library called only
through its server functions. The library's own HTTP handler is not mounted,
so `/api/v1/auth` is the only way in.

- **Limits.** Five codes an hour for each email, three tries for each code,
  and hourly limits for each caller address. The counters live in
  `sign_in.throttle`, keyed by a hash, so no email or address is stored there.
- **Separate tables, separate role.** The library's four tables and the
  counters sit in the `sign_in` schema. The API's ordinary role cannot read
  them, and the sign-in role cannot read salon data.
- **Who a person is, and nothing more.** A token names the person. Roles and
  membership are read from the database on every request, so removing someone
  from a salon takes effect at once.
- **Invitations.** A person accepts invitations sent to their own email when
  they sign in or load their account. Two policies let them see and accept
  only those rows, and a trigger freezes every other field of the membership
  while they do. The email in `users` is written once, from a sign-in that
  proved it, and the API's role cannot change it.

## Why

A managed service was tried first (Neon's, which runs the same library). It
worked, but its address is public and written inside every token it issues, it
has no limit for each email, and its session length cannot be changed. Anyone
could call it directly, past the limits of this API. Running the library here
leaves one address, with limits this code sets and tests.

One token replaced an earlier design with a second, short-lived token. With
sign-in in the same database, checking the token on each request is one
indexed read, and the app has no renewal to get wrong.

## What it costs

- Security updates to the library are applied here, by upgrading the package.
- Session tokens are stored as the library stores them, in plain text. The
  protection is that only the sign-in role can read that table.
- The limit for each email means a stranger who knows someone's email can use
  up that person's five codes for an hour and spoil the newest one with three
  wrong tries, which keeps the person from signing in on a new device for that
  hour. Devices already signed in are not affected. Without the limit, codes
  could be guessed.
- Guessing stays possible in principle: 15 tries an hour against a hundred
  million codes is about a 0.1% chance in a year for one email attacked
  without pause, during which its owner receives 120 emails a day. The code
  was six digits at first, which made that chance about 12%.
- An invitation does nothing until the invited person accepts it. They see
  the salon's name beside the name and email of the owner who sent it, since
  a salon can call itself anything. At first an invitation became a
  membership at the next sign-in, which let any salon attach itself to a
  person's list.
