# 0017. Passwords, recovery, trusted devices and staff PINs

The owner asked for eleven capabilities on 2026-12-26 and for the emailed
code to keep working. This extends decision 0003 and answers what 0006 left
open about Face ID.

## Decision

- **One account, several ways in.** A password, an emailed code and an
  emergency code all open the same person, with the same salons, roles and
  invitations. Nobody has to make a password.
- **A code proves the email.** Signing in with a code marks the email as
  verified, once. Nobody is asked to verify it again.
- **A new password needs a fresh proof.** Changes to the account ask the
  person to confirm it is them, with their password or a code. Signing in
  counts, and the proof lasts 10 minutes.
- **Forgetting is answered with a code, not a link.** The email carries eight
  digits, as sign-in does, so it works the same on the iPhone and at a front
  desk. It works for a person who never had a password. The answer never says
  whether an email has an account.
- **Changing or resetting a password signs the person out everywhere else.**
  Making the first one does not.
- **The emergency code is shown once.** It is 20 characters. The server
  keeps a hash. Using it or making another ends it. It opens that person's
  access and nothing else.
- **Staying signed in is a choice.** Without it a session ends 12 hours after
  its last use. With it the device is trusted for 90 days at most, and for
  less after 30 days without use. The choice is on by default on an iPhone
  and off by default in a browser. The person sees each device and ends any
  of them.
- **Sessions from before this change** keep working for 30 days.
- **A shared device holds no one's account.** An owner sets it up. It shows
  the names of the staff and nothing else until someone enters their own
  four-digit PIN. The session that opens works in that salon alone, with that
  person's roles, ends after 12 hours and cannot reach their account. Five
  wrong PINs lock that person on that device for 15 minutes.
- **Switching person clears the screen first.** The earlier person's clients,
  drafts and open pages leave memory before the list of names shows.
  Switching salon and signing out are separate actions with their own names.
- **Face ID is a lock on the phone, not a way in.** It covers the app after it
  was away, on a personal iPhone where the person turned it on. The phone's
  passcode is the fallback, and signing out is always possible. The server
  does not know about it.

## Why

A receptionist who changes phones, a groomer who lost their email and four
people around one tablet each need a different door. Four digits are weak on
their own. They are enough on a device an owner chose, with a name picked
first and a lock after five tries, and they open one salon's day rather than
a person's account.
