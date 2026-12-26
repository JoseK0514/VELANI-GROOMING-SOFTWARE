# iPhone app

Swift and SwiftUI, iOS 18 and later, no third-party interface libraries. The
only packages are Apple's, for the generated API client.

## Layout

| Path | Holds |
| --- | --- |
| `project.yml` | The definition of the Xcode project. The project file is generated from it. |
| `VelaniGroom/App` | The app's entry point. |
| `VelaniGroom/API` | How the app reaches the server. The client itself is generated from `contract/openapi.yaml` on every build. |
| `VelaniGroom/Account` | Who is signed in: the person, the session, the token in the Keychain. |
| `VelaniGroom/SignIn` | Signing in with an email and a code. |
| `VelaniGroom/Salon` | Answering an invitation, creating a salon, picking one of several. |
| `VelaniGroom/Shell` | Which screen opens for whom, the four tabs, and More. |
| `VelaniGroom/Today` | The salon's day and one visit, from arrival to pickup. |
| `VelaniGroom/Booking` | The calendar, new visits, and moving or canceling one. |
| `VelaniGroom/Clients` | Clients, pets, documents, photos and signatures. |
| `VelaniGroom/Payments` | What a visit owes, payments and refunds. |
| `VelaniGroom/Review` | Changes that wait for an owner. |
| `VelaniGroom/Setup` | Hours, services, extra charges, agreements and the team. |
| `VelaniGroom/Motion` | How things move, and what stands still with Reduce Motion. |
| `VelaniGroom/Entry` | The layout and fields shared by the screens a person passes on the way in. |
| `VelaniGroom/Design` | The design system: colors, sizes, the primary button, the paw, status lines. |
| `VelaniGroom/Gallery` | Debug only: a catalog of the design system, and one scene for each state of each screen. |
| `VelaniGroom/Resources` | Colors and icon for the system, and `Localizable.xcstrings` with English and Spanish. |
| `VelaniGroomTests` | Unit tests. |
| `scripts` | What the automated build runs. |

## Open it on a Mac

The project file is not committed. It is created by a script that also copies
the API contract to where the client generator reads it. Run the script once
after cloning, and again whenever `contract/openapi.yaml` or `project.yml`
changes:

```bash
brew install xcodegen
```

```bash
ios/scripts/prepare.sh && open ios/VelaniGroom.xcodeproj
```

The first build asks to trust the OpenAPIGenerator plugin. It is Apple's, and
it is what writes the API client.

## Checks

Every push that touches `ios/` builds the app on a Mac at GitHub, runs the
tests in an iPhone simulator, and saves pictures of the gallery and of every
scene in English, Spanish, light, dark and the largest text size. The pictures
are attached to the run as `gallery-screenshots`.

A word after a scene's name in `scripts/scenes/*.txt` asks for more pictures of
it: `large` for the largest text, `small` for the smallest iPhone that runs
iOS 18, and `keyboard` or `keyboard=2` with the keyboard open in the first or
second text field, and `menu=2` with the second menu of the page open. `scripts/screenshots.sh` says what each picture is called.

To look at one state yourself, launch a debug build with `-scene` and a name
from `Gallery/DebugScene.swift`, such as `-scene signInWrongCode`. A scene
never touches the server or the Keychain. `-galleryPage 0` opens the catalog.

A simulator shows layout, color, text and translation. It does not show how
the app feels in a hand, in a wet salon, or on a slow connection. Those need
a real iPhone.

### Against the real server

`scripts/live-server/run.sh` builds the app's network code on Linux, with the
client generated from the contract at the versions in `project.yml`, and runs it
against the server and a new database on the same machine. It covers signing in,
the account, shared phones, devices, invitations, leaving, closing and deleting.
It needs Swift 6.2, PostgreSQL and Node:

```
(cd backend && npm ci && npm run build)
ios/scripts/live-server/run.sh                      # everything
ios/scripts/live-server/run.sh --filter Devices     # one part
```

The first build takes some minutes. Emails go to a file and everybody is made
up. It does not cover the screens, the Keychain or how iOS itself sends a
request: the Keychain is replaced by memory, and `StandIns.swift` holds the few
other things Linux does not have.

## Three ways to build

| Configuration | For | Servers |
| --- | --- | --- |
| Debug | Development. The only one with the gallery and the scenes | Staging |
| Beta | TestFlight | Staging |
| Release | The App Store | None yet. It stops until `project.yml` has the production addresses, and it refuses a staging or local one |

`scripts/preflight.sh <folder> [simulator]` builds Beta and Release without
signing and checks what is inside: addresses, permission texts, privacy
manifest, icon, and that nothing of the gallery is there. It uploads nothing.
What is left before Apple is in
`docs/handoff/exceptional-pass/03-apple-checklist.md`.

## Rules

- Screens take colors from `Palette` and sizes from `Metrics`.
- Every string a person reads is in `Localizable.xcstrings` with a Spanish
  translation. `scripts/check_strings.py` fails the build when the catalog has
  a string without Spanish, and `scripts/check_export.py` fails it when the
  code shows a string the catalog does not have.
- A screen's decisions live in a model with no SwiftUI in it, so they are
  tested without a screen. The view draws what the model says.
- A model reaches the server through a protocol such as `AccountAPI` or
  `SalonAPI`. Tests and scenes pass `ScriptedAccount` and `ScriptedSalon`;
  the app passes `LiveAccount` and `LiveSalon`.
- The contract marks a field that may be empty in a way the Swift generator
  reads as "always present". `scripts/contract_for_swift.py` rewrites those
  fields in the copy the generator reads. The contract itself stays as it is.
- Text uses the system text styles, so it grows with the person's text size.
- The app says "Saved" only after the server confirms.
- The app's name is PomBop. The logo, Velo and their sizes are in
  `Design/Brand.swift`, the brand's colors in `Design/Palette.swift`, and the
  launch screen in `Config/Info.plist`. The folders, the target and the bundle
  identifier `com.velanigroom.app` keep their earlier names.

## Not here yet

Working offline. A visit goes from booking to pickup on
the phone; the decisions behind that are in
`docs/decisions/0008-iphone-visit-steps.md`,
`docs/decisions/0010-pickup-and-payment.md` and
`docs/decisions/0012-calendar-and-booking.md`. No booking, no step and no
payment has been sent to the staging server from a phone.

Today has not been run against the staging server from a phone. The
decisions behind it are in `docs/decisions/0007-iphone-today.md`.

Sign-in has not been run with a real code on a real iPhone. The decisions
behind it are in `docs/decisions/0006-iphone-sign-in.md`.
