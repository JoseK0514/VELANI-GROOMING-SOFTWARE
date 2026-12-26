# What PomBop keeps about people

The facts behind the privacy page, the app's privacy manifest
(`ios/VelaniGroom/Resources/PrivacyInfo.xcprivacy`) and the answers in App
Store Connect (`docs/app-review/privacy-answers.md`). When one of them
changes, change all four. It describes the code. It is not legal advice.

PomBop has no ads, analytics, tracking or crash reporting of its own, and
sends no message to a salon's clients.

## Who keeps it

| Company | What it holds | What for |
| --- | --- | --- |
| Neon | The database, and the private storage with photos, documents and signatures | Keeping the salon's records |
| Vercel | Nothing of the salon's on purpose. It runs the web app and the server, so every request passes through it with its network address. The server's own log lines name a path and an error, never a person | Hosting |
| Resend | The emails it sends: the address, the subject and the text, which can hold a sign-in code or an invitation | Codes, invitations and notices about the account |
| Apple | What App Store Connect and TestFlight collect by themselves, under Apple's terms | Distribution |

Each provider keeps its own copies, logs and backups for the time set in its
account. **Those times are not written here because nobody has read them from
the accounts yet.** It is an owner item below.

## People who work at a salon

| What | Where | Who sees it | How long | How it goes |
| --- | --- | --- | --- | --- |
| Name, email, language of the account | `users`, `sign_in.user` | The person. The salon sees the name and email on its own record of them | While the account exists | Deleting the account erases it at once |
| Password, emergency code, staff PIN, sign-in codes | `sign_in.account`, `sign_in.staff_pin`, `sign_in.verification`, as a one-way hash | Nobody. The emergency code is shown once | Until changed, used or replaced. A new password erases the emergency code, and a password reset also erases the person's PINs. A sign-in code works 5 minutes | With the account. The daily job clears old codes |
| Sessions: kind of device, its name as the app gives it, such as "iPhone" (never a serial number), first and last use | `sign_in.session` | The person, in Account | 12 hours after the last use, or up to 90 days on a device they chose to trust, ending after 30 days unused | Signing out, signing out everywhere, or deleting the account |
| Shared devices: the name an owner gives them, the kind of device, who shared it and when it was last used | `sign_in.shared_device` | The salon's owners | Until removed, or 90 days unused | An owner removes it, or the salon is erased |
| Tries at a code or password, by email and network address, as a one-way hash | `sign_in.throttle` | Nobody | About a day | Cleared when somebody asks for a code, and by the daily job |
| The salon's record of the person: name, email, roles, shifts, days off, services, commission | `memberships` and the tables under it | Owners. The front desk sees names, shifts and services | While the salon exists | Deleting the account unties it: the email is replaced, and the name the salon wrote stays |

Face ID stays on the iPhone. The app learns only "yes" or "no" from iOS, and
the server does not know that anyone uses it.

## Clients of a salon and their pets

| What | Where | Who sees it | How long | How it goes |
| --- | --- | --- | --- | --- |
| Contacts: name, phone, email, language, channel, who may pick up | `customers`, `customer_contacts` | Owners and front desk. A groomer sees the contacts of the pets given to them | While the salon exists | Removing a contact, merging clients, or erasing the salon. Archiving erases nothing |
| Answers about messages and photos | `consents` | The same | The same | With the salon |
| Pets: breed, size, coat, weight, birth date, preferences, alerts, some about the pet's health | `pets`, `pet_alerts` | Owners and front desk. A groomer sees the pets given to them | The same | With the salon |
| Visits: appointments, steps, who accepted the price, who picked up, notes | `appointments`, `appointment_events`, `price_acceptances`, `notes` | The same | The same | With the salon. History is added to and never rewritten |
| Photos | Private storage, listed in `photos` | The same, by an address that works 5 minutes | The same | With the salon. An upload no record took goes after 7 days, by the daily job |
| Documents and signatures | Private storage, listed in `documents` and `agreement_signatures` | Documents: also the pet's groomer. Signatures: owners and front desk | The same | With the salon |
| Payments: amount, form of payment, reference, note, tip. Never a card number | `payments` | Owners and front desk | The same | With the salon |
| History of changes and stored answers to repeated requests | `audit_log`, `client_changes` | Owners, in part | The same | With the salon |

A photo is kept as the camera made it, so it can hold the date or the place.
The privacy page says so.

## The salon

Its name, the address and phone of each location, hours, prices and the texts
clients sign. Anyone who works there can read what their role needs.

## On the iPhone and in the browser

| What | Where | How it goes |
| --- | --- | --- |
| The sign-in | iPhone: Keychain, on that phone alone, not in backups to another phone. Browser: a cookie scripts cannot read | Signing out |
| Work not confirmed on a visit: a price with the name of who accepted it, a step, or a payment with its reference and note | `unfinishedVisits`, in `UserDefaults` or the browser's storage | When it is confirmed, or on signing out. It is not used after 48 hours, and goes the next time something is kept. An iPhone backup can hold it |
| Small choices: last location, calendar view, days to start from, the app lock | `UserDefaults` or the browser's storage | The personal ones on signing out, the rest on deleting the app |

`UserDefaults` is the only API in our code that Apple asks a reason for. Its
reason is `CA92.1`. A search of the four packages that ship in the app
(`swift-openapi-runtime`, `swift-openapi-urlsession`, `swift-http-types`,
`swift-collections`) found none of the listed APIs.

## Erasing, in the four cases

| Case | At once | Later | What stays |
| --- | --- | --- | --- |
| Leaving a salon | Access, PIN and sessions in that salon | | The account, and the salon's record of the person |
| Deleting the account | Sign-in, email, password, codes, PINs, sessions, and every membership | A random mark that names nobody goes after 30 days, so a repeated request gets the same answer | What the person did, under the name the salon wrote |
| Closing a salon | Everyone's access. Scheduled appointments are cancelled | An owner can open it again for 30 days. Then its rows and files are erased | Nothing of the salon in the database or the storage. Provider backups last as long as each provider keeps them |
| Asking as a client | Nothing by itself | The salon corrects or archives. There is no button that erases one client | The salon's records |

## Not settled

1. **The daily job is not switched on.** It is `backend/src/server/daily.ts`,
   and `erase_salon` in the database does the erasing. Until it runs, a closed
   salon cannot be opened after 30 days but its data stays, and forgotten
   uploads stay too. The privacy page and the app both promise the erasing, so
   switch it on before the first salon can close. It needs `CRON_SECRET`, a
   daily schedule, and a storage key that may list and delete files.
   `docs/environments.md` has the steps.
2. **How long the law asks a salon to keep records.** Thirty days is the app's
   starting value.
3. **How long Neon, Vercel and Resend keep backups, logs and sent emails.**
   Read it from each account and write it above.
4. **Erasing one client.** The law may ask for it. Today a salon can only
   archive.
