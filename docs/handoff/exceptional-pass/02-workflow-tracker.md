# Workflow findings and product gaps

The eight findings of `02-PomBop-Gaps-and-UX.md` in their order, then its product gaps.
Every defect was confirmed in the code of `a60b68d` before it was changed.
Scenes are pictures the iPhone app draws from fictional data; walks press through the web app in a real browser.

## W01 to W08

| ID | Found in `a60b68d` | What changed, iPhone and web | Evidence | State |
| --- | --- | --- | --- | --- |
| W01 | Yes. Every visit step called a lost reply "not saved". | A lost reply says "Price not confirmed" and offers "Check price". Checking reads the visit; only then is it called saved or not saved. The draft and the try stay, also after the app is closed, so sending again saves it once. The same for check-in, starting, ready and return to grooming. | VisitStepsTests and visitSteps.test.ts: "is never called unsaved", "is found by checking when the salon has it", "is still known after the app is closed, and is sent again under the same key". Scenes visitPriceNotConfirmed, visitNotConfirmed, visitChecking. | Fixed |
| W02 | Yes. The main contact and "in person" were chosen in advance. | With several people nobody is chosen. How they accepted is always asked. Name, way and total stand together above the button, and the accepted price keeps who, how and when. | "Nobody is chosen for the client when several people may accept, and how they accepted is always asked"; "An accepted price says who said yes, how and when". Scenes visitPriceMissing, visitPriceFilled at the largest text and on the smallest iPhone. | Fixed |
| W03 | Yes. A failed lookup said nothing. | Four answers beside the client: "Checking balance", "No balance due", the amount, or "Couldn't check earlier visits" with "Try again". Owners and front desk only. A late answer about another client is dropped. Booking goes on meanwhile. | BookingTests and booking.test.ts: "Tells no balance from one that could not be read, and tries again"; "An earlier answer never counts, not even for the same household chosen again". Walk "earlier visits that could not be checked can be checked again". Scenes bookingBalanceChecking, bookingBalanceUnread. | Fixed |
| W04 | Yes. | The page names the booked pet and the one that is left together, a link leads to that pet's times, and the button says its name. The first visit is not touched. | "Says which pet is booked and which is not, and books only the one that is left". Walk "after a refusal, what is booked and what is left show together on a phone". Scenes bookingOneRefused, bookingOneLeft at the largest text. | Fixed |
| W05 | Yes. | The page says that an owner has to accept it, where to open it, and shows the amount and the person to tell them. The draft stays on the device for the person who wrote it. It is not passed to the owner's session, so the summary is what they work from. The approval rule is the same. | "When only an owner can accept, the screen says who, where and what to tell them"; "The price being agreed survives another visit and a closed app, and only for the same person and salon". Scene visitPriceNeedsOwner. | Fixed |
| W06 | Yes, on small phones. | After a wrong code the message, the email, "Send a new code" and "Use another email" stand above the keyboard. The field empties and keeps the keyboard. | Walk "after a wrong code, what helps stays above a phone's keyboard". Scene signInWrongCode on the smallest iPhone and at the largest text. | Fixed. VoiceOver on a real iPhone still to do. |
| W07 | Yes. | A count that failed says "Check changes" and never looks like none. It is counted again on return. | "A count that failed is not the same as none". Walk "a count that failed asks to check, and coming back counts again". | Fixed |
| W08 | Partly. Long totals shrank to 40%. | The total has a line of its own at the full width, and never goes under 60% of the size the person chose. | Scene moneyDayLong at the largest text and on the smallest iPhone; walk "at the largest text no screen is wider than the page". | Fixed |

## Product gaps of this pass

| ID | Asked for | What it does now | Left out, and why |
| --- | --- | --- | --- |
| G1 Right pet | Pet and client names, alerts, search, preferences | Today and Visit show the pet, its client and the alerts that can hurt someone, with or without a photo. Two pets with one name are told apart by breed or size and by client. Today finds by pet or client. The grooming preference stands under the alerts, with the last visits one press away. | Photos are shown as the pet's, never as one visit's, because nothing links them to a visit. |
| G2 Drop-off and consent | Shorter way to the price, separate confirmations, typed amounts | The price opens after a confirmed check-in. Check-in, agreement and starting are three confirmed steps. An exact amount can be typed beside the steps of $5, inside the quote and with the owner's rule. | |
| G3 Pickup | Common ways first, separate results | ATH Móvil, cash and card come first and the rest open when asked for. Payment, tip and handing over are saved and said one by one; only what failed is tried again. ATH Móvil says that the salon checks the transfer. | ATH Móvil's own confirmation needs the salon's token and a later decision. |
| G4 Return visit | Book next visit, same as last time | See `docs/decisions/0019`. 4, 6 or 8 weeks, three dates with room for every pet, today's prices, nothing accepted or paid copied, and an abandoned booking leaves the finished visit alone. | Repeating appointments and dates beyond 28 days from the first one asked for. |
| G5 Access and trust | Switch person, switch salon and sign out apart | Three separate actions. Changing person clears pages, drafts, photos and unfinished uploads before the names show. Mail, invitations, help and legal pages say PomBop in both languages. | Internal identifiers keep their names until José decides. |

