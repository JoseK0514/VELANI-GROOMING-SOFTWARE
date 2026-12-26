# 0019. Booking the next visit

## Decision

"Book next visit" on a completed visit, "Same as last time" on a pet's page
and the line of the same name in a new appointment all open the booking that
already exists. There is no second way to book. On a completed visit it stands
where "Change the appointment" stands on one that is still to come.

**What comes along:** the pet, the services, the groomer of the last visit and
about the same time of day. **What never comes along:** the agreements the
customer accepted, discounts, one-time charges, deposits, payments and the
notes about that day. The completed visit is only read.

**The next three dates that have room.** The person chooses 4, 6 or 8 weeks,
counted from the last visit's day, and the server answers with three dates on
which every pet has a place: hours, closed days, shifts, time off and limits
as they are now (`POST /availability/days`). It looks 28 days ahead and says
until when it looked. It holds nothing, and the booking checks everything
again.

- It starts at the choice nearest to how often the pet comes, or 6 weeks when
  nobody noted it.
- Weeks that have already gone by become one choice, "Soon", from tomorrow.
- No date is chosen in advance. Nothing is booked until the person chooses one
  and presses Book, and the confirmation shows the date the server saved.
- "Another date" opens the calendar of a new appointment. "Other times that
  day" shows all of them.

**The date comes first.** The page asks for the client, the pets when there
are several, the day, and then shows the services with their total. On a phone
at normal text size the weeks and all three dates are in view when it opens.
Several pets share one day. Changing a service looks for dates again, and what
was pressed stays where it is. "New appointment" keeps its order: services
first, then the day.

**The services are checked against today's catalog.** The price is today's. A
service the salon stopped offering, one with no price for the pet's size, a
price that changed, and a groomer who left or no longer does the services are
each said once, in one sentence, with what can be done. The sentences stand
over the dates, where they are read before Book is pressed. When a service
chosen just now is what the last groomer does not do, that is said under the
services.

**A groomer can leave at any moment** ([0018](0018-leaving.md)). If the last
one is gone, the dates are with others and the page says so. If they leave
while the page is open, the app reads the salon again and does the same.

**A booking that was left is offered, not used.** What was chosen for a pet is
kept on the device for 7 days, for one person at one salon, as ids only: no
name, phone or note. Opening the pet again shows what was left and one link to
go on with it. It is always the latest choice: after another day or other
services, the day and the services are kept without the time, until a time
holds or is chosen again. If the time has been taken, it says so. Signing out, or passing
a shared device to the next person, forgets all of it.

**Still never twice.** A try whose answer was lost keeps its visit id, in the
page and in that draft. From then on the page says "Not sure Max is booked"
until the server says otherwise, whatever is changed, let go of or opened
again. The app asks the server for that visit before it uses another id, and
while the server cannot say, a new try uses the same one. The draft of a try
that was sent is not dropped to make room for others. This holds for every way
of booking: a new appointment, several pets, a walk-in and a next visit.

What the server says about that visit decides:

- **Scheduled, or any step after it, completed included:** the pet was booked.
  The page says so and does not book it again.
- **Cancelled or no-show:** that visit is over and is not a booking. Nobody is
  told that the pet is booked. Pressing the button books the choice under a new
  id, and a page that opens again offers the choice as unfinished.
- **Not there:** the try goes on with the same id.
- **No answer:** the page keeps saying "Not sure", and the same try can go
  again. The server repeats its first answer to a repeated try, so that answer
  alone never counts as booked or checked in.

**Book waits for the price and the times.** While the server works out the
services or the day chosen now, for any pet that is not booked yet, the button
is off. A time stays chosen only when the new answer still has it.

**The balance of earlier visits** has four answers while booking: "Checking
balance", "No balance due", the amount, or "Couldn't check earlier visits" with
"Try again". Only owners and front desk see it. An answer that arrives for a
client who is no longer chosen is dropped.

**When some pets are booked and one is not,** the page names both, a link leads
to the times of the one that is left, and the button says its name.

**A count that failed is not zero.** "Changes to review" says "Check changes"
when the number could not be read, and reads it again on return to the page.

**What is used less waits behind one ⋯ button** beside the part it belongs to:
the client, the date and the changes to an appointment. It says who it is for,
what cannot be undone comes last after a line, and the main action stays on
the page.

## Why

Most visits repeat the last one. Asking for the services, the groomer and a
date again makes the person at the counter type what the salon already knows.
Offering dates that are not checked would only move the work: the person would
press each one until one held.

A copy of the last visit would also copy what was agreed that day. A price, a
matting charge or a signature belongs to the visit it was given for.

## What is missing

- A reminder to the client that it is time to come back.
- Repeating appointments (the same day every six weeks).
- Dates further than 28 days after the first one asked for, which needs
  another choice of weeks or the calendar.
