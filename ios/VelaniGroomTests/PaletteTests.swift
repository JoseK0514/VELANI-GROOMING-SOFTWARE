import Foundation
import Testing
@testable import VelaniGroom

/// Contrast is measured on the numbers the app draws, in both appearances,
/// against the levels WCAG 2.1 sets: 4.5 to 1 for text, 3 to 1 for marks.
struct PaletteTests {
    enum Appearance: CaseIterable {
        case light
        case dark
        /// Dark, in a sheet over the page.
        case raised
    }

    static let textOnSurfaces: [(name: String, tone: Tone)] = [
        ("text", Palette.text),
        ("secondaryText", Palette.secondaryText),
        ("accentText", Palette.accentText),
        ("positive", Palette.positive),
        ("danger", Palette.danger),
        ("caution", Palette.caution),
    ]

    @Test(arguments: Appearance.allCases)
    func textReadsOnTheScreenAndOnCards(_ appearance: Appearance) {
        for surface in [Palette.screen, Palette.card, Surfaces.brand.screen, Surfaces.brand.card] {
            for entry in Self.textOnSurfaces {
                let ratio = contrast(value(entry.tone, appearance), value(surface, appearance))
                #expect(ratio >= 4.5, "\(entry.name) on a surface is \(ratio) to 1 in \(appearance)")
            }
        }
    }

    @Test(arguments: Appearance.allCases)
    func buttonLabelsReadOnTheirFill(_ appearance: Appearance) {
        let brand = contrast(value(Palette.onBrand, appearance), value(Palette.brand, appearance))
        let destructive = contrast(value(Palette.onDangerFill, appearance), value(Palette.dangerFill, appearance))
        #expect(brand >= 4.5, "the brand button label is \(brand) to 1")
        #expect(destructive >= 4.5, "the destructive button label is \(destructive) to 1")
    }

    @Test(arguments: Appearance.allCases)
    func aButtonThatCannotBeUsedStillShowsItsLabel(_ appearance: Appearance) {
        for fill in [Surfaces.app.fill, Surfaces.brand.fill] {
            let ratio = contrast(value(Palette.onFill, appearance), value(fill, appearance))
            #expect(ratio >= 4.5, "the label of an unavailable button is \(ratio) to 1")
        }
    }

    @Test func aDarkSheetIsLighterThanThePageUnderIt() {
        #expect(luminance(Palette.screen.raised) > luminance(Palette.screen.dark))
        #expect(luminance(Palette.card.raised) > luminance(Palette.screen.raised))
        #expect(luminance(Palette.fill.raised) > luminance(Palette.card.raised))
    }

    private func value(_ tone: Tone, _ appearance: Appearance) -> UInt32 {
        switch appearance {
        case .light: tone.light
        case .dark: tone.dark
        case .raised: tone.raised
        }
    }

    /// The WCAG contrast ratio of two sRGB colors.
    private func contrast(_ a: UInt32, _ b: UInt32) -> Double {
        let first = luminance(a)
        let second = luminance(b)
        return (max(first, second) + 0.05) / (min(first, second) + 0.05)
    }

    private func luminance(_ hex: UInt32) -> Double {
        func channel(_ shift: UInt32) -> Double {
            let value = Double((hex >> shift) & 0xFF) / 255
            return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
    }
}
