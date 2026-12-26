# A salon for Apple's reviewers

Apple needs an account that opens the app without an emailed code.
`npm run reviewer-salon` in `backend` makes one made-up salon, Patitas Demo,
and an owner's account that signs in with an email and a password. Running it
again puts both back as they were, even after a reviewer deleted the account
or closed the salon. Nothing runs it by itself.

| Variable | What it is |
| --- | --- |
| `DATABASE_URL`, `AUTH_DATABASE_URL`, `AUTH_SECRET` | Those of the environment the reviewed app talks to |
| The five `FILES_` variables | The same environment's. Files the reviewer uploaded are removed on a reset. |
| `REVIEWER_EMAIL`, `REVIEWER_PASSWORD` | A new address and a new password of ten characters or more. Type them in App Store Connect, never in this repository. |
| `REVIEWER_SALON_CONFIRM` | `<host>/<database>` of `DATABASE_URL`. Without it the script changes nothing and prints the value it expects. |

Run it on the day the app is submitted. Today has a visit in every state, and
the next two weeks have two visits a day. A second made-up owner is there, so
the reviewer can delete the account.

It writes with the API's own restricted role, inside one salon with a fixed
id. It stops before changing anything when the email belongs to someone else's
account or someone else opened a salon under that id. No client has a channel
for messages, so none can be sent.
