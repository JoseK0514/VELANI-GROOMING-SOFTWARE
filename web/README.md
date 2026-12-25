# PomBop on the web

The same app as the iPhone, in a browser: sign-in, Today and the steps of a
visit from arrival to ready. It runs at `app.velanigroom.com` (staging at
`app-staging.velanigroom.com`) and talks to the same API as the iPhone app.

Decision record: `docs/decisions/0009-web-app.md`.

## How it is put together

- `src/core` holds each screen's decisions as plain TypeScript classes, ported
  one for one from the Swift models. They have no React in them, so the tests
  run without a browser.
- `src/ui` holds the screens. A screen reads its model and draws it.
- `src/server/apiProxy.ts` is the only code that sees the session. The browser
  calls `/api/v1/...` on the web's own address; the proxy adds the session from
  a cookie the page's scripts cannot read and passes the call to the API.
- `src/words` holds the Spanish. `shared.es.json` comes from the iPhone app's
  catalog; the files in `web/` hold the few phrases only the web uses.
- `src/scenes` shows one screen in one state from made-up data, for pictures
  and reviews. Only a server started with `SCENES=1` serves them.

## Settings

| Name | What it is |
| --- | --- |
| `API_ORIGIN` | The API's address, such as `https://api-staging.velanigroom.com`. |
| `FILES_ORIGIN` | Where the API keeps photos and documents: the scheme and host of the API's `FILES_ENDPOINT`, nothing after it. The browser sends and fetches files there. |
| `WEB_PROXY_SECRET` | At least 32 characters, the same value the API has. With it the API trusts the visitor's address the web passes on, so sign-in limits count per person and not per server. Keep it out of the repository. |
| `SCENES` | `1` serves `/scenes/<name>`. Leave it unset in production. |

## Commands

Run these in `web/`.

```bash
npm ci
```

```bash
npm run dev
```

The checks CI runs:

```bash
npm run lint && npm run typecheck && npm run contract:check && npm run words:check && npm test && npm run build
```

After the contract changes, write the server's types again:

```bash
npm run contract
```

After the iPhone catalog changes, or a phrase is added on the web, write the
Spanish again. A phrase that exists only on the web goes in
the matching file in `src/words/web` by hand first.

```bash
npm run words
```

## The whole thing in a browser

`npm run end-to-end` starts the real server and this app on this machine,
against a database it creates, and walks through sign-in, creating a salon,
booking a pet, the steps to ready and signing out. It needs PostgreSQL on
localhost, both apps built and Playwright with Chromium. No email leaves the
machine: a stand-in keeps the sign-in code in a file.

```bash
npm run end-to-end
```

## Pictures and walk-throughs

Start a build with scenes on, then take a picture of every scene at five
sizes and languages, or walk the scenes with a mouse and a keyboard.

```bash
SCENES=1 npx next start -p 3100
```

```bash
node scripts/pictures.mjs http://localhost:3100 /tmp/web-pictures
```

```bash
node scripts/walk.mjs http://localhost:3100
```

## The brand

`src/brand` holds the supplied artwork: the PomBop logo and Velo, espresso for a
light page and ivory for a dark one. `src/core/brand.ts` has the name and the sizes,
`src/ui/brand.tsx` draws them, and the colors are at the top of `globals.css`. The
files are never redrawn or recolored; `tests/brand.test.ts` fails when one changes.
