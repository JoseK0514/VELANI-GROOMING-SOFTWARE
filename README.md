# PomBop

Software for pet grooming salons: a native iPhone app first, then a desktop
web app, both on one backend.

## Layout

| Folder | Holds |
| --- | --- |
| `contract/` | `openapi.yaml`, the only definition of the API. Generated; never edited by hand. |
| `backend/` | Next.js app: `/api/v1` routes, business rules, database migrations, tests. |
| `ios/` | The iPhone app (SwiftUI). The Xcode project is added from a Mac. |
| `web/` | The same app in a browser (Next.js). It calls the same API and holds no rules of its own. See `web/README.md`. |
| `docs/` | Decisions, one short file each, and how the environments are set up. |

## Run the backend

It needs Node 22 and PostgreSQL 16 or later (staging and the automated checks run 17) running locally with a `velani_test`
database owned by a `postgres` user whose password is `postgres`.

```bash
cd backend
npm install
cp .env.example .env
npm test
```

`npm test` applies the migrations and creates the two login roles the tests
connect with: `velani_app` for salon data and `velani_auth` for sign-in. To start the server afterwards:

```bash
npm run dev
```

Then open `http://localhost:3000/api/v1/health`.

## Signing in

One person, one account, several ways in: an emailed code, a password, an
emergency code, or a PIN on a device their salon shares. Passwords, PINs,
emergency codes and device tokens are kept only as hashes, in the `sign_in`
schema, which the API's ordinary role cannot read. Decisions 0003, 0017 and
0018 say how each one works and what leaving, closing and deleting do.
`docs/reviewer-access.md` says how to make the salon Apple's reviewers use.

## Checks

Every push and pull request that touches the backend or the contract runs
lint, type checking, the contract check, the tests and a production build.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests against a real PostgreSQL database. |
| `npm run contract` | Regenerates `contract/openapi.yaml` from the validation schemas. |
| `npm run contract:check` | Fails if the committed contract is out of date. |
| `npm run db:migrate` | Applies pending migrations using `MIGRATION_DATABASE_URL`. |
| `npm run daily` | Runs the daily job once: erases salons closed for 30 days and forgotten uploads. See `docs/environments.md`. |
| `npm run reviewer-salon` | Makes or resets the salon for Apple's reviewers. See `docs/reviewer-access.md`. |

## Rules that hold everywhere

- Business rules run only on the server.
- Every table that holds salon data carries a `business_id` and a row-level
  security policy. The API reaches that data only through `withBusiness`.
- The API's database role cannot bypass row-level security. Migrations run
  with a separate owner connection that the running app never has.
- No secret is committed. `backend/.env.example` holds local test values only.
