# 0005. Files stay in private storage and reach it through signed addresses

## Decision

A salon's documents, photos and signatures sit in one private bucket. The
API never carries their bytes. It signs two kinds of address:

- **To send a file.** `createUpload` answers with an address that takes one
  file of the declared type and the exact declared size, once, for ten
  minutes. The storage itself refuses anything else, so a phone on a bad
  connection sends the file straight to storage and the API stays small.
- **To view a file.** The three `…/url` operations answer with an address
  that works for five minutes and needs nothing else.

There is no public address and no table of uploads. A file's place is
`{salon}/{purpose}s/{upload id}`. The salon comes from the signed-in
request, never from what the app sends.

## How a file becomes part of a record

The app opens an upload, sends the file to storage, then names the upload
when it creates the document, photo or signature. Creating the record
checks three things:

1. A file is there, at the place for that purpose. A file sent as a photo
   cannot be filed as a signature, because the purpose is part of the place.
2. No other record keeps it. One file belongs to one record. The database
   enforces this too, so two requests reaching for one file cannot both win.
3. The file starts the way a file of its declared type does. A type is a
   claim; the first bytes are checked against it (`looksLike`). A PDF is a
   document and nothing else.

## Details that are easy to get wrong

- **Write-once is what makes the check hold.** The address signs
  `If-None-Match: *`, so the storage refuses a second file at the same
  place. Without it, someone holding the address could swap the file after
  it was checked. `tests/storage.live.test.ts` proves this against the real
  bucket; it runs only where the storage settings are present.
- **No checksum in the address.** The storage library adds, by default, the
  checksum of an empty body to a signed address. No real file matches it.
  The client turns that off, and `tests/storage.test.ts` checks the address
  carries nothing about the body.
- **"Not uploaded" is final, so it is said only when it is true.** The app
  gives up on a queued photo that is answered `not_uploaded`. Only the
  storage saying that this file does not exist counts. A wrong bucket, a
  refused key, a timeout or an outage answers 503, and the app tries again.
- **Storage is asked inside the database transaction.** The record and the
  check must agree, so the check runs while the record is being written.
  The wait is capped: one second to connect, three for an answer, two tries.
- **Asking again returns the same address.** The answer to `createUpload`
  is stored like every other change. It holds an address that stops working
  in ten minutes and no secret.
- **A second send that finds the file there is a success.** The storage
  answers 412 when the first try had arrived. The app goes on and files it.
- **Reviews.** A later review replaces the earlier one and each is in the
  audit log. A vaccination record is accepted only with the last day it
  counts, given at review or already on the document. Without the day it
  would count for good.
- **Signatures.** Any version the salon published can be signed, because
  the customer signed what was on the screen. Only a signature on the text
  now in force counts toward starting a groom.
- **Times from a device.** `signedAt`, `writtenAt` and `takenAt` later than
  the server's clock are recorded as the server's time, as with visit steps.
- **The groom card.** A visit counts once the pet has gone home, whatever
  was done, and says how it ended. A visit where nothing was done often
  carries the note the next groomer most needs.

## What it does not do

- A file that was uploaded and never filed is removed after seven days, by a
  daily job that is written and not switched on (`docs/environments.md`).
- Nothing fills in a note's translation yet. That needs a translation
  service, which is a later part.
- A groomer's reach over a pet comes from any appointment they were ever
  given for it, including a cancelled or old one. That rule predates files
  and now also covers the pet's notes, photos and groom card.
