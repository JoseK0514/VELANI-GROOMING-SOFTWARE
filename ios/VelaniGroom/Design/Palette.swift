import SwiftUI
import UIKit

/// One color in both appearances. The values stay as hex so the tests can
/// measure contrast on the exact numbers the app draws.
struct Tone: Equatable, Sendable {
    let light: UInt32
    let dark: UInt32

    var color: Color {
        Color(uiColor: UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}

/// Every color the app uses. Screens take colors from here and nowhere else.
enum Palette {
    /// VELANI orange. It fills the one primary action on a screen.
    static let brand = Tone(light: 0xEC6A24, dark: 0xEC6A24)
    /// The label on a brand-filled button.
    static let onBrand = Tone(light: 0x000000, dark: 0x000000)
    /// Orange dark or light enough to read as text: links and text buttons.
    static let accentText = Tone(light: 0xA8430D, dark: 0xFFA873)

    static let text = Tone(light: 0x000000, dark: 0xFFFFFF)
    static let secondaryText = Tone(light: 0x6B6B70, dark: 0xA1A1A6)

    /// Done, ready, saved.
    static let positive = Tone(light: 0x1E7B34, dark: 0x30D158)
    /// Failed, blocked, destructive.
    static let danger = Tone(light: 0xC4261D, dark: 0xFF6961)
    /// Needs a person to look.
    static let caution = Tone(light: 0x8A5A00, dark: 0xFFD60A)
    /// The fill of a destructive button, under a white label.
    static let dangerFill = Tone(light: 0xC4261D, dark: 0xC4261D)
    static let onDangerFill = Tone(light: 0xFFFFFF, dark: 0xFFFFFF)

    static let screen = Tone(light: 0xF2F2F7, dark: 0x000000)
    static let card = Tone(light: 0xFFFFFF, dark: 0x1C1C1E)
    static let separator = Tone(light: 0xE3E3E8, dark: 0x38383A)
    /// The fill of a control that cannot be used right now.
    static let fill = Tone(light: 0xE4E4EA, dark: 0x2C2C2E)
    /// The label on that fill. Quieter than a live button, still easy to read.
    static let onFill = Tone(light: 0x55555A, dark: 0xB4B4B9)
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}
