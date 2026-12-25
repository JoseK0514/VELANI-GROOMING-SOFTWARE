# 0011. Clients and pets on the iPhone and the web

## Decision

Clients is a list from A to Z with one search field. The server searches
and pages; the apps never filter. A client opens to a page with the people,
pets, answers, agreements and visits. A pet opens to its own page with
alerts, facts, groom card, photos, documents, notes and prices.

- **A new client is the least a visit needs**: name, phone, language, and
  one pet's name, kind and size. Two optional questions, about messages and
  photos, are recorded as consents after the client is saved.
- **A phone the salon already has does not block.** The form shows who has
  it and their pets, offers to open them, and still adds the new client.
- **`NewClientForm` and `NewPetForm` stand on their own** in both apps, so
  booking opens the same forms and rules.
- **Files follow decision 0005.** Open an upload, send the bytes to storage,
  then save the record. A try that fails goes on from where it stopped.
- **The apps offer what the server allows.** Owners and front desk edit.
  Only owners set a pet's prices. A groomer adds alerts, notes, photos and
  documents, and reads the rest.

## Details that are easy to get wrong

- **One form is one client.** Its ids are made when the form opens. After a
  lost answer the same change goes out with the same try. If the server says
  the id is taken, the earlier try arrived, and the app reads that client.
- **The client can be saved and an answer not.** The form then keeps only
  the questions and sends only what is left. Closing it opens the client.
- **Empty means erase.** The server replaces a whole pet or contact, so an
  empty field goes out as `null`. The generated Swift bodies leave out what
  is nil, and `ExplicitNulls` puts it back.
- **A weight nobody touched goes back exactly.** Pounds round, and saving
  the breed must not change the grams.
- **Pet prices are replaced as a list.** A price for a retired service is
  not on screen and goes along unchanged.
- **HEIC is drawn again as a JPEG**, because most browsers cannot show it.
  So is a photo over 20 MB. If the device cannot draw it, it goes as it is.
- **Merging goes one way.** The open client stays and the chosen duplicate
  disappears into it.
- **The web page talks to storage directly**, so its content policy names
  the storage. `FILES_ORIGIN` on the web app holds the scheme and host of
  the API's `FILES_ENDPOINT`. The bucket needs a CORS rule for the web app's
  address: methods GET and PUT, headers `content-type` and `if-none-match`.
  Without the variable, no file can be sent or seen on the web.

## Not here yet

- The server has no list of a client's signatures. The app shows the ones
  made on the open page, and a visit says which are missing.
- The server lists photos by visit only. A pet's page shows the photos of
  its latest visit that has begun.
- Opening a document is for owners and front desk, also when a groomer
  filed it.
- The search is accent-sensitive on the server: "Maria" does not find
  "María".
