# Return record

**State: third candidate, with the corrections to Codex's Fleck and Rams assessment of `a44068d`.** It is READY FOR CODEX RAMS only when the handoff message says so and names this commit. Three results can exist only after the commit does, so the message carries them: the Xcode run, the iPhone pictures and the check of what would go to Apple. A change here would make another version.

| Field | Evidence |
| --- | --- |
| Source | `JoseK0514/VELANI-GROOMING-SOFTWARE`, branch `claude/exceptional-pass`. Base `a60b68d9922c65a49a4a4dcc336c9912c4c4e1b9`, which `main` has not moved from. The head SHA goes with the handoff message, as a file cannot name its own commit. Changed files: `git diff --name-only a60b68d <head>` |
| Environment | Server, web and database on one Linux machine, with made-up salons. iPhone logic and its network code on Linux with Swift 6.2.1. Nothing was deployed: staging still runs `a60b68d`. The contract is `contract/openapi.yaml` |
| UX | Today, visit and its steps, price, payment and pickup, calendar, booking and next visit, clients, pets and Groom Cards, review, More, account, sign-in, setup, Help, Privacy and Terms, on both apps. Before and after pictures go with the handoff message. No-coaching trial: **pending**, it needs a receptionist and a groomer who have not seen the app |
| Findings | `02-workflow-tracker.md`, `04-rams-findings.csv` (27 fixed, 2 duplicates, 48 not a defect with the reason), Codex's findings on `c6ff2cc` as C1 to C8 and on `9fe7c95` as PB01 to PB04, R304 and R306 in the workflow tracker, Claude's own findings after it as P1 to P7, all 311 flags in `08-rams-flags-9fe7c95.csv` (12 fixed, 81 duplicates, 214 not a defect, 4 that need a real iPhone), all 55 Fleck findings on `a44068d` in `09-fleck-55.csv` (29 fixed, 22 rejected, 4 deferred) and all 33 Rams flags on it in `10-rams-33.csv` (3 fixed, 29 rejected, 1 deferred), `05-authentication.csv` |
| Verification | Below |
| Apple | `03-apple-checklist.md` and `docs/app-review/`. Nothing was signed or uploaded |
| Dependencies | `06-rollout.md` and `docs/app-review/owner-list.md` |

## Verification

| Check | How to repeat it | Result on this version |
| --- | --- | --- |
| Server tests | `npm test` in `backend` | 1,418 passed, 2 skipped: they need real file storage. Run on `9fe7c95`; nothing in `backend` or `contract` has changed since |
| Server and web types, lint, build, contract | `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run contract:check` | Pass |
| Web unit tests | `npx vitest run` in `web` | 697 passed |
| Web walks in a real browser, English and Spanish, 160 px to desktop, light and dark, keyboard, reduced motion | `web/scripts/walk.mjs` | 165 passed in one run, none tried again |
| Web against the real server | `web/scripts/end-to-end/run.sh` | 112 checks passed, in four parts |
| iPhone network code against the real server | `ios/scripts/live-server/run.sh` | 24 passed |
| iPhone strings | `python3 scripts/check_strings.py` in `ios` | 1,547, all with Spanish |
| iPhone logic on Linux, without the screens | A copy of the sources that need no Apple framework, Swift 6.2 | 491 tests passed |
| iPhone build and unit tests in Xcode | `ios.yml` on GitHub, or Xcode on a Mac | In the handoff message. `a44068d` had 624 tests, all passed |
| iPhone pictures of every screen | The same run | In the handoff message. Those of `9fe7c95` were looked at: all that changed, and every one of a small iPhone with the largest text. They showed P1 in the workflow tracker, and those of `a18f2d1` showed P4 and P5, and those of `7245859` P6 |
| What would go to Apple, unsigned | `ios/scripts/preflight.sh` | In the handoff message. Codex ran it on `9fe7c95` and it passed |
| Migration `0009` on a database of `a60b68d` with data | `06-rollout.md` | Every earlier row unchanged. The server has not changed since `9fe7c95` |
| Web accessibility rules, WCAG 2.2 A and AA, on all 367 scenes at phone size, light in English and dark in Spanish | axe-core 4, once each page has settled | Two states of a moment left as they are: the estimate is dimmed while a new one is read, and a form is locked while it saves. The rule that compares a calendar day's number with its spoken name also reports: the name says the whole date, which holds that number |
| Rams | Codex | **Not run by Claude.** José asked for a Rams quick review of every changed UI file. The tool answered that the 15 free reviews of the account are used up and checked nothing. No plan was bought. Its free recheck of earlier flags did run, on the three flags that were fixed (R15, R28, R29), with the flagged part of each file and not the whole file: all three came back fixed. That is not a review of the changed files |

## Not proven

- Face ID, VoiceOver, the camera, a call and a poor connection on a real iPhone.
- Emails and files through the real providers. Local stand-ins were used.
- Expiry after real time. The tests move the clock.
- The Spanish, read by a groomer from Puerto Rico.
- Anything on staging or production.
