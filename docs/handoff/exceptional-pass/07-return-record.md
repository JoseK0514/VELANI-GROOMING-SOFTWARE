# Return record

**State: not yet READY FOR CODEX RAMS.** The corrections to Codex's review are in and tested on both apps. The iPhone pictures of this version and the check of what would go to Apple are left. Those lines say **open**.

| Field | Evidence |
| --- | --- |
| Source | `JoseK0514/VELANI-GROOMING-SOFTWARE`, branch `claude/exceptional-pass`. Base `a60b68d9922c65a49a4a4dcc336c9912c4c4e1b9`, which `main` has not moved from. The head SHA goes with the handoff message, as a file cannot name its own commit. Changed files: `git diff --name-only a60b68d <head>` |
| Environment | Server, web and database on one Linux machine, with made-up salons. iPhone logic and its network code on Linux with Swift 6.2.1. Nothing was deployed: staging still runs `a60b68d`. The contract is `contract/openapi.yaml` |
| UX | Today, visit and its steps, price, payment and pickup, calendar, booking and next visit, clients, pets and Groom Cards, review, More, account, sign-in, setup, Help, Privacy and Terms, on both apps. Before and after pictures: **open** for the iPhone. No-coaching trial: **pending**, it needs a receptionist and a groomer who have not seen the app |
| Findings | `02-workflow-tracker.md`, `04-rams-findings.csv` (27 fixed, 2 duplicates, 48 not a defect with the reason), Codex's findings on `c6ff2cc` as C1 to C8 in the workflow tracker, `05-authentication.csv` |
| Verification | Below |
| Apple | `03-apple-checklist.md` and `docs/app-review/`. Nothing was signed or uploaded |
| Dependencies | `06-rollout.md` and `docs/app-review/owner-list.md` |

## Verification

| Check | How to repeat it | Result after the corrections to Codex's review |
| --- | --- | --- |
| Server tests | `npm test` in `backend` | 1,418 passed, 2 skipped: they need real file storage |
| Server and web types, lint, build, contract | `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run contract:check` | Pass |
| Web unit tests | `npx vitest run` in `web` | 652 passed |
| Web walks in a real browser, English and Spanish, 160 px to desktop, light and dark, keyboard, reduced motion | `web/scripts/walk.mjs` | 155 passed |
| Web against the real server | `web/scripts/end-to-end/run.sh` | 112 checks passed, in four parts |
| iPhone network code against the real server | `ios/scripts/live-server/run.sh` | 24 passed |
| iPhone strings | `python3 scripts/check_strings.py` in `ios` | 1,501, all with Spanish |
| iPhone logic on Linux, without the screens | A copy of the sources that need no Apple framework, Swift 6.2 | 471 tests passed |
| iPhone build and unit tests in Xcode | `ios.yml` on GitHub, or Xcode on a Mac | 600 tests in 78 suites passed on `60ae419`, GitHub run 51969630838 |
| iPhone pictures of every screen | The same run | **open**: being taken, and then looked at |
| What would go to Apple, unsigned | `ios/scripts/preflight.sh` | **open** for this version |
| Migration `0009` on a database of `a60b68d` with data | `06-rollout.md` | Every earlier row unchanged |
| Rams | Codex | Not run by Claude in this pass |

## Not proven

- Face ID, VoiceOver, the camera, a call and a poor connection on a real iPhone.
- Emails and files through the real providers. Local stand-ins were used.
- Expiry after real time. The tests move the clock.
- The Spanish, read by a groomer from Puerto Rico.
- Anything on staging or production.
