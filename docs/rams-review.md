# What to review with Rams

This lists every file of interface code, in the order worth reviewing. No Rams
review has run on any of it: the account connected to the session that wrote it
had no credits left.

## Rules

They come from the owner and from `CLAUDE.md`.

- Send only interface code: the files listed below. Never send `backend/`,
  `contract/`, credentials, configuration or customer information.
- Use `quick_review`, with `via` set to `rules` where the tool accepts it.
  A scored `review_files` run or a whole-repository review needs the owner's
  approval first. Do not buy credits or start a trial or subscription.
- Review one group at a time, in this order. If the credits run out, stop and
  write down which groups were not reviewed.
- Read each finding before acting on it. Do not apply a generated patch
  without reading it, and do not weaken accessibility to make a finding go
  away.
- If a check does not run, say so. Never write that Rams passed when it did
  not run.

## 1. Shared parts

Every screen is built from these, so a problem here repeats on every screen.

iPhone, in `ios/VelaniGroom/Design`: `Palette.swift`, `Metrics.swift`,
`PrimaryButtonStyle.swift`, `StatusNote.swift`, `PawProgress.swift`,
`Wordmark.swift`, `FactRow.swift`, `FormParts.swift`, `InfoButton.swift`.
In `ios/VelaniGroom/Motion`: `Motion.swift`, `MotionViews.swift`.

Web: `web/src/app/globals.css`, `web/src/app/info.css`,
`web/src/app/motion.css`, `web/src/ui/parts.tsx`, `web/src/ui/info.tsx`,
`web/src/ui/motion.tsx`, `web/src/ui/icons.tsx`.

## 2. Pickup and payment

iPhone, in `ios/VelaniGroom/Payments`: `MoneySheet.swift`, `PaymentForm.swift`,
`PaymentParts.swift`, `VisitMoneyView.swift`.

Web: `web/src/ui/payments.tsx`, `web/src/app/payments.css`.

## 3. Today and the visit

iPhone: `Shell/MainTabs.swift`, `Today/TodayView.swift`, `Today/DayParts.swift`,
`Today/VisitView.swift`, `Today/VisitSheets.swift`, all in `ios/VelaniGroom`.

Web, in `web/src/ui`: `app.tsx`, `shell.tsx`, `rooms.tsx`, `today.tsx`,
`visit.tsx`.

## 4. Sign-in and the way into a salon

iPhone, in `ios/VelaniGroom`: `Entry/EntryPage.swift`,
`SignIn/SignInView.swift`, `Salon/InvitationView.swift`,
`Salon/NoSalonView.swift`, `Salon/CreateSalonView.swift`,
`Salon/SalonPickerView.swift`, `Shell/SessionView.swift`.

Web, in `web/src/ui`: `entry.tsx`, `loader.tsx`, `loadFailed.tsx`.

## 5. Calendar and booking

iPhone, in `ios/VelaniGroom/Booking`: `CalendarView.swift`,
`NewBookingView.swift`, `BookingParts.swift`, `VisitChangesView.swift`,
`ActionRows.swift`, `WalkInButton.swift`.

Web: `calendar.tsx`, `newBooking.tsx`, `bookingParts.tsx`, `visitChanges.tsx`,
`actionRows.tsx`, `walkIn.tsx` in `web/src/ui`, and `web/src/app/booking.css`.

## 6. Clients and pets

iPhone, in `ios/VelaniGroom/Clients`: `ClientsView.swift`, `ClientPage.swift`,
`PetPage.swift`, `ClientFormViews.swift`, `ClientSheets.swift`,
`PetSheets.swift`, `SignSheet.swift`, `ClientsFiles.swift`,
`ClientsParts.swift`.

Web: `clients.tsx`, `clientsPage.tsx`, `clientsPet.tsx`, `clientsForms.tsx`,
`clientsFiles.tsx`, `clientsSign.tsx`, `clientsParts.tsx` in `web/src/ui`, and
`web/src/app/clients.css`.

## 7. Salon setup and More

iPhone: `Shell/MoreView.swift`, and in `ios/VelaniGroom/Setup`:
`SetupSections.swift`, `SetupPages.swift`, `SetupSheets.swift`,
`SetupServiceSheets.swift`, `SetupTeamPages.swift`, `SetupTeamSheets.swift`,
`SetupParts.swift`, `SetupSaving.swift`.

Web: `setup.tsx`, `setupSheets.tsx`, `setupParts.tsx` in `web/src/ui`, and
`web/src/app/setup.css`.

## Do not send

Any file not listed above. They hold decisions, words, sample people or the
calls to the server: on the iPhone `API`, `Account`, `Gallery`, `Resources` and
every `*Model`, `*API`, `*Words`, `*Draft`, `Scripted*` and `Sample*` file; on
the web `src/core`, `src/server`, `src/api`, `src/scenes`, `src/proxy.ts`.

## Seeing the screens

A finding is confirmed on the screen, not only in the code.

Web: start a build with scenes on and open `/scenes/<name>`, with `?lang=es`
for Spanish. The names are in `web/src/scenes`. `web/README.md` has the
commands.

iPhone: on a Mac, a debug build opens one state with a launch argument such as
`-scene signInWrongCode`. The names are in `ios/scripts/scenes`. Each iPhone
build on GitHub also saves pictures in English and light, Spanish and dark, the
largest text, the smallest iPhone and with the keyboard open. They are attached
to the run as `pictures-<group>`.

## Decisions a finding must not undo

The owner made these. If Rams argues against one, record the finding and leave
the code.

- The brand orange is `#EC6A24`, and a label on it is black. It is used
  sparingly.
- No tinted pill buttons, and no summary lines joined by dots.
- An unavailable button stays easy to read.
- Every screen adapts to light and dark, and has no switch for it.
- Spanish addresses the reader as "usted".
- Loading, error and empty states are written for this app. No generic spinners
  or alerts.
- Longer explanations sit behind one (i) for each screen.
- In a line that says what was saved or what went wrong, only the mark has
  color. The first sentence is bold and the rest is quieter.
- Few drawn moments, and none when the person asked for less movement.
- Text uses the system text styles, so it grows with the person's text size.

## Where findings go

Write them to `docs/rams-findings.md`, grouped by screen. For each one: the
file and line, what Rams said, whether you saw it on the screen, and whether it
is confirmed, already decided by the owner, or wrong. List the files that were
reviewed and the ones that were not.
