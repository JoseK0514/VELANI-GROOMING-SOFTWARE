# VELANI Groom interface review

Reviewed `ac897c1fe9c7cbba8533c5504fc1f5e0bc60ce7d` on 25 December 2026, following [the review guide](rams-review.md).

**9 confirmed findings** · 7 from Rams and 2 from separate walkthroughs. Of 42 Rams flags, 2 reflect owner decisions and 33 are wrong as stated. Rams labeled every flag serious. The table records my assessment of each claim.

## What to address first

1. Keep the pickup amount warning visible while the person is typing. Submitting an invalid amount does bring the warning back into view.
2. Give the person a chance to reconsider declining a salon invitation. Expose the phone number before a call and distinguish pending setup steps. Check that VoiceOver announces each pet size with its price fields.
3. Keep keyboard focus visible when a sheet opens, a contact saves or an appointment changes. Check that focus reaches the confirmation after the original button disappears.

## How I checked

I submitted the 87 listed UI files in seven ordered `quick_review` calls with `via: "rules"`. All seven returned `ran: true`. The connector returned group results and no per-file scores or mode echo. The file inventory records submissions in successful calls, not individual passes. No other code, configuration, credentials or customer records went to Rams.

- The production web build compiled locally. All 326 unit tests passed. In Chromium 151, 94 of 95 repository walkthroughs passed. The remaining test at `web/scripts/walk.mjs:184–190` expected the Spanish wrong-code note to exceed 568 px at 200% text. It measured 556.7 px. At 320 × 420 and 200%, and at 320 × 568 and 250%, the oversized note started within 1 px of the viewport top. The original test remains failed. I did not change its assertion.
- Targeted checks included keyboard focus, reduced motion, English and Spanish, and phone, tablet and desktop widths. The web checks used the existing local Chromium headless binary with Playwright. The language startup check blocked API requests.
- I built the commit's iPhone Debug app with Xcode 27.2 in a separate directory. I compared screenshots and AXe accessibility trees from an isolated iPhone 17 simulator running iOS 27.0. Selected scenes were also checked in Spanish, dark mode and the largest accessibility text size.

Screen evidence refers to the named synthetic scenes at this commit. Web scenes use `/scenes/<name>` and iPhone scenes use `-scene <name>`. “Wrong” applies to the stated claim. Where a claim extrapolates beyond the evidence, the row gives the boundary. I did not listen to VoiceOver, test third-party password managers or use a physical phone. A snapshot of an accessibility label does not establish what is spoken during a live update. [Decision 0014](decisions/0014-motion.md) allows opacity fades with reduced motion.

## Rams findings by screen

### 1. Shared parts

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `web/src/app/globals.css:783` | The focused sheet title loses its outline. | Yes. In `visit`, open Confirm price with Enter. Focus goes to the heading with no outline on desktop and on the Spanish mobile layout. Tab shows a 2 px ring on the next control. The heading is a temporary focus stop. | **Confirmed** |
| `ios/VelaniGroom/Design/PrimaryButtonStyle.swift:37` | The press animation ignores Reduce Motion. | No press timing measured. Only opacity changes, for 0.12 s. Decision 0014 allows fading under Reduce Motion. The timing differs from the shared 0.18 s fade, but this is not a moving drawing. | **Already decided by the owner** |
| `web/src/app/info.css:2` | The information button has no visible keyboard focus. | No. Tab in `infoInSheet` draws a 2 px ring before opening and again after Escape. It comes from the global rule at `globals.css:130`. | **Wrong** |
| `ios/VelaniGroom/Design/Palette.swift:36` | Black and white text cannot adapt to appearance or contrast. | No loss of legibility seen. The dynamic provider at lines 19–23 switches normal text between black and white. It has no extra Increase Contrast variant, but the pair already uses the extremes. Keep the separate black brand label. | **Wrong** |
| `web/src/app/motion.css:86` | The saving words still transition with reduced motion. | No unwanted drawing seen. In `visitArriving` with reduced motion, check-in completed without a recorded word transition. The CSS allows an opacity swap. Decision 0014 permits fades. | **Already decided by the owner** |
| `ios/VelaniGroom/Design/StatusNote.swift:80` | A confirmed status needs a filled symbol. | No. In `visitSavedReady`, a check and explicit outcome are visible. A standalone semibold check is not an unselected control. The text communicates the outcome. Keep the owner's mark-only color treatment. | **Wrong** |

