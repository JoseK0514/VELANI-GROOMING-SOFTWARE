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

The owner role must have `BYPASSRLS`. One function, `my_invitations()`, runs
as the owner to show a person the salons that invited them, which they cannot
read yet. The migration that creates it stops if the owner lacks that right.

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
| `FILES_ENDPOINT` | The running app, for files | The address of the private file storage, which speaks the S3 protocol |
| `FILES_REGION` | The running app, for files | The storage's region, such as `us-east-1` |
| `FILES_BUCKET` | The running app, for files | The private bucket that holds documents, photos and signatures |
| `FILES_ACCESS_KEY_ID` | The running app, for files | The id of a storage key that can read and write that bucket and nothing else |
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
- Nothing removes a file that was uploaded and never filed. The storage
  accepts rules that expire old files and does not act on them yet, so a
  sweep of files no record keeps is a job to add.