## Found by the independent review of the finished code

| ID | Found | What changed | Evidence | State |
| --- | --- | --- | --- | --- |
| R1 | A booking was saved and its answer lost. After choosing another time, leaving and coming back, the pet could be booked twice. | Once sent, a booking stays "Not sure" until the server says otherwise, whatever is changed. It is looked up before a new one can exist. | `web/tests/lostAnswer.test.ts`, `LostAnswerTests.swift`: failed before, pass now | Fixed in both apps |
| R2 | A visit that a colleague had cancelled was shown as booked. | The state of the visit is read. Cancelled and no-show are not bookings. | The same files; end-to-end `nextVisit.mjs`, "cancelled after a lost answer" | Fixed in both apps |
| R3 | For several pets, "no dates" could depend on which pet was named first. | The pet with the fewest ways to come chooses first, and a choice that leaves another out is changed. | `backend/tests/booking.test.ts`: "finds a place for every pet in whatever order they are named", "moves the first pet to another time…" | Fixed |
| R4 | An iPhone app from `a60b68d` cannot read a day with a visit whose groomer left. | Not changed: nobody outside the project has that app. The rule for later versions is written down. | `06-rollout.md` | Accepted |
| R5 | Apps from `a60b68d` stay signed in 12 hours in place of 30 days. | Not changed, same reason. | `06-rollout.md` | Accepted |
| R6 | On the web, at 200% text on a phone, words broke inside in Today, More and the next visit. Found by looking. | A row's words take the whole width when there is little room. | Walk "large text: no word of Today, More or the next visit breaks inside" | Fixed. Long names and emails still break, as nothing else fits |

## Found by Codex on `c6ff2cc`

From `PomBop-review.md`, December 26, 2026. Each was checked in the code of `a4f72e9` before it was changed. The same cases are tested on both apps.

| ID | Found | Where | What changed | Evidence | State |
| --- | --- | --- | --- | --- | --- |
| C1 | A photo of a signed paper stayed when another person was chosen as the signer. | Both apps, confirmed. A photo still being prepared could land on the next person too. | A signature belongs to one person, one text, one language and one way to sign. Another person starts with nothing, and a late photo or drawing stays with the one it was made for. | `web/tests/signing.test.ts`, `SigningTests.swift`; walk "a signature stays with the person, the language and the pad it was given on" | Fixed in both apps |
| C2 | A repeated try was called booked when the visit itself could not be read. | Both apps, confirmed. The same held for a check-in. | Only the visit says whether it is booked. Until it is read, the page says "Not sure" and the same try can go again. | `lostAnswer.test.ts`, `LostAnswerTests.swift`; `nextVisit.mjs` against the real server | Fixed in both apps |
| C3 | Book stayed on while the price and times were being read again. | Both apps, confirmed. | Book waits for the answer to what is chosen now, for every pet that is left. | `booking.test.ts`, `BookingTests.swift`: "While the estimate changes" | Fixed in both apps |
| C4 | The language could change after signing. | Both apps, confirmed. | Another language is signed again. | As C1 | Fixed in both apps |
| C5 | The pad came back empty while the drawing could still be saved. | Web only. The iPhone kept its lines. | The lines come back with the pad. | As C1 | Fixed |
| C6 | A booking that was left offered an earlier day, time and services. | Both apps, confirmed. | What is kept follows each later choice, without a time that no longer holds. | `returnVisit.test.ts`, `ReturnVisitTests.swift` | Fixed in both apps |
| C7 | The time zone names a server accepts depend on its version of Node. | Larger than reported: a salon in Indianapolis or Louisville could be refused, depending on the device. | Every region name is taken and stored under the name the database knows. | `backend/tests/salon.test.ts`: "takes %s under each name a device gives it" | Fixed |
| C8 | Found while testing C3: the iPhone app closed when the times of a day could not be read. | iPhone only. It was there before `c6ff2cc`. | The list of pets is no longer read while it is written. | `BookingTests.swift`: "A time that no longer holds is let go of, and so is one that could not be checked" | Fixed |

