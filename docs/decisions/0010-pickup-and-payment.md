# 0010. Pickup and payment on both apps

## Decision

A visit that is ready can now be finished. One screen shows what is owed,
takes how the client paid, the tip and who takes the pet, and ends with one
button. The iPhone and the web have the same screen, rules, words and test
cases. Cancelling, moving and no-shows come later.

The owner chose these:

- **One pickup screen.** Payment, tip and handover are separate calls to the
  server, and staff see them as one step.
- **Household contacts who may pick up are listed.** For anyone else, any
  staff member can release the pet after writing that person's name and who
  authorized it.
- **The tip is an optional amount that staff type.** It goes to the pet's
  groomer unless they change it. The app suggests no percentages.
- **A payment can be split.** Staff save one, see what is left and add the
  next.
- **A pet can leave with money owed.** The screen warns with the exact amount
  and then allows it. The visit can still take a payment afterward.
- **Any staff member can undo a wrong entry. Only the owner records a
  refund.** Nothing is erased: an undone entry stays on the visit with who
  undid it and when.
- **A client never owes a refund again.** Money given back lowers what the
  visit earned. The one exception is money returned before the price was
  accepted, such as a deposit: the price agreed on later is owed in full.
- **The ways to pay are cash, ATH Móvil, card, bank transfer, check and
  other.** The app writes down what was paid. It never charges anyone and
  never keeps a card number.

The app decides these:

- **The money goes first, then the tip, then the pet.** A finished visit
  cannot go back to ready, while money can be recorded at any time. If
  something fails halfway, the payment is on the books and the pet is still
  in the salon.
- **Each part is its own try.** When one part fails, the screen lists each
  part as saved, not saved or without an answer. "Try again" sends only what
  is left, under the same keys, so no payment is recorded twice.
- **The visit is read again before each press.** If someone else recorded or
  undid money meanwhile, nothing is sent and the screen shows the new
  balance. If the pet already left, the screen closes and says so.
- **How they paid and who takes the pet start empty.** A choice already made
  would be saved by mistake on a busy day.
- **Money still owed is marked in the total, and the button repeats the
  amount.** What needs explaining is behind the screen's one (i).
- **The button can always be pressed.** If an answer is missing, nothing is
  sent, and the screen moves to that field and says what it needs.
- **ATH Móvil, cash and card come first, as large choices.** The other ways
  open under one line. Recording ATH Móvil says to check the transfer in the
  salon's own ATH Móvil, because the app does not verify it.
- **A pickup that was not finished is kept on the device,** as described in
  0008. When the visit opens again it is read first, and only the part that
  is missing is offered.
- **A payment cannot be more than what is owed.** Anything extra is a tip or
  change.
- **A reference with 13 or more digits in a row is refused,** with spaces,
  dots or dashes between them or not. That is the shortest card number. The
  two apps and the server refuse it, in the note as well.
- **A payment with a refund on it cannot be undone.** The owner undoes the
  refund first, as the server requires.
- **The confirmation appears only after the server answers,** where the
  person is looking, and names what was saved and what is still owed.

## Why

Recording the same money twice, or hiding money that was saved, would make
the salon's books wrong and start an argument with a client. Three calls can
fail in three places, so the screen says which part is saved instead of
saying that the whole pickup failed.

An unpaid client at the door is the salon's decision and not the app's. The
app makes the amount impossible to miss and lets staff decide.

## What it costs

- A pickup with a payment and a tip makes four requests. On a slow
  connection the person watches the button name each part.
- A salon that wants to record more than is owed has to put it in the tip.
- Money returned to pay another way has to be undone and recorded again. A
  refund would leave the visit paid for less. The refund's (i) says so.

## How it is checked

- The same test cases run on both apps against a scripted salon that follows
  the server's rules, including lost answers, two people on one visit, and a
  handover that fails after the money was saved.
- The web's calls also run against the real server code and a test database:
  a split payment with a tip, an undo, a refund, a later payment, a pet that
  leaves with money owed, and an answer that is lost.
- Both apps are photographed in English and Spanish, light and dark, with
  waiting and confirmed states and with very long names.

## Not checked

- No payment has been sent to the staging server from either app.
- No Rams review has run on these screens.
- Nobody has used the screens on a real iPhone or at a salon's counter.
- No groomer has read the Spanish.
