# Putting this version out

## Order

1. The server, which brings the database up to date (`0009_access.sql`) as it starts.
2. The web app.
3. The iPhone app.

The new apps need the new server. Never the other way around.

## What was tried

- A database of `a60b68d` with 217 made-up rows in 38 tables was brought up to date in under a second. Every earlier row was the same afterwards: people, memberships, invitations, visits and payments.
- The whole server suite of `a60b68d` passes on the new database (958 passed, 2 skipped), and people who were signed in stay signed in.
- Going back to the old server needs no change to the database.

## What an app from `a60b68d` does with the new server

No iPhone app has been given to anybody outside this project, so these touch only simulator builds and the staging web page until it is renewed.

| Old app | What happens |
| --- | --- |
| Signing in | It does not say whether to stay signed in, and silence counts as no: 12 hours in place of 30 days. |
| iPhone, Today | It cannot read a day that has a visit whose groomer left the salon. Nobody could leave a salon before this version. |
| Changing an owner | Refused with a general message, unless the person signed in within the last ten minutes. |
| A salon that closed | A general message in place of "This salon is closed". |

## A rule from the first App Store version on

People keep old versions of an app for months. The iPhone app cannot read an answer that has a new value in a fixed list, such as a new kind of "needs attention". So once a version is in the App Store, a new value goes only to apps that said they know it, or into a new field.

## Going back

Vercel can put the earlier server and web app back at once. The database stays as it is. PINs, shared devices, passwords and emergency codes made meanwhile are kept and are not used by the old version. A salon that was closed in the new version would look open in the old one.
