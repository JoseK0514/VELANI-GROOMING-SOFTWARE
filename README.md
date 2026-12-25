# VELANI Grooming Software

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

## Checks

Every push and pull request that touches the backend or the contract runs
lint, type checking, the contract check, the tests and a production build.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests against a real PostgreSQL database. |
| `npm run contract` | Regenerates `contract/openapi.yaml` from the validation schemas. |
| `npm run contract:check` | Fails if the committed contract is out of date. |
| `npm run db:migrate` | Applies pending migrations using `MIGRATION_DATABASE_URL`. |

## Rules that hold everywhere

- Business rules run only on the server.
- Every table that holds salon data carries a `business_id` and a row-level
  security policy. The API reaches that data only through `withBusiness`.
- The API's database role cannot bypass row-level security. Migrations run
  with a separate owner connection that the running app never has.
- No secret is committed. `backend/.env.example` holds local test values only.
