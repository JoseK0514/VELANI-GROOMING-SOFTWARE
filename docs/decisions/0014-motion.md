# 0014. How the app moves

## Decision

The app has one idea about movement: Velo comes in with the day and leaves with
it. Five moments have a picture in them. The two that are met all day last
less than a second, and the three with Velo in them are rare.

| Moment | Where | How often | Seconds | With Reduce Motion |
| --- | --- | --- | --- | --- |
| The paw closes into a check | Where the button was, when the server confirms | Every save | 0.36 | The check fades in |
| The line is combed flat | The bottom of a pet's row, once it has moved to Ready for pickup | Once for each pet | 0.66 | Nothing is drawn |
| Velo trots in | An empty day on Today | The first look at that day, for each person in each salon | 1.2 | Velo stands there |
| The last one goes home | Beside "Everyone has gone home." on Today | Once a day for each location | 2.4 | No Velo, the words stay |
| Velo trots onto the name | The logo on the first page after a person's first sign-in | Once for each person | 1.2 | The logo |

After the first look at an empty day, Velo is already there when the page opens.
The welcome is on the invitation, "No salon yet" or "Choose a salon", whichever a
new person meets first. A person who goes straight to Today does not get it. The
name is there from the first draw, so the page never moves.

The paw means the app is at work, or has finished. Velo means the day is at one
of its edges, or that a person is new. Orange is only on what is done: the combed
line. Velo stands for the salon, never for one client's pet.

### The brand

The product is PomBop, its mascot is Velo, and VELANI is the company behind it.
The files in `web/src/brand` and in the iPhone's asset catalog are the supplied
artwork: espresso on a light page, ivory on a dark one. They are never redrawn,
recolored, set in a font or given a line under the name. A moment moves Velo as a
whole and turns it a few degrees, and it ends exactly where the artwork has it.

Starting shows the logo in the middle of an ivory or espresso page, with nothing
that turns or fills. The iPhone's launch screen and the page after it are the same
picture in the same place. Words come only after four seconds. The pages on the way
into a salon stand on the same ground. Inside a salon the page is neutral, and
Velo is in the sidebar and in the moments above, nowhere else.

### Timings

Every transition takes its time and its curve from this list. The iPhone's own
sheets keep the system's timing, and the (i) opens in one.

| Name | Seconds | Curve | For |
| --- | --- | --- | --- |
| press | 0.12 | arrive | A finger goes down |
| swap | 0.18 | glide | A label gives way to another |
| noticeIn, noticeOut | 0.24, 0.16 | arrive, leave | A notice, and the panel of the (i) on the web |
| sheetIn, sheetOut | 0.32, 0.2 | arrive, leave | A panel the app draws |
| row | 0.36 | glide | A row changes group |
| fade | 0.18 | glide | All of these with Reduce Motion, except row |
| confirmationHold | 1.6 | | A confirmation stays before it folds away |

With Reduce Motion a row is in its new place at once. A fade there would still
slide the rows around it. `MotionTiming.animation(reduced:)` on the iPhone and the
media query in `motion.css` on the web make that choice.

### Where each moment is in the code

**The check** is in the shared button bar of both apps (`ActionBar`), which a sheet
uses too. The bar gets what is being saved, what to say once it is saved, and
whether the server has confirmed it. Only `VisitModel.done` says so, and only an
answer from the server sets it. The line stands where the button was. When there is
a next step, its button opens under the line in the place of the last one as soon as
the check has closed, and can be pressed at once. In a sheet the line stays for
`confirmationHold` and leaves with the sheet, and Close or a swipe leaves earlier.
What was saved reads the same everywhere: a green check, the first sentence in bold
in the color of the text, any more in the quieter color, all of it starting where the
words of the page start. An error or a warning that has a mark reads the same way: only
its mark is red or amber. A short note under a field has no mark, so its words keep the
color.
Payments, clients, setup and booking choose where it stands and what it says, and all
draw it with this shared line.