### 2. Pickup and payment

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `web/src/ui/payments.tsx:608` | Mounting the empty alert announces a failed payment validation every render. | No false error text. In `paymentsPickup`, alerts stayed empty through Cash selection. Only an excessive amount populated its linked alert. Speech was not tested. The separate visibility issue is below. | **Wrong** |
| `ios/VelaniGroom/Payments/MoneySheet.swift:377` | Split payment states rely on color alone. | No. In `paymentsPickupPartSaved`, two rows say “Saved” and one says “No answer.” The accessibility tree also pairs each part with its state. | **Wrong** |
| `ios/VelaniGroom/Payments/PaymentParts.swift:97` | An inline amount error cannot be heard as it appears. | No speech test. The `paymentsPickupFilled` screen showed the field. The error is also the field hint at line 143. There is no explicit live announcement here. Rams overstates what the source proves. Check a changing error with VoiceOver and hints off before ruling out a timing issue. | **Wrong** |
| `ios/VelaniGroom/Payments/VisitMoneyView.swift:76` | The payment button has no useful accessible name. | No. In `paymentsOwesAfter`, the button's accessible name includes the payment type, amount, method, recorder and time. The combined row already provides the name. | **Wrong** |
| `web/src/app/payments.css:246` | Payment options still expand with full motion under Reduce Motion. | No. In `paymentsPickup`, all five reveal containers computed to 0 s with reduced motion. The expansion is inside the no-preference query at line 228. | **Wrong** |
| `ios/VelaniGroom/Payments/PaymentForm.swift:261` | The total uses fixed type and the reference may trigger password autofill. | No. In `paymentsPickupFilled` the price and deposit stack at the largest Spanish text size. The total uses semantic body text and a vertical fallback. The reference at lines 107–109 is a plain field with autocorrection off. No password injection was demonstrated. Third-party managers were not tested. | **Wrong** |

### 3. Today and the visit

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `ios/VelaniGroom/Today/VisitView.swift:445` | A contact's call link omits the displayed number from its accessible name. | Yes. The contact links in `visit` and `visitReady` expose “Call” and a name only. They lack the number in their accessibility label and value. Lines 445–452 replace the number with the name. Include the formatted number in the accessible value without placing a call. | **Confirmed** |
| `ios/VelaniGroom/Today/DayParts.swift:125` | Two raw 2 pt gaps bypass Metrics at lines 125 and 145. | No visible problem in `today`. Both literals exist and Metrics has no 2 pt spacing. That is a code consistency observation, not a demonstrated screen defect. | **Wrong** |
| `ios/VelaniGroom/Today/VisitSheets.swift:294` | Hidden warning icons leave missing items without context. | No loss of context in reading order. In `visit`, the accessible Missing heading precedes the document and the next sentence explains the block. Direct navigation to a single row provides only its name. | **Wrong** |
| `ios/VelaniGroom/Today/TodayView.swift:171` | Full and over-capacity look identical without color. | No. In `todayStale`, both the screen and accessibility tree say “Full” after the count. `DayWords.swift:78–85` also appends “Over the limit” for excess occupancy. I did not render the latter state. | **Wrong** |
| `ios/VelaniGroom/Shell/MainTabs.swift:26` | Outline tab icons obscure which tab is selected. | No. In `setupStepsSome`, Today has a selected background and a contrasting icon and title. Its tab also has a selected value in the accessibility tree. | **Wrong** |
| `web/src/ui/app.tsx:39` | The first paint flashes English before restoring the browser language. | No. With an es-PR browser and local API requests blocked, the first nonempty body text was Spanish. The client sets language before drawing Screens. The initial loader shows a paw. | **Wrong** |

