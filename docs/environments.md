# Environments

| Environment | Runs on | Database | Deploys when |
| --- | --- | --- | --- |
| Development | A developer's machine | Local PostgreSQL | Never |
| Staging | Vercel project `velani-grooming-staging` | Neon project `velani-grooming-staging` | Every push to `main` |
| Production | Not created yet | Not created yet | Not yet |

## Addresses

The domain is `velanigroom.com`. Its DNS is managed in Vercel.

| Address | What it is |
| --- | --- |
| `https://api-staging.velanigroom.com/api/v1` | The staging API |
| `codes@velanigroom.com` | The sender of sign-in codes. The domain is verified in Resend. |
| `velanigroom.com`, `api.velanigroom.com` | Kept for production. They point at nothing yet. |

## How a deployment works

The build runs `npm run build:deploy`, which applies pending migrations with
the owner connection and then builds the app. A migration that fails stops the
build, so the previous deployment keeps serving.

The owner role must have `BYPASSRLS`. A few functions run as the owner because
no login role may do what they do: showing a person the salons that invited
them, changing an email, leaving a salon, deleting an account and erasing a
closed salon. Each does that one thing. The migration that creates the first
of them stops if the owner lacks that right.

The running app never has the owner connection. It connects as a login role
that is a member of `app_api`, owns no tables and cannot bypass row-level
security.

## Variables

All are set in the hosting project, never in the repository.

| Variable | Used by | What it is |
| --- | --- | --- |
| `DATABASE_URL` | The running app | The restricted login role for salon data, through the connection pooler |
| `AUTH_DATABASE_URL` | The running app, for sign-in only | The sign-in login role, through the connection pooler |
| `AUTH_SECRET` | The running app, for sign-in only | At least 32 random characters that sign session tokens. Each environment has its own. |
| `RESEND_API_KEY` | The running app, to send sign-in codes and invitations | A Resend key that can only send |
| `SIGN_IN_EMAIL_FROM` | The running app, to send sign-in codes and invitations | The sender, such as `PomBop <codes@example.com>`, on a domain verified in Resend |
| `WEB_APP_URL` | The running app, for invitations | The web app's address, such as `https://app-staging.velanigroom.com`. The invitation links to it. Without it the email carries no link. |
| `CRON_SECRET` | The running app, for the daily job | At least 32 random characters that the scheduler sends as `Authorization: Bearer`. Without it the job's address answers 404. |
| `FILES_ENDPOINT` | The running app, for files | The address of the private file storage, which speaks the S3 protocol |
| `FILES_REGION` | The running app, for files | The storage's region, such as `us-east-1` |
| `FILES_BUCKET` | The running app, for files | The private bucket that holds documents, photos and signatures |
| `FILES_ACCESS_KEY_ID` | The running app, for files | The id of a storage key that can read, write, list and delete in that bucket and nothing else |
| `FILES_SECRET_ACCESS_KEY` | The running app, for files | The secret of that key. Each environment has its own. |
| `MIGRATION_DATABASE_URL` | The build step only | The database owner, directly |

Without the two email variables the app runs, and asking for a sign-in code
or sending an invitation answers 503. Without all five file variables the app runs, and opening an
upload, filing a file or asking to view one answers 503.

## File storage

Staging keeps files in Neon object storage, in the bucket `salon-files` on
the staging database branch. The bucket is private: nothing reads or writes
it without an address the API signed. The storage key is scoped to that
branch. Production gets its own bucket and its own key.

To run the tests that talk to the real bucket, set the five `FILES_`
variables in the shell and run `npx vitest run tests/storage.live.test.ts`.
Without them those tests are skipped.

## Steps the owner still takes in hosting

- **The sender's name.** `SIGN_IN_EMAIL_FROM` still says `VELANI <…>` in
  staging. Change it to `PomBop <…>` and keep the address. Every subject and
  text already says PomBop.
- **The daily job.** Nothing runs it yet. See below.

## The daily job

Once a day the server erases the salons that closed more than 30 days ago,
rows and files, and removes uploads no record took in seven days. It also
clears old codes, sessions and counters. **No schedule is switched on.** Until
one is, a closed salon stays in the database after its 30 days, though nobody
can open it.

To switch it on:

1. Set `CRON_SECRET` to a new random value of at least 32 characters.
2. Check that the storage key can list and delete files, not only read and write.
3. Have a scheduler send `GET /api/v1/cron/daily` once a day with
   `Authorization: Bearer <CRON_SECRET>`. A Vercel cron job sends that header
   by itself. It answers `{"erasedSalons": 0, "forgottenFiles": 0}`.

Run it once by hand first with `npm run daily` in `backend`, with the
environment of the running app. It erases for good. A run that stops halfway
is finished by the next one. With a closed salon to erase and no file storage
configured it answers with an error, so that no file is left without a record.
A part that fails does not stop the others. The job then answers 500, and the
log names the part and the salon's id, so have the scheduler report a failure.

## Creating the login roles for a new environment

Done once per database, by hand, because they carry passwords. Create the
roles with SQL, not from the Neon console: a role created in the console joins
`neon_superuser`, which bypasses row-level security.

```sql
CREATE ROLE velani_api LOGIN PASSWORD '<generated>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE app_api;

CREATE ROLE velani_auth LOGIN PASSWORD '<generated>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE app_auth;
ALTER ROLE velani_auth SET search_path = sign_in;
```

`velani_api` reads and writes salon data and cannot reach the `sign_in` schema.
`velani_auth` reaches the `sign_in` schema and nothing else. Its search path is
set on the role, not in the connection string, because a pooled connection
ignores connection options.

Then check them:

```sql
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles
WHERE rolname IN ('velani_api', 'velani_auth');
```

Both flags must be `false` for both roles.

## Not set up yet

- Preview deployments have no database. Each pull request should get its own
  database branch; until then a preview builds but its health check answers 503.
