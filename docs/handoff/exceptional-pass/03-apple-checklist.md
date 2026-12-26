# Apple and TestFlight: every line of handoff 03

Checked on 2026-12-26, on `claude/xp-apple`. **Done** has evidence that can be
run again. **Blocked** names what it waits for. **Owner** is a decision or an
account that only José has. Nothing was uploaded, signed or sent.

"Preflight" is `ios/scripts/preflight.sh`, which builds what would go to Apple
without signing it and looks inside.

## Release blockers

### Identity and build

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| Generator inputs hold the identity | Done | `ios/project.yml`: `com.velanigroom.app`, PomBop, iPhone alone. Preflight reads the same from the built app |
| Keep that identifier or change it | **Owner** | It cannot change on the app record after the first upload. `docs/pombop-migration.md` |
| Internal target and domains stay | Done | Not touched |
| Gallery and scripted answers are out of the distribution build | Done | They are compiled in Debug alone. Preflight finds none of their names in the compiled Release |

### Connection and brand

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| Server and public site, checked apart | Done | Each configuration names both in `ios/project.yml`. This fixed a real fault: the links to Help, Privacy and Terms opened `app.velanigroom.com`, which does not answer. Debug and Beta now open staging |
| No test address in a production build | Done | Release has no address and stops with the reason until it does. It also stops with a staging or local one. Both proved by preflight |
| The production addresses | **Owner** | Not decided |
| Old name out of what people read | Done, but one | Email texts say PomBop. The sender's name in Vercel still says VELANI. **Owner** |
| Preview both languages | Done | Help, Privacy and Terms in English and Spanish, light and dark, 390 and 320 px, looked at |
| Help destinations | Blocked | `help@velanigroom.com` does not exist. **Owner** |
| Approved final policies | Blocked | A lawyer. The draft note stays until then |

### Delete account

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| In More, Account | Done | More, the person's name, Delete account, on both apps. iPhone: `AccessTests`, "The only owner decides first", "Deleting twice after a lost answer is one try", "Two presses send one deletion". Web: `web/tests/access.test.ts` |
| Staff, several salons, last owner with appointments and balances | Done on the server | `backend/tests/leaving.test.ts` |
| Leaving, handing over and closing are separate | Done on the server | Decision 0018 |
| A sole owner can finish | Done on the server | Makes someone else an owner, or closes the salon, in the same place |
| Other people's records are protected | Done on the server | What the person recorded stays, under the name the salon wrote |
| Contacts, photos, consents, files, money and backups are documented | Done, but one | `docs/privacy-data-map.md`. How long each provider keeps backups has to be read from its account. **Owner** |

### Privacy

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| Required reasons | Done | `UserDefaults` alone, `CA92.1`, read only by the app |
| Actual data practices | Done | `docs/privacy-data-map.md` |
| Camera and photo words, both languages | Done | Read from the built app by preflight |
| No to the camera | Done | An alert with "Open Settings". Tests of `CameraDoor`, scene `clientsCameraOff` |
| Limited access to photos | Does not apply | Apple's own picker gives the app only what was chosen and asks for no access |
| Retry and cancel | Done | Tests of `FileModel`; a lost answer says "Not confirmed" and repeats safely |
| Cleanup of unused uploads | Blocked | Written and tested in `backend/src/server/daily.ts`. No schedule runs it. **Owner** |

### Reviewer walkthrough

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| Fictional salon that can be put back | Done | `npm run reviewer-salon`, `docs/reviewer-access.md`, with a test. Two pets called Luna, two owners |
| A password account that needs no forwarded code | Done | The same script. Both apps sign in with a password |
| Fresh install and a second device | Blocked | Needs a signed build and two iPhones |
| Luna, card, price, ready, payment, pickup, next visit | Blocked | Every step has tests. Not walked in one go on an iPhone against that salon |
| Sample photos | Not confirmed | The script was not run against real storage here |
| No live charges or notices | Done | The app charges nothing. No client in that salon has a channel |

