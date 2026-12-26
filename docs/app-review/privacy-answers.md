# Draft answers for App Store Connect

For the owner to type and confirm. The facts are in `docs/privacy-data-map.md`.
Apple's words: "'Collect' refers to transmitting data off the device in a way
that allows you and/or your third-party partners to access it for a period
longer than what is necessary to service the transmitted request in real time."
([App privacy details](https://developer.apple.com/app-store/app-privacy-details/),
read on 2026-12-26)

## App privacy

Tracking: **No**, for every type. Purpose: **App Functionality** only. Linked
to the person: **Yes**, for every type.

| Type | Why |
| --- | --- |
| Name, Email Address, Phone Number | Staff accounts, and the contacts a salon writes |
| Physical Address | The salon's own address |
| Payment Info | Apple counts the "form of payment". PomBop keeps "cash" or "ATH Móvil" and a reference, never a card or bank number |
| Other Financial Info | A groomer's commission |
| Purchase History | What a visit cost and what was paid |
| Photos or Videos | Pet photos and pictures of documents |
| Other User Content | Notes, documents and signatures |
| User ID | The account's own number |
| Device ID | The number the server gives a session and a shared device. It is not Apple's advertising identifier, which the app never reads |

Not collected: health and fitness, precise or coarse location as a type,
contacts from the phone, browsing and search history, usage data, diagnostics,
audio, sensitive information. Alerts can speak of a pet's health, which is
not a person's.

One to think about: a photo keeps what the camera wrote in it, which can hold
a place. The app does not read it. If the owner prefers a cautious answer,
declare Precise Location too, and add it to the manifest, or have the app
remove it before sending.

## Age rating

From [Apple's definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions),
read on 2026-12-26. Expected result: **4+**.

| Question | Answer | Why |
| --- | --- | --- |
| Parental controls, age assurance | No | It is a tool for work |
| Unrestricted web access | No | Links open the browser. The app has none inside |
| User-generated content | No | Apple means "the broad distribution of content created by users". Notes and photos stay inside one salon |
| Messaging and chat | No | Calls, messages and emails open the phone's own apps |
| Advertising | No | |
| Medical or treatment information, health topics | No | Alerts about a pet are the salon's notes |
| Profanity, violence, sexual content, alcohol, gambling, contests, loot boxes | None | |

## Encryption

See `export-compliance.md`: uses encryption, and only exempt encryption.

## Addresses

| Field | Value today | Before release |
| --- | --- | --- |
| Support URL | `https://<web app>/help` | Needs the production web address and a working help mailbox |
| Privacy policy URL | `https://<web app>/privacy` | Needs the lawyer's review. The page says it is a draft |
| Account deletion | In the app: More, the person's name, Delete account. Explained at `https://<web app>/help#delete-account` | Needs the account work of this cycle merged |

Each page answers signed out, in English and Spanish (`?lang=en`, `?lang=es`).