### 4. Sign-in and salon entry

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `ios/VelaniGroom/Salon/InvitationView.swift:46` | Decline has no in-progress feedback. | No missing state established. Lines 37–41 replace Join with a Declining progress line while Decline is disabled. The scripted response was too fast to judge a slow connection. | **Wrong** |
| `ios/VelaniGroom/SignIn/SignInView.swift:127` | A one-minute wait could read “1 minutes.” | No timed lockout shown. The local string catalog has singular and plural forms in both English and Spanish for this exact key. | **Wrong** |
| `ios/VelaniGroom/Entry/EntryPage.swift:119` | The entry label disappears visually and is spoken twice. | No. In `signInEmail`, Email remains visible and there is no duplicate in the accessibility tree. The field itself reported a value but a null label, so its spoken name still merits a device check. | **Wrong** |
| `ios/VelaniGroom/Salon/CreateSalonView.swift:36` | Monospaced stepper digits prevent Dynamic Type scaling. | No fixed size found. In `createSalon` the stepper row grew from 32 pt in English to 187 pt with the largest Spanish text. The count was below the initial viewport in Spanish. Weight and monospaced digits do not set a point size. | **Wrong** |
| `ios/VelaniGroom/Salon/NoSalonView.swift:36` | The no-invitation footnote may have too little contrast. | No. In `noSalon`, Check for an invitation revealed a readable footnote. The configured secondary text against the page computes to 4.75 to 1 in light mode and 8.16 to 1 in dark mode, both above the project's 4.5 threshold. | **Wrong** |
| `ios/VelaniGroom/Salon/InvitationView.swift:46` | A single tap declines an invitation without confirmation or undo. | Yes. In `invitation`, one tap went directly to No salon yet. The resulting message explains that the inviter must invite the person again. There is feedback, but no chance to cancel or undo the decline. | **Confirmed** |

### 5. Calendar and booking

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `ios/VelaniGroom/Booking/NewBookingView.swift:268` | A fixed 2 pt gap breaks household rows at accessibility text sizes. | No. The 2 pt gap is real. Household details remained distinct in `bookingFind` and in `bookingPets` at the largest Spanish text size. The name and phone stayed on separate lines. | **Wrong** |
| `web/src/app/booking.css:356` | The appointment changes section suppresses focus indication. | Yes. In `bookingVisit`, use the keyboard to mark a no-show and confirm. Focus lands on the result section without a ring in both motion modes. Also reproducible in `bookingConfirmed`. The separate focus loss on direct confirmation is below. | **Confirmed** |
| `ios/VelaniGroom/Booking/ActionRows.swift:37` | Action cards and rows ignore Reduce Motion. | No full-motion failure established. The rows use the shared modifier at `Motion.swift:177–185`, which reads Reduce Motion and substitutes a fade. Per-frame timing was not tested. | **Wrong** |
| `ios/VelaniGroom/Booking/VisitChangesView.swift:281` | Mark as no-show commits without confirmation or a way to cancel. | No. The `bookingNoShow` sheet asks a question, explains the permanent record and offers Cancel and a separate commit button. `FormParts.swift:374` supplies Cancel. | **Wrong** |
| `ios/VelaniGroom/Booking/NewBookingView.swift:338` | Change client may be narrower than 44 pt. | No. In `bookingPets`, the simulator measured 104.7 × 44 pt in English and 202.3 × 125.3 pt in Spanish at the largest text size. | **Wrong** |
| `ios/VelaniGroom/Booking/VisitChangesView.swift:68` | Destructive appointment rows lack native destructive styling and sorting. | No missing confirmation. Lines 68–69 open sheets. These are custom navigation rows in a separate danger-colored group, not system dialog actions. Their order is explicit. | **Wrong** |

