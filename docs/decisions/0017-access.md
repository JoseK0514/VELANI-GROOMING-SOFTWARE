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
- **Any new password ends the emergency code**, the first one included. A
  person who chooses a password because someone got in must not leave that
  someone another way back. The apps show that the code is gone and offer a
  new one, so they ask for the password first.
- **The emergency code is shown once.** It is 20 characters. The server
  keeps a hash. Using it, making another or a new password ends it. It opens
  that person's access and nothing else, and signing in with it, like a
  password reset by email, also removes the person's PINs in every salon,
  because a thief could have made one. A password changed while signed in
  keeps them, and shared devices stay. An email says that one was made.
  Tries are limited for each address and not for each email: the code cannot
  be guessed, and a limit on the email would let a stranger block it.
- **A session that has ended changes nothing**, even when its request was
  already running. A change to how a person gets in holds that person's row
  and looks at its own session again before it writes. A change to the salon
  that only a personal session may make looks again as its last step.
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
- **A PIN runs the day and does not run the salon.** With it a person books,
  receives pets, changes prices of a visit, takes payments, writes to clients,
  marks who is off and reads the day's money, as their role allows. What
  decides who controls the salon or how it is set up asks for the person's own
  sign-in, an owner's PIN included: the team, shifts and services, PINs,
  shared devices, closing, the salon's settings, locations and hours, its
  catalog and agreements, and the record of who changed what. So will the
  ATH Móvil token when it exists. `backend/tests/access.test.ts` names every
  operation on one side or the other, and a new one fails there until someone
  decides.
- **The owner role needs a recent proof.** Inviting an owner, giving or taking
  the role and removing an owner ask again who it is, as closing the salon does.
- **A PIN session shows no account email** and changes only the language.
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
