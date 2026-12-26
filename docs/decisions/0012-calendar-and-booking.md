# 0012. The calendar, booking and changes to a visit

## Decision

Both apps have a calendar, a new booking for one or more pets, a walk-in from
Today, and the changes a booked visit can go through: move, another groomer,
confirm, cancel and no-show.

The owner chose these:

- **The calendar opens on the week.** The month is one tap away.
- **Every open time is shown,** the pet's usual groomer first. The salon
  offers drop-off windows, exact times or both, and staff see only what it
  offers.
- **Several pets of one household go in one booking:** one day, and for each
  pet its own services, price, time and visit. A shared `groupId` joins them.
- **A pet that walks in** is booked for now and checked in from one button.
- **A visit moves with a button,** not by dragging it.
- **A cancellation has one of three reasons:** the customer asked, the pet is
  sick, or the salon cannot take it that day.
- **Explanations sit behind one (i) on each screen.** What was refused, what
  was not saved and what the salon still has to set up stay on the page.

The apps decide these:

- **The server gives every time, price and refusal.** The apps compute none
  of them, and offer only the changes the server lists for the visit.
- **The number under a day is how many pets are booked.** The server answers
  how full a day is one day at a time, so a month of "places left" would take
  thirty questions. The chosen day shows its busiest moment, and each open
  time shows its places.
- **Each pet is its own request, one after another.** A pet that was saved
  stays saved and is never sent again. One that was refused says why and gets
  another time. When an answer is lost, the pets after it wait.
- **A pet cannot be booked twice.** The app picks the visit's id before the
  first try and sends the same try again after a lost answer. If the person
  changed the time in between, the server says the id exists, and the app
  shows the visit it already has.
- **A walk-in is two requests.** If the check-in fails, the screen says the
  pet is booked and not checked in, and sends only the check-in again.
- **A deposit is asked for only after the server refuses without one.** Front
  desk needs it for a client who missed too many visits; an owner does not.
- **A salon that is not set up shows what is missing** and who can add it,
  in place of an empty form.

## Why

Two people book at the same counter, so a time on screen can be taken before
it is sent. Only the server knows, and the app has to say which pet got its
place and which did not.

A booking for three pets that failed as a whole would hide the two places
that were free. Saving each pet alone keeps what worked, at the cost of a
screen that can end half done, which is why it names every pet.

## With clients

- A new client or pet is added inside the booking with the same forms as the
  Clients screens. The server's answer goes straight into the booking, so
  nothing is read again and what was chosen for the other pets stays.
- A client's page opens a booking for that client.

## Since then

Booking the next visit after a pickup is in [0019](0019-return-visit.md),
with the days that have room, the balance of earlier visits while booking,
and the menus that hold what is used less.

## What is missing

- Places left for a whole week or month, which needs one answer from the
  server for a range of days.
