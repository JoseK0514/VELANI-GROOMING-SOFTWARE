# 0007. What Today shows on the iPhone

## Decision

Today is the first tab. It reads one location's day from `getDay` and shows
it. Nothing on it changes a visit yet.

The owner chose these five:

- **One line says how full the salon is**, on every day: places taken of
  places the location holds. At the limit the line says "Full", past it
  "Over the limit", in words as well as color. Once every pet has left, the
  line says "Everyone has gone home." instead.
- **What needs a person sits in one group at the top.** One row for each
  kind, most urgent first: a pet in the salon after closing, messages that
  did not send, changes to review, appointments not confirmed.
- **A row names the groomer** when the salon has more than one and the
  reader is an owner or front desk. A groomer sees only their own pets, so
  the name would repeat on every row.
- **The list is never more than 30 seconds old** while Today is open. It also
  reads again when the app returns to the front and when a person pulls down.
- **A tap opens the visit, read only.** Check-in and the steps after it are
  the next piece of work.

The app decides these:

- **The day is the salon's.** The date comes from the location's time zone,
  and so does every time on screen, wherever the phone is.
- **A failed reload keeps the list.** The last list stays with the time it
  was read and a way to try again. Only the first load can show an empty
  screen with the reason.
- **Groups follow the day:** Arriving, In the salon, Ready for pickup, Done,
  No-shows, Cancellations. The server returns cancelled visits, so they get
  the last group. An empty group is left out.
- **A kind of attention with one visit opens that visit.** With several it
  opens a list of them. Changes to review have no screen on the phone yet,
  and the row says so.
- **The location menu appears only with several locations.** The phone
  remembers the choice for each salon.
- **An alert note reads in the phone's language.** A note written in the
  other language shows its translation first and the original under it.
- **The tabs are Today, Calendar, Clients and More.** Calendar and Clients
  say they are not built. More holds the account, switching salon and
  signing out.

## The time on a row

The approved prototype shows "Checked in 9:12" and "Ready since 10:42". The
day's rows first carried no time of the latest status change. The owner asked
for it on 2026-12-25, so the contract gained one field on every appointment
row, `statusSince`.

- `statusSince` is when the latest status change happened, as the device
  reported it. For an appointment nobody has moved yet, it is when the
  appointment was booked.
- The server reads it from the appointment's history, the same entries the
  visit screen lists. Nothing new is stored and the database did not change.
- A row reads "Checked in 9:12 AM", "Grooming since 8:35 AM",
  "Ready since 10:42 AM" or "Picked up 10:05 AM". Accepting the price does
  not change the status, so "Price accepted" carries no time.
- What the client owes moved off that line. A pet that is ready or picked up
  shows "Owes $55.00" at the trailing edge.
- Spanish puts the article before the time: "desde las 10:42 a. m.", and
  "la" for one o'clock.

## One place for each fact

José asked on 2026-12-25 for a cleaner Today, on the iPhone and the web.

- The first line of a row holds the pet and its time or what is owed, the
  second the client and the groomer, the third where the visit stands.
- Under Done, No-shows and Cancellations the title already says the third
  line, so it goes. A pet that was picked up keeps the time, at the end of
  the first line, and VoiceOver still reads "Picked up 10:05 AM". A pet that
  left and still owes keeps all three lines.
- "Needs attention" counts only what its names do not show: more pets than
  are named, or more than three.
- "Book and check in" sits beside the title, and under it at the largest text.

## How it is checked

- `TodayModel` and `VisitModel` hold the decisions and have no SwiftUI, so
  tests cover grouping, attention, the salon's date, the failed reload, the
  expired token and the choice of location.
- `LiveSalon` is tested against answers written the way the server writes
  them, with empty fields present and null.
- Every state is a debug scene, and each build saves a picture of it in
  English and light, Spanish and dark, and three at the largest text size.

## Not decided

- Whether a row shows the time of its latest status change (see above).
- What the app does with no connection beyond showing the last list.
- Today has not run against the staging server from a real iPhone.
