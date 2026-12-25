# 0013. Setting up a salon on the iPhone and the web

## Decision

A new salon sees "Before your first booking" on Today, with three lines:
hours, services, who grooms. More holds everything the salon has set up:
Salon, Hours, Services and prices, Extra charges, Team, Agreements, Rules.

The owner chose these:

- **Three steps, in any order.** Only an owner sees them, because only an
  owner can take them. Each opens its page inside Today, and back leads to
  Today. When the last one is done, all three show as done for a moment and
  then the list closes. A salon that is ready from the start never sees it.
- **We suggest services, never prices.** Suggested minutes are marked as
  suggested until someone changes them.
- **A new salon offers drop-off windows.** Exact times can be offered too or
  instead.
- **The salon writes its own agreements,** in both languages. We supply no
  legal text and say so.
- **Clean pages.** What needs explaining is behind the one (i) of the screen.
  What is missing shows beside its field, after a try to save.

The app decides these:

- **A price stands on its own line under the name,** then the minutes, on both
  apps, so a long name never pushes it to another place.
- **A step is done when the server has what a booking needs,** and not when
  someone opened a page. "Hours" needs a location with hours and, when the
  salon offers windows, at least one window. "Services" needs a main service
  with a price. "Who grooms" needs a groomer with a shift while the salon is
  open and a service they do.
- **One save for hours and windows.** The first time, the hours come with
  windows of two hours made from them. The owner sees and changes them before
  saving. Nothing is created on its own.
- **One question for a person who works alone.** "I groom" asks which days
  and which services, already filled in from the salon's hours and list. One
  save makes them a groomer, sets their shifts and assigns the services.
- **An invited groomer can be booked at once.** The invitation can set the
  salon's hours and every service, and both can be turned off.
- **A form that needs several requests sends them one after the other,** and
  leaves out what the server already has. If one fails, the form says that
  only a part was saved, and the next try sends the rest.
- **"Saved" shows only after the server confirms.** The check then stands
  where the button was, and names what was saved.
- **Someone else's change is not overwritten.** The page reads the salon again
  and says so.
- **Several locations work, one at a time.** A picker shows only when there is
  more than one. Archived ones stay out of the way.

## Why

The server refuses a booking until hours, windows, a priced service, shifts
and service assignments all exist. A salon owner should not have to know that
list, least of all one who works alone.

A step marked from a flag on the phone would say "ready" when a colleague had
just removed the only groomer.

## What it costs

- One tap can be up to four requests, so the wait is longer than for one.
- The iPhone sends an emptied field through a small step of its own, because
  the generated client leaves it out and the server then keeps the old value.

## How it is checked

- The same tests with the same names on both apps, for the rules, the drafts
  and the saves, and on the iPhone for the server's answers as well.
- A walk in a real browser against the real server: a person alone finishes
  the three steps through the screens, and two pets are then booked with them,
  one in a window and one at an exact time.
- Pictures of every page, wait, confirmation and failure on both apps: English
  in light and Spanish in dark. Six iPhone screens also at the largest text.
- A check that nothing on the web is cut at 390 and 320 points, in both
  languages.

## Not checked

- Nothing was sent to the staging server, and no one used it on a phone.
- No Rams review has run on these screens.
- No groomer has read the Spanish.
- The smallest iPhone, and the iPhone with its keyboard open.
