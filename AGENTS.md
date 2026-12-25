# For coding agents

- The project's rules are in `CLAUDE.md`. They apply to every agent.
- The list of interface files to review with Rams, and the rules for doing
  it, is in `docs/rams-review.md`.
- The iPhone app is described in `ios/README.md`, the server in `README.md`,
  and the decisions behind both in `docs/decisions/`.
- The repository is public. Never commit a secret, a connection string or
  customer information.

## Who changes what

The owner decided on 2026-12-25 that Claude finishes the whole project: the
server, the contract, the iPhone app and the merges to `main`.

- Another agent reviews and reports. It does not change `backend/`,
  `contract/`, `ios/` or `main` unless the owner assigns it that work.
- Findings go in a file the owner passes on, or in `docs/rams-findings.md`
  for a Rams review. Give the path and line for each one.
- A push to `main` deploys the server to staging. Production needs the
  owner's approval each time.

## iPhone and web together

The owner decided on 2026-12-25 that a feature is done only when it works on
the iPhone and on the web. The full rule is in `CLAUDE.md`. Review both when
you review a feature.

