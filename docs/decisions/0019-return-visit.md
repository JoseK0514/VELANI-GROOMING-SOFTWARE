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

**The services are checked against today's catalog.** The price is today's. A
service the salon stopped offering, one with no price for the pet's size, a
price that changed, and a groomer who left or no longer does the services are
each said in one sentence, with what can be done.

**A groomer can leave at any moment** ([0018](0018-leaving.md)). If the last
one is gone, the dates are with others and the page says so. If they leave
while the page is open, the app reads the salon again and does the same.

**A booking that was left is offered, not used.** What was chosen for a pet is
kept on the device for 7 days, for one person at one salon, as ids only: no
name, phone or note. Opening the pet again shows what was left and one link to
go on with it. If the time has been taken, it says so. Signing out, or passing
a shared device to the next person, forgets all of it.

**Still never twice.** A try whose answer was lost keeps its visit id in that
draft. When the page opens again, the app asks the server for that visit. If
it is there, it says that the pet was already booked. If the server cannot
say, a new try uses the same id, so there can only be one visit.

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
