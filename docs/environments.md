# Environments

| Environment | Runs on | Database | Deploys when |
| --- | --- | --- | --- |
| Development | A developer's machine | Local PostgreSQL | Never |
| Staging | Vercel project `velani-grooming-staging` | Neon project `velani-grooming-staging` | Every push to `main` |
| Production | Not created yet | Not created yet | Not yet |

## How a deployment works

The build runs `npm run build:deploy`, which applies pending migrations with
the owner connection and then builds the app. A migration that fails stops the
build, so the previous deployment keeps serving.

The running app never has the owner connection. It connects as a login role
that is a member of `app_api`, owns no tables and cannot bypass row-level
security.

## Variables

Both are set in the hosting project, never in the repository.

| Variable | Used by | Connects as |
| --- | --- | --- |
| `DATABASE_URL` | The running app | The restricted login role, through the connection pooler |
| `MIGRATION_DATABASE_URL` | The build step only | The database owner, directly |

## Creating the login role for a new environment

Done once per database, by hand, because it carries a password. Create the
role with SQL, not from the Neon console: a role created in the console joins
`neon_superuser`, which bypasses row-level security.

```sql
CREATE ROLE velani_api LOGIN PASSWORD '<generated>'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE app_api;
```

Then check it:

```sql
SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'velani_api';
```

Both must be `false`.

## Not set up yet

- Preview deployments have no database. Each pull request should get its own
  database branch; until then a preview builds but its health check answers 503.
- Staging sits behind Vercel sign-in. The iPhone app needs a domain before it
  can call it.