Of the flags Codex picked out of the 136: R015, R061, R071 and R095 fixed on the web; R048 and R056 fixed on both apps. R075 is dismissed, as Codex says. R100 stays: the title asks the question and the line under it says what saving does. R107 stays: an agreement that was retired can be used again on the same page. R099 and R133 need VoiceOver on a real iPhone. The other flags marked "needs verification" are not in the review file, only in its CSV, which was not handed over.

**Decided by José on December 26, 2026:** one tap is not a signature. One drawn line has to reach across 24 points; simple marks count, no full name is asked for, and paper stays as the other way. Same rule and cases on both apps: `signing.test.ts`, `SigningTests.swift`, walk "a dot is not a signature". The rule and its reason are in `docs/decisions/0011`.

## Found by Codex on `9fe7c95`

From `Complete-findings.md`, December 26, 2026. Each was repeated in the code before it was changed. All go in one batch.

| ID | Found | Where | What changed | Evidence | State |
| --- | --- | --- | --- | --- | --- |
| PB01 | A signature could be accepted with less than 24 points of ink to be seen. | Both apps, confirmed. Points outside the pad counted, and the curve stopped before the last point. | Each step is cut at the edge of the pad and the ink reaches where the hand was lifted. What is measured is what is drawn. | `signatureInk.test.ts`, `SignatureInkTests.swift`; `SignaturePaperTests.swift` counts the black pixels of the saved picture; walk "only a line that is seen on the pad is a signature, at every edge" | Fixed in both apps |
| PB02 | Two fingers at rest made a signature. | Web, confirmed. | One finger draws until it is lifted, and any other is ignored. The iPhone follows one touch the same way. | Walk "two fingers that rest on the pad draw no signature", with real touch events | Fixed |
| PB03 | A pad that changed its size could be empty, or show only a dot, with Save on. | Both apps, confirmed. It is the open part of C5. | The drawing moves with the pad and gets smaller only when it no longer fits. | As PB01; walk "the whole signature stays on a pad that gets narrower and wide again" | Fixed in both apps |
| PB04 | Save could send the picture of the line before. | Web, as reported. The iPhone also kept the earlier picture during a new line. | A new line puts the old picture aside, and Save waits for the new one. A picture that cannot be made is said. | `signing.test.ts`, `SigningTests.swift`; walk "a signature is saved only once the picture of its last line is there"; `clients.mjs` against the real server compares the file that was sent with the pad, byte by byte | Fixed in both apps |
| R304 | After a copy that failed, the button still said "Copied". | Web. On the iPhone a copy cannot fail. | Each try starts over, and a failure says what to do. | Walk "a copy that fails says so, also after one that worked" | Fixed |
| R306 | Links opened a new tab without saying so. | Web: these three, WhatsApp and a client's file. | Each says "Opens in a new tab", in both languages. | Walk "every link that opens a new tab says so, in both languages" | Fixed |
| P1 | Found in the iPhone pictures: with the largest text on a small iPhone, the main button was cut ("Try again", "Check price") when nobody could confirm a pickup or a price. | iPhone only. It was there before `9fe7c95`. | A button always shows its whole label. The note over it gives way and scrolls. | Pictures `paymentsPickupPartSaved` and `visitPriceNotConfirmed`, small iPhone, largest text | Fixed in the shared bar |
| P2 | Found by a walk that failed now and then: a discount with no reason asked for one, and put the cursor in the amount over it. The reason was typed into the amount. | Web only. It was there before `9fe7c95`. The iPhone brings the part into view and moves no cursor. | The cursor goes to the field that is missing. | Walk "a service and a discount join the price in one sheet" types the reason with the keyboard where the cursor is | Fixed |
| P3 | Found by an Xcode test: a line drawn along the edge of the signature pad lost half its thickness in the kept picture. | Both apps. | The whole line stays on the pad. | Test "A line along the edge keeps its whole thickness" on both | Fixed |
| P4 | Found in the iPhone pictures: after a wrong code or a weak password, the keyboard came back over the message that said why. | iPhone only. It was there before `9fe7c95`. | The page moves to the message again once the keyboard is up. With the largest text it shows the start of the message. | Pictures `accountNewPasswordWrongCode`, `accountNewPasswordEasy`, `accountTooManyTries`, `signInWrongCode` | Fixed in the shared page parts |
| P5 | Found in the iPhone pictures: while an amount was typed, the button bar covered half of the line that said it was too much. | iPhone only. It was there before `9fe7c95`. The web already kept the line in view. | A field that says what is wrong keeps those words in view while a person types. | Pictures `paymentsPickupTooMuch` and `visitPriceTooMuch` with the keyboard, both iPhone sizes | Fixed once for amounts, prices and client fields |
| P6 | Found by comparing the iPhone pictures of three versions: now and then the rows of a new appointment were pressed together, and "Total" lost the space over it. | iPhone only. It was there before `9fe7c95`. | A form takes its whole height. The height it had while it was loading is only the least it takes. | `deskClosedToday` photographed on a Mac: 3 of 8 pressed together before, none of 16 after | Fixed in the shared booking parts |
| P7 | Found by a walk that failed once: the ⋯ menu and the (i) panel could be placed one frame late. With animations off, that frame showed them in the corner of the screen. With animations on, they were still invisible in it. | Web only. The iPhone uses the system's own menus and sheets. | Both are placed before they are first drawn, through one shared helper, `web/src/ui/popover.ts`. | Two walks read the place in the first frame. On the old build the menu failed 2 of 8 tries and the (i) 6 of 8; on the fixed build none of 16 failed. | Fixed |

