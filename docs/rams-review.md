# What to review with Rams

This lists every piece of interface built so far, in the order worth
reviewing. No Rams review has run on any of it: the account connected to the
session that wrote it had no credits left.

## Rules

They come from the owner and from `CLAUDE.md`.

- Send only interface code: the files listed below. Never send `backend/`,
  `contract/`, credentials, configuration or customer information.
- Use `quick_review`, with `via` set to `rules` where the tool accepts it.
  A scored `review_files` run or a whole-repository review needs the owner's
  approval first.
- Read each finding before acting on it. Do not apply a generated patch
  without reading it, and do not weaken accessibility to make a finding go
  away.
- After a fix, run `verify_fixes` and look at the screen itself. A Rams result
  is one input.
- If a check does not run, say so.

## 1. The design system

Eight files. Every screen is built from these, so a problem here repeats on
every screen.

- `ios/VelaniGroom/Design/Palette.swift`: colors, each with a light and a dark value
- `ios/VelaniGroom/Design/Metrics.swift`: spacing and sizes
- `ios/VelaniGroom/Design/PrimaryButtonStyle.swift`: the orange button and its unavailable state
- `ios/VelaniGroom/Design/StatusNote.swift`: the line that reports an error, a warning or a success
- `ios/VelaniGroom/Design/PawProgress.swift`: the paw shown while the app waits for the server
- `ios/VelaniGroom/Design/Wordmark.swift`: the VELANI mark
- `ios/VelaniGroom/Design/FactRow.swift`: a label with its value
- `ios/VelaniGroom/Design/FormParts.swift`: a choice in a list, an amount with minus and plus, the foot of a screen with its one button, and the layout of a sheet

## 2. Sign-in and the way into a salon

Seven files. These are the first real screens.

- `ios/VelaniGroom/Entry/EntryPage.swift`: the layout, field, link and card these screens share
- `ios/VelaniGroom/SignIn/SignInView.swift`: email, then the eight-digit code
- `ios/VelaniGroom/Salon/InvitationView.swift`: accept or decline an invitation
- `ios/VelaniGroom/Salon/NoSalonView.swift`: a person no salon has invited
- `ios/VelaniGroom/Salon/CreateSalonView.swift`: create a salon
- `ios/VelaniGroom/Salon/SalonPickerView.swift`: choose between several salons
- `ios/VelaniGroom/Shell/SessionView.swift`: launch, and no connection at launch

## 3. Today and the tabs

Seven files. Today is the first screen of the salon itself.

- `ios/VelaniGroom/Shell/MainTabs.swift`: the four tabs
- `ios/VelaniGroom/Shell/MoreView.swift`: the account, switching salon and signing out
- `ios/VelaniGroom/Today/TodayView.swift`: the day, what needs attention, and the states with no list
- `ios/VelaniGroom/Today/DayParts.swift`: the row for one pet, group titles and the card of rows
- `ios/VelaniGroom/Today/VisitView.swift`: one visit and its next step
- `ios/VelaniGroom/Today/VisitSheets.swift`: the sheets for the price, the outcome, an undone check-in and an owner's start with something missing
- `ios/VelaniGroom/Today/DayWords.swift`: the wording of statuses, times and money (no layout)

## 4. Debug only

Four files that never reach a customer. Review them last, or skip them.

- `ios/VelaniGroom/Gallery/DesignGallery.swift`
- `ios/VelaniGroom/Gallery/DebugScene.swift`
- `ios/VelaniGroom/Gallery/SampleDay.swift`
- `ios/VelaniGroom/App/VelaniGroomApp.swift`

## 5. The prototype

- `design/prototype/index.html`

One HTML file with its styles inside. It holds the screens not yet built in
SwiftUI: pickup and payment, Calendar and Clients. Today and the steps from
arrival to ready are built, so review the Swift files for them. Read
`design/prototype/README.md` first.

## 6. The web app

The same screens in a browser. Send these, in this order:

- `web/src/app/globals.css`: every color, size and layout rule.
- `web/src/ui/parts.tsx`: buttons, fields, notices, dialogs.
- `web/src/ui/entry.tsx`: sign-in, the invitation, no salon, create a salon.
- `web/src/ui/shell.tsx`: the sidebar, the rail, the tab bar and More.
- `web/src/ui/today.tsx`: Today.
- `web/src/ui/visit.tsx`: the visit and its four dialogs.
- `web/src/ui/icons.tsx` and `web/src/app/layout.tsx`.

Do not send `web/src/core`, `web/src/server`, `web/src/api` or
`web/src/proxy.ts`: they hold decisions, the session and the calls to the
server, not interface code.

To see the screens, start a build with scenes on and open
`/scenes/<name>`, with `?lang=es` for Spanish. The names are in
`web/src/scenes/scenes.tsx`. `web/README.md` has the commands.

## Not interface code

Do not send these. They hold each screen's decisions and the calls to the
server: every file in `ios/VelaniGroom/API` and `ios/VelaniGroom/Account`,
and every `*Model.swift`, `SalonDay.swift`, `SalonAPI.swift` and
`ScriptedSalon.swift`, `PriceDraft.swift` and `StepWords.swift`.

## Seeing the screens

Each build of the iPhone app on GitHub saves a picture of every state of
every screen, in English and light, Spanish and dark, and the largest text
size. They are attached to the latest `iPhone app` run on `main` as
`gallery-screenshots`.

```bash
gh run list --workflow "iPhone app" --branch main --limit 1
```

```bash
gh run download <run id> -n gallery-screenshots
```

On a Mac, a debug build opens one state with a launch argument such as
`-scene signInWrongCode`. The names are in `Gallery/DebugScene.swift`.

## Decisions a finding must not undo

The owner made these. If Rams argues against one, record the finding and
leave the code.

- The brand orange is `#EC6A24`, and a label on it is black.
- No tinted pill buttons, and no summary lines joined by dots.
- An unavailable button stays easy to read.
- Brand color is used sparingly. Every screen adapts to light and dark.
- Spanish addresses the reader as "usted".
- Loading, error and empty states are written for this app. No generic spinners or alerts.
- Text uses the system text styles, so it grows with the person's text size.

## Already known

- At the largest text size in Spanish, a long email address breaks across
  lines with a hyphen.
- Calendar and Clients are placeholders that say they are not built.
- A row on Today shows no time for "checked in" or "ready", because the
  server does not send one with the day.

## Where findings go

Write them to `docs/rams-findings.md`: the file and line, what Rams said,
whether you confirmed it on the screen, and what you changed.
