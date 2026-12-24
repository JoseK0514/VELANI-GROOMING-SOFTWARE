# 0001. Salon data is isolated by the database

## Decision

Every table that holds salon data has a `business_id` column and a row-level
security policy that compares it to `current_business_id()`. The API sets the
business once per transaction through `withBusiness` and connects with a role
that owns no tables and cannot bypass row-level security.

## Why

A filter written in application code protects only the queries that remember
to use it. A policy in the database protects every query, including one
written with a mistake. One salon reading another's customers is the failure
this product cannot have, so the guarantee sits at the lowest layer.

## Consequences

- Two connection strings exist. `DATABASE_URL` is the restricted role the app
  runs with. `MIGRATION_DATABASE_URL` is the owner, used only for migrations.
- A query made outside `withBusiness` sees no salon rows. That is the intended
  failure: empty, never someone else's data.
- Each migration grants `app_api` only what a table needs. Append-only history
  tables get `SELECT` and `INSERT`, never `UPDATE` or `DELETE`.
- `backend/tests/isolation.test.ts` proves the pattern on a scratch table.
  From milestone 1, the same checks run against every real table.
- `users` is the one table that belongs to no salon. A person reads only
  their own row. Before a salon is chosen, `withUser` lets a signed-in person
  read their own memberships and the salons they belong to, and nothing else.
