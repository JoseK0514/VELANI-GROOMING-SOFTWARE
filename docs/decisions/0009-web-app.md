# 0009. The web app

## Decision

VELANI Groom also runs in a browser, at `app.velanigroom.com`. The web has
what the iPhone has: sign-in, Today and the steps of a visit from arrival to
ready. From pickup and payment on, each feature ships on both at once.

The owner chose these:

- **A sidebar on the left** on a computer. A tablet gets a narrow rail of
  icons, and a phone browser gets the same four tabs as the app.
- **A visit opens beside the list** on a wide screen, so the day stays in
  view. On a narrow screen the visit takes the list's place.
- **Computer, tablet and phone browser** all work.
- **Each person signs in** with their own email and code. A shared front-desk
  computer has a "Switch person" link. A session lasts 30 days of use.
- **The address is `app.velanigroom.com`,** with staging at
  `app-staging.velanigroom.com`.

The app decides these:

- **The web is a second client of the same API.** It has no database access
  and no rules of its own. The roles, the steps a person may take and the
  prices all come from the server, as on the iPhone.
- **The browser never holds the session.** The page calls `/api/v1/...` on
  the web's own address. A small proxy on the web's server keeps the session
  in a cookie that scripts cannot read (`HttpOnly`, `Secure`,
  `SameSite=Strict`, `__Host-` prefix), adds it to the call and removes it
  from the sign-in answer before the page sees it.
- **A request that changes something must come from the web's own pages.**
  The proxy refuses one whose origin is another site.
- **Sign-in limits still count per person.** The proxy passes the visitor's
  address to the API with a secret both servers share. The API trusts that
  address only when the secret matches. Without it every visitor would look
  like the web server and share one limit.
- **The pages allow only their own scripts.** Each page carries a content
  security policy with a fresh nonce, refuses to be framed and loads nothing
  from another site.
- **The same decisions in the same words.** Each Swift model has a
  TypeScript twin with the same tests. The Spanish comes from the iPhone
  app's catalog, and a check fails the build when a phrase on the web has
  none.
- **After a step, Today reads the day again** on both apps. The list shows
  the visit where it now stands at once; the places taken and what needs
  attention come from the server a moment later.
- **A phone number shows the way people write it,** such as
  `(787) 555-0163`, on both apps.

## Why

A salon's front desk works at a computer, and an owner checks the day from
whatever is at hand. Two apps that disagree about a rule or a word would
teach staff to distrust one of them, so the web repeats the iPhone's
decisions and wording and is tested against the same cases.

A session a page's scripts can read is one bad script away from being
stolen. A front-desk computer is shared and stays open all day, so the
session lives where scripts cannot reach it, and one person can hand the
computer to the next without sharing an account.

## What it costs

- One more app to deploy and keep level with the iPhone. The rule in
  `CLAUDE.md` holds a feature back until both pass.
- A call from the browser makes two hops, the web's server and then the API.
- Calendar, Clients and the rest of More say they are not built, as on the
  iPhone.

## How it is checked

- Unit tests for every model, the proxy and the calls to the server.
- `npm run end-to-end` drives a browser against the real server and a real
  database: sign-in with a code, a salon, a booking, the steps to ready,
  sign-out, where the session lives and a refused request from another site.
- Scenes show every state of every screen. A script takes a picture of each
  at five sizes and languages, and another walks them with a mouse and a
  keyboard.
