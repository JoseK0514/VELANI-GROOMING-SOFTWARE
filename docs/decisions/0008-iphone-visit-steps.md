# 0008. Moving a visit from arrival to ready on the iPhone

## Decision

The visit screen now changes a visit. Staff check a pet in, confirm the
price, start grooming and mark the pet ready. An owner or front desk can undo
a check-in made by mistake. Pickup, payment, cancelling, moving and no-shows
come next.

The owner chose these:

- **Arrival to ready is the first slice.** Pickup and payment follow as the
  second.
- **Staff record who accepted the price and how:** in person, by phone or by
  message.
- **Nothing tells the client the pet is ready.** The app sends no messages
  yet, so there is no switch that promises one. A ready visit shows the
  contacts first, each with a call button, and says to call.
- **With no connection a step is not saved.** The screen stays open, says the
  step was not saved and offers it again. Nothing typed is lost. Saving
  without a connection comes later.

The app decides these:

- **The foot of the screen holds one button:** the next step the server
  lists for this visit and this person. Steps that need a decision open a
  sheet: the price, how the grooming ended, the reason for an undo.
- **The screen changes only after the server confirms.** Until then the
  button gives way to a line that says what is being saved. A second tap
  sends nothing.
- **A step sent again is the same try.** Each try carries a key and the time
  of the tap. The server applies a key once, so a step whose answer was lost
  cannot be saved twice, and it keeps the time of the first tap.
- **A step someone else took first is not an error.** The screen reads the
  visit again, shows where it stands, and names who changed it and when if
  the server said so.
- **The price stays inside what was quoted.** A service quoted as a range
  moves in $5 steps between its two ends. An extra charge costs what the
  salon's price list says. Discounts and prices outside the range need an
  owner on the server, and the phone does not offer them yet.
- **An owner can start grooming while an agreement or a document is
  missing,** with a written reason. Anyone else sees what is missing and that
  an owner can start without it.
- **The phone offers a step only when the server lists it** in the visit's
  `nextActions`. The roles checked on the phone are a convenience; the
  server decides.

## Added later, on both apps

- **A lost answer is never called unsaved.** The screen says the step is not
  confirmed and offers to check the visit or to send the same try again.
  "Not saved" appears after a refusal, or after the visit was read and does
  not show the step.
- **What was typed and a step with no answer stay on the device** for 48
  hours, for that person, salon and visit. Signing out, another person
  signing in, or a session that ended removes them.
- **Nobody is chosen for the client.** With one contact that person is
  suggested. How they accepted is always asked. The page says who, how and
  how much above the button.
- **An amount can be typed** beside the $5 steps, inside what was quoted.
- **Secondary actions sit behind one "⋯" button** beside what they act on: a
  contact's call, message and edit, and the pet's corrections. The main
  step, safety alerts and money owed stay in view.

## Why

A wrong status on a pet is worse than a slow one. Showing a step as done
before the server has it would let two people act on different pictures of
the same pet, and the owner's rule is that the app never says an operation
succeeded until the backend confirms it.

A salon's connection drops. A retry that could record a second check-in or a
second accepted price would put wrong facts in the visit's history, so every
write names its try.

A switch that says "tell the client" with nothing behind it would leave a
pet waiting for a client who was never told.

## What it costs

- A step takes one round trip before the screen moves. On a slow connection
  the person waits with a line that says what is being saved.
- Staff cannot give a discount or go outside the quoted range from the
  phone yet.
- A step taken with no connection has to be taken again when it returns.

## Not checked

- No step has been sent to the staging server from a phone. The tests run
  the model against a scripted salon that follows the server's rules, and
  the live calls against recorded answers.
- No Rams review has run on these screens.
- No groomer has read the Spanish.