### 6. Clients and pets

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `ios/VelaniGroom/Clients/ClientFormViews.swift:108` | A duplicate-phone match might be an unlabeled target. | No. In `clientsNewSamePhone`, the two matches have visible text. Their buttons expose names, pet details and phone numbers in the accessibility tree. | **Wrong** |
| `web/src/app/clients.css:552` | The focused client action bar has no visible ring. | Yes. In `clientsContact`, edit the name and press Enter on Save. Focus moves from the outlined button to an unoutlined bar while “Contact saved” is shown. The message itself is visible. | **Confirmed** |
| `ios/VelaniGroom/Clients/ClientsView.swift:170` | The loading paw and error banner always animate fully. | No full-motion failure established. `PawProgress.swift:13–24` pauses the timeline and `Motion.swift:177–185` substitutes a fade. I saw the loading layout in `clientsLoading`. I did not measure banner timing. | **Wrong** |
| `ios/VelaniGroom/Clients/ClientPage.swift:105` | The client sheet switcher opens unnamed overlays. | No. The `clientsContact` and `clientsNewSamePhone` sheets both have named headings in the accessibility tree. The shared heading is in `ClientsParts.swift:115`. I did not open every destination. | **Wrong** |
| `ios/VelaniGroom/Clients/PetPage.swift:243` | Pet photos animate in unconditionally. | No full-motion failure established. Photo insertion uses opacity and the same preference-aware modifier at `Motion.swift:177–185`. I saw the profile in `clientsPet` without testing a live upload or timing the transition. | **Wrong** |
| `ios/VelaniGroom/Clients/ClientSheets.swift:101` | Remove the contact loses destructive treatment and dialog ordering. | No. In `clientsContact` the tree includes a named removal button. No direct deletion at this row. It opens the separate removal confirmation via `ClientPage.swift:333–334`. The shared row is explicitly separated and colored. System dialog sorting does not apply to this layout. | **Wrong** |

### 7. Salon setup and More

| File and line | What Rams reported | Screen check and evidence | Decision |
| --- | --- | --- | --- |
| `ios/VelaniGroom/Setup/SetupPages.swift:177` | Save is inverted and blocks valid edits. Set your hours might be unlabeled. | No. In `setupSalon`, changing capacity from 8 to 9 enabled Save. After tapping it, 9 remained and Save disabled again. Lines 139–146 route invalid input to feedback. The web scene showed the missing-name error and accepted a valid change. `setupHoursNone` exposes the Set your hours button by name. | **Wrong** |
| `ios/VelaniGroom/Setup/SetupSheets.swift:302` | The remove-window minus should be filled. | No. In `setupArrival` both minus controls are visible with distinct accessible names. Each is an action, not a selected state. The control has a 44 pt minimum on both axes and a numbered Remove window label. | **Wrong** |
| `ios/VelaniGroom/Setup/SetupSections.swift:134` | Pending setup steps have no explicit accessible completion value. | Yes. In `setupStepsSome`, two completed buttons expose “Finished.” The pending button exposes just its title, with neither a value nor a gap explanation. Add a localized pending value even when no detail text is needed. | **Confirmed** |
| `web/src/app/setup.css:351` | Price inputs have no keyboard focus indicator. | No. Tab to a price in `setupServiceNew`. Its wrapper gets a visible 2 px outline from `.money:focus-within` at lines 343–345. | **Wrong** |
| `ios/VelaniGroom/Setup/SetupServiceSheets.swift:125` | Hiding the size heading leaves both price fields without a size. | Yes in the simulator accessibility tree. In `setupServiceNew`, four visible sizes map to eight fields with empty labels and repeated From and Up to values. No size heading appears between pairs. Lines 125–129 pass size strings into the fields, but those strings were absent from the exposed names. AXe also showed null labels for other text fields. This confirms a gap in the inspected tree. Verify spoken output on device. | **Confirmed** |
| `ios/VelaniGroom/Shell/MoreView.swift:9` | The custom More title loses heading semantics and back navigation. | No loss of heading semantics in `setupMore`. More is a heading in the accessibility tree and the root has no previous page. The title is scroll content. A child page’s swipe-back gesture was not tested. | **Wrong** |

## Additional findings from walkthroughs

These two findings came from the reviewer's checks. Rams did not report them.

### Pickup · the footer hides the amount warning

**Confirmed on screen.** `web/src/ui/payments.tsx:223–233,608–628`. At 390 × 844, open `paymentsPickup`, select Cash and replace the amount with 9999. The field stays visible, but the explanation starts at y=761 and ends at y=794 inside a scroll area ending at y=763. Only 2 px of its box are visible. This happened in English and Spanish. The handover button scrolls the error into view on the first invalid submission. It did not record a payment. At 320 × 568 the warning was already visible.

Bring the full active field and explanation into view when the error appears, keeping the input focused. Check both languages and a reduced viewport with the keyboard open.

### Calendar · focus falls back to the page after confirmation

