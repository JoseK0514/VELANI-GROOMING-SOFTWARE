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

## Kept apart, not built

One opt-in "Ready" message, commissions checked against a real week, appointment requests, intake forms, report cards, full offline use, Android, payroll and mandatory payments. Each needs what the first salon shows, or a decision on cost.

## Zero-training trial

**Pending.** It needs a receptionist and a groomer who have not seen the app. The internal walkthroughs above are not a substitute for it.
