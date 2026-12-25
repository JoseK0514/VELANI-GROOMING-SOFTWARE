# 0015. Connecting the features

## Decision

- **Hours may always shrink.** A visit keeps the times it was booked with, so a
  shorter day never moves or cancels one. A drop-off window has to fit at least
  one open day to be saved. When hours change later, a window that no longer
  fits stays on the list with a line that says so, and it is offered only on
  the days that are open for all of it.
- **The last save no longer wins.** Hours, windows, shifts and a groomer's
  services name the version they started from. Someone who saves second gets
  the 409 the rest of the API gives, and sees what the salon has now. A save
  with several steps names the version the step before it left.
- **An invitation is emailed after it is saved,** through the sender of the
  sign-in code. It uses the invited person's language when they already use
  VELANI, and both languages when they do not. When the email fails, the
  invitation stays, the owner is told, and "Send the email" is on the person's
  page. An address gets at most three an hour, an owner may send 20 an hour.
- **Names are compared without accents,** in the search itself.
- **A page lists everything.** A client's page shows every signature: beside an
  agreement when it is for the text in force, and under "Earlier signatures"
  when the text has changed since. A pet's page shows all its photos, also the
  ones that belong to no visit. Signatures stay with owners and front desk.
- **A groomer opens the documents of a pet they may see.** Accepting or
  refusing one stays with owners and front desk.
- **Every tip goes to the pet's groomer.** The switch is gone from both apps.

## Why

- Refusing shorter hours until every window is changed would block a salon
  that closes early tomorrow. Deleting the windows would lose the owner's work.
- The invitation and its email are two requests, so a failed email never undoes
  an invitation, and sending again never makes a second one.
- Decisions 0001, 0004 and 0005 keep documents inside the salon and behind the
  pet. Nothing in them keeps a groomer from a file they could already add.

## What it costs

- The accent search reads the names of one salon and uses no index. With 5,000
  clients and 10,000 pets it took 40 ms. An index would need a database
  extension and a stored copy of each name.
- `tips_go_to_groomer` stays in the database and in the API, and nothing reads it.
- The salon cannot see which language an invited person uses. The function
  `invited_language` answers only for the email.
- An app from before this change cannot save hours, windows, shifts or
  services: the version is now required.

## Not checked

- No invitation was sent for real. Tests use a stand-in for the email service.
- No Rams review has run on these screens.
