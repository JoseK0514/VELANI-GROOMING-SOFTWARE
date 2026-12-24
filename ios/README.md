# iPhone app

Swift and SwiftUI, iOS 18 and later, no third-party interface libraries. The
only packages are Apple's, for the generated API client.

## Layout

| Path | Holds |
| --- | --- |
| `project.yml` | The definition of the Xcode project. The project file is generated from it. |
| `VelaniGroom/App` | The app's entry point. |
| `VelaniGroom/API` | How the app reaches the server. The client itself is generated from `contract/openapi.yaml` on every build. |
| `VelaniGroom/Design` | The design system: colors, sizes, the primary button, the paw, status lines. |
| `VelaniGroom/Gallery` | A debug-only catalog that shows each part of the design system in each state. |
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
tests in an iPhone simulator, and saves pictures of the gallery in English,
Spanish, light, dark and the largest text size. The pictures are attached to
the run as `gallery-screenshots`.

A simulator shows layout, color, text and translation. It does not show how
the app feels in a hand, in a wet salon, or on a slow connection. Those need
a real iPhone.

## Rules

- Screens take colors from `Palette` and sizes from `Metrics`.
- Every string a person reads is in `Localizable.xcstrings` with a Spanish
  translation. `scripts/check_strings.py` fails the build when one is missing.
- Text uses the system text styles, so it grows with the person's text size.
- The app says "Saved" only after the server confirms.
- The bundle identifier `com.velanigroom.app` and the display name `VELANI`
  are placeholders until the product name is decided.

## Not here yet

Every real screen, starting with sign-in.