## Work to prepare before handing off

| Line | State | Evidence or what is missing |
| --- | --- | --- |
| 1. Deletion explained: what goes, what stays, when | Done | `/help#delete-account`, English and Spanish, with a walk that opens it |
| 1. Cancel, repeat, lost answers, sessions ended | Done on the server | `backend/tests/leaving.test.ts` |
| 1. What the phone itself keeps is cleared | Done | `Session` forgets the token, the salon, the lock and unfinished work. Tests "leaves nothing here" and "The photos of the pets leave the phone's memory with the person" |
| 2. Manifest, with an inventory of APIs, targets and packages | Done | `ios/VelaniGroom/Resources/PrivacyInfo.xcprivacy`. One app target, four packages, none with a listed API |
| 2. Seen in the built product | Done | Preflight reads it from the app: 11 data types, no tracking |
| 2. Xcode's privacy report | Blocked | Xcode makes it from an archive, which needs a team to be useful |
| 3. Data map against the App Store answers and the policy | Done | `docs/app-review/privacy-answers.md`, for the owner to confirm |
| 3. Public addresses read while signed out | Done in the local web app | The production address does not exist |
| 3. No analytics or replay | Done | There is none in either app |
| 3. Face ID words | Done | Both languages, read from the built app. The lock and its fallback to the passcode have tests with a scripted phone. Real Face ID needs a real iPhone |
| 4. Review notes, Spanish walk, stable data | Done as drafts | `docs/app-review/review-notes.md`, `walk-through.es.md`. To be walked on the uploaded build before use |
| 4. Credentials kept out of the repository | Done | Typed only in App Store Connect |
| 4. No other sign-in needed | Done | PomBop has its own sign-in alone, so guideline 4.8 does not ask for another |
| 5. How it is sold | Done as a record | `docs/app-review/business-model.md`. $14.99 a month, nothing charged today |
| 5. How to charge | **Owner** | Four ways with Apple's rule for each. No StoreKit, price or link was added |
| 6. Cryptography listed | Done | `docs/app-review/export-compliance.md` |
| 6. `ITSAppUsesNonExemptEncryption` | Done | `NO`: only iOS's own HTTPS and Keychain. The owner signs the answer |
| 7. Scheme, versions, toolchain | Done | Scheme VelaniGroom. Debug, Beta for TestFlight, Release for the App Store. 0.1.0 (1), iOS 18.0 or later, built with the iOS 27.2 SDK in Xcode 27.2 |
| 7. Apple's minimum | Done | Xcode 26 or later with the iOS 26 SDK, since April 28, 2026 ([Apple](https://developer.apple.com/news/upcoming-requirements/)) |
| 7. Entitlements | Done | None are asked for |
| 7. Passwords saved in iCloud Keychain | Blocked | Needs the associated domain `webcredentials`: the Team ID, a file on the production web address and an entitlement. None exists, so iOS may not offer to save or fill the password. **Owner** for the first two |
| 7. Release built and inspected | Done | Preflight, for a phone and unsigned |
| 7. Launch | Done in a simulator | Beta opens sign-in even when it is asked for a debug scene. Release cannot be opened in earnest until it has addresses |
| 7. Archive, signing and real iPhones | Blocked | A team. **Owner** |

## After the review, with the owner

| Line | State |
| --- | --- |
| Before the first upload: team, record, bundle ID, signing, build number, test server, contact, export answers | **Owner**. `docs/app-review/owner-list.md` |
| Internal TestFlight: upload, testers, real iPhones, Face ID, large text, VoiceOver, no connection, shared devices, crash logs | Blocked by the first upload |
| External beta: description, feedback address, What to Test, notes, sign-in | What to Test and the notes are drafted. The feedback address waits for the mailbox |
| Public release: screenshots, age rating, addresses, privacy answers, terms, availability, production | Age and privacy answers are drafted. The rest is **Owner** or blocked by the production address |