**Confirmed on screen.** `web/src/ui/visitChanges.tsx:28–36` and `web/src/ui/clientsParts.tsx:293–309`. In `bookingVisit`, press Enter on Mark as confirmed. The success message appears, but the button loses focus and the document body becomes active. This happened with normal and reduced motion. Tab then reached Move. The one-frame focus check can miss the moment the outgoing row becomes inert. This differs from the Rams no-show case, where focus reaches the intended section but has no visible indicator.

Check where focus is when the departing action stops being usable. Move it to the visible result only if the user has not already moved elsewhere.

## File coverage

**Reviewed in successful Rams calls** — 87 unique files, in guide order. **Not reviewed from the guide** — none. Everything outside this list was excluded from Rams.

### 1. Shared parts (18)

- `ios/VelaniGroom/Design/` — `Palette.swift`, `Metrics.swift`, `PrimaryButtonStyle.swift`, `StatusNote.swift`, `PawProgress.swift`, `Wordmark.swift`, `FactRow.swift`, `FormParts.swift`, `InfoButton.swift`
- `ios/VelaniGroom/Motion/` — `Motion.swift`, `MotionViews.swift`
- `web/src/app/` — `globals.css`, `info.css`, `motion.css`
- `web/src/ui/` — `parts.tsx`, `info.tsx`, `motion.tsx`, `icons.tsx`

### 2. Pickup and payment (6)

- `ios/VelaniGroom/Payments/` — `MoneySheet.swift`, `PaymentForm.swift`, `PaymentParts.swift`, `VisitMoneyView.swift`
- `web/src/ui/` — `payments.tsx`
- `web/src/app/` — `payments.css`

### 3. Today and the visit (10)

- `ios/VelaniGroom/Shell/` — `MainTabs.swift`
- `ios/VelaniGroom/Today/` — `TodayView.swift`, `DayParts.swift`, `VisitView.swift`, `VisitSheets.swift`
- `web/src/ui/` — `app.tsx`, `shell.tsx`, `rooms.tsx`, `today.tsx`, `visit.tsx`

### 4. Sign-in and salon entry (10)

- `ios/VelaniGroom/Entry/` — `EntryPage.swift`
- `ios/VelaniGroom/SignIn/` — `SignInView.swift`
- `ios/VelaniGroom/Salon/` — `InvitationView.swift`, `NoSalonView.swift`, `CreateSalonView.swift`, `SalonPickerView.swift`
- `ios/VelaniGroom/Shell/` — `SessionView.swift`
- `web/src/ui/` — `entry.tsx`, `loader.tsx`, `loadFailed.tsx`

### 5. Calendar and booking (13)

- `ios/VelaniGroom/Booking/` — `CalendarView.swift`, `NewBookingView.swift`, `BookingParts.swift`, `VisitChangesView.swift`, `ActionRows.swift`, `WalkInButton.swift`
- `web/src/ui/` — `calendar.tsx`, `newBooking.tsx`, `bookingParts.tsx`, `visitChanges.tsx`, `actionRows.tsx`, `walkIn.tsx`
- `web/src/app/` — `booking.css`

### 6. Clients and pets (17)

- `ios/VelaniGroom/Clients/` — `ClientsView.swift`, `ClientPage.swift`, `PetPage.swift`, `ClientFormViews.swift`, `ClientSheets.swift`, `PetSheets.swift`, `SignSheet.swift`, `ClientsFiles.swift`, `ClientsParts.swift`
- `web/src/ui/` — `clients.tsx`, `clientsPage.tsx`, `clientsPet.tsx`, `clientsForms.tsx`, `clientsFiles.tsx`, `clientsSign.tsx`, `clientsParts.tsx`
- `web/src/app/` — `clients.css`

### 7. Salon setup and More (13)

- `ios/VelaniGroom/Shell/` — `MoreView.swift`
- `ios/VelaniGroom/Setup/` — `SetupSections.swift`, `SetupPages.swift`, `SetupSheets.swift`, `SetupServiceSheets.swift`, `SetupTeamPages.swift`, `SetupTeamSheets.swift`, `SetupParts.swift`, `SetupSaving.swift`
- `web/src/ui/` — `setup.tsx`, `setupSheets.tsx`, `setupParts.tsx`
- `web/src/app/` — `setup.css`