The 311 flags Codex listed are in `08-rams-flags-9fe7c95.csv`. Of the 53 that needed another look, 5 are fixed here (R108, R121, R159, R176, R256), 46 are not a defect, with the reason, and 2 need a real iPhone (R129, R158). So do R099 and R133, which Codex left open.

## Found by Codex on `a44068d`

From the Fleck and Rams assessment of December 26, 2026. Every one of the 55 Fleck findings has its answer in `09-fleck-55.csv` (29 fixed, 22 rejected, 4 deferred to the salon trial), and every one of the 33 Rams flags in `10-rams-33.csv` (3 fixed, 29 rejected, 1 deferred). José's five priorities:

| ID | Asked | What changed | Evidence | State |
| --- | --- | --- | --- | --- |
| F1 | Both pets and the success heading in sight as soon as two pets are booked. | The page starts over at its title when the booking is confirmed, and several pets share one compact card. At the largest text the title names both pets. | Pictures `bookingDone` and `bookingDoneFromEnd`; walk "two pets booked from the end of a long page open at the title, with both in sight" | Fixed in both apps |
| F2 | Who gave permission, and which fields are required. | The prompt has the contrast of secondary text. Both labels say (required), both fields come into view together, and the line over the button says what is missing. | Pictures `paymentsPickupSomeoneElse` and `paymentsPickupSomeoneElseEnd`; `PaymentsTests` and `payments.test.ts` | Fixed in both apps |
| F3 | What was saved, and exactly what a retry does. | "Payment and tip saved. Pickup not confirmed. The server did not answer. Trying again sends only the pickup. Nothing is recorded twice." The buttons are Retry pickup and Check the visit, and Edit pickup details in the page. Closing says what stays. | Picture `paymentsPickupPartSaved`; the same two test files; `payments.mjs` against the real server | Fixed in both apps |
| F4 | Largest text and warnings. | On the iPhone the result of a try opens the page in place of a small box over the button. The bar holds only its buttons. What a press found missing moves into view once its words have their place. | Pictures with the largest text on both iPhone sizes | Fixed on the iPhone. On the web the note keeps its own scroll over the button, which stays in reach |
| F5 | Price and pickup say what is needed before they are sent. | A line over the button names what is missing before anyone presses, then what will be saved. The checks after a press and on the server stay as they were. | `VisitStepsTests`, `PaymentsTests` and their web pairs | Fixed in both apps |
| P8 | After a wrong code the page could stop in two places, with the top of the code field under the clock in one of them. It was named in the handoff of `a44068d`. | iPhone only. The page moved the message to the middle while the system moved the field. The page now moves only as far as it takes to see the message. | Twelve launches of `accountNewPasswordWrongCode` on the small iPhone in Spanish, each photographed after 5 and after 9 seconds: all twelve end in the same place, with the whole message over the keyboard | Fixed |

Nothing changed on the server or in the contract, so nothing is asked of Codex there.

## Kept apart, not built

One opt-in "Ready" message, commissions checked against a real week, appointment requests, intake forms, report cards, full offline use, Android, payroll and mandatory payments. Each needs what the first salon shows, or a decision on cost.

## Zero-training trial

**Pending.** It needs a receptionist and a groomer who have not seen the app. The internal walkthroughs above are not a substitute for it.