**The combed line and the row** are on Today. `TodayModel` keeps the day it last
read (`day`) and the day the list shows (`shown`). The two part while something
covers the list, so a pet marked ready on its own screen moves its row when the
person is back and looking. Only a pet that changed group in front of the person
moves its row. Nothing plays on a first look, for another location or date, after a
break of more than 90 seconds, or for a pet whose line was combed before. An answer
that left before a visit moved is dropped, or it would send the row back.

**Velo on an empty day** is on Today with no appointments, and `PlayedOnce`
remembers the person, the salon and the date.

**Velo going home** is on Today beside its words. The words show while no
place is taken, a pet came today and no other is expected. The places are the whole
salon's, so a groomer is not told so while another groomer's pet waits. Velo
trots out only for a person who had the list open when the last one left, and
`PlayedOnce` remembers the location and the date.

While rows move on the web, the browser sends no press to the parts it shows
moving. `moveRows` passes the press to the row or the button the person sees there.

### Where nothing moves

- Prices, times, names and counts. They change in place.
- Alerts about a pet, failed saves and errors. They appear and stay, with no shake.
- What the server has not confirmed. The paw works and no check is drawn.
- A list that refreshes itself. Only a pet that changed group moves its row.
- Anything under a field while a person is typing.
- The (i) at rest. It does not draw attention to itself.
- Tabs, buttons at rest and the background. No drawing repeats, and only the paw
  loops, while there is work.

## Why

- The people who use this look at it all day. A movement they meet forty times
  has to be over before they would wait for it.
- Velo met once a day is a character. The same picture on every save
  would be in the way.
- Reduce Motion shows the last frame, so nobody loses what a moment said. The
  words beside it say it too, and the drawings are hidden from VoiceOver.

## What it costs

The paw's outline, the functions that move it and Velo, and the sizes of the
artwork exist twice, in `web/src/core` (`motion.ts`, `brand.ts`) and in
`ios/VelaniGroom` (`Motion/MotionDrawings.swift`, `Design/Brand.swift`). A
change to one is a change to both. The alternative was a library that plays
recorded animations on both, which is a package, a file format and a tool.

A row that changes group on the web uses the browser's view transitions. A
browser without them moves the row at once.

## How it is checked

`web/tests/motion.test.ts` and `ios/VelaniGroomTests/MotionTests.swift` hold the
same tables: the sum of every part's coordinates for the paw, and where Velo is, at
set instants. The web test also reads the Swift files and compares the outline and the
timings, and compares the timings in `motion.css`. `web/tests/brand.test.ts` fails when
a file of the artwork is changed, or differs between the two apps. Both check that a moment stands still when it is over,
that nothing jumps between two frames, and that the check starts on the loader's
paw. The `motion` scenes show each moment at its start, on its way and at its end.

The web walk opens the first page and checks that nothing moves, that nothing
takes the focus and that joining works while Velo still trots, then opens it again
and finds Velo standing. The iPhone build films the first sign-in
and every moment (`ios/scripts/videos.sh`), also with Reduce Motion on.

A picture of the end cannot show that a moment played. The first films did: on
the iPhone every drawing jumped to its last frame, the words of a moving row
crossed each other, and the welcome lost its start while the keyboard left.
Drawings now count the frames the screen shows, so a stall pauses them. A test now watches a drawing on the screen from its first
frame to its last. A row that changes group must not be clipped by its card, so
the groups on Today use a card that does not clip, and the first and last rows keep
to its corners when they are pressed.

`tests/today.test.ts` and `TodayModelTests.swift` hold the same tests for when a row
moves, when its line is combed and when the last pet goes home, and
`visitSteps.test.ts` and `VisitStepsTests.swift` for when a save is confirmed. The
web walks press the next step while the last one is still being confirmed, and a row
while another one moves. The iPhone build films each moment in its own screen, also
with Reduce Motion on.

## Not checked

A simulator cannot show how smooth a movement is on an iPhone in the hand, or how
the success tap feels.
