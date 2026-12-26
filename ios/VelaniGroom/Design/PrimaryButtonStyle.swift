import SwiftUI

/// The filled button for the one main action on a screen or sheet.
///
///     Button("Check in") { … }.buttonStyle(.primary)
///     Button("Mark as no-show") { … }.buttonStyle(.primaryDestructive)
struct PrimaryButtonStyle: ButtonStyle {
    enum Kind: Sendable {
        case brand
        case destructive
    }

    var kind: Kind = .brand

    func makeBody(configuration: Configuration) -> some View {
        PrimaryButtonBody(kind: kind, configuration: configuration)
    }
}

private struct PrimaryButtonBody: View {
    let kind: PrimaryButtonStyle.Kind
    let configuration: ButtonStyleConfiguration

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.surfaces) private var surfaces

    var body: some View {
        configuration.label
            .font(.headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(label)
            // The whole label shows, however little room its bar has.
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight)
            .background(fill, in: shape)
            .contentShape(shape)
            .opacity(configuration.isPressed ? 0.7 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous)
    }

    /// A button that cannot be used turns neutral, so its label stays readable
    /// in both appearances and it stops looking like the thing to tap.
    private var fill: Color {
        guard isEnabled else { return surfaces.fill.color }
        return switch kind {
        case .brand: Palette.brand.color
        case .destructive: Palette.dangerFill.color
        }
    }

    private var label: Color {
        guard isEnabled else { return Palette.onFill.color }
        return switch kind {
        case .brand: Palette.onBrand.color
        case .destructive: Palette.onDangerFill.color
        }
    }
}

extension ButtonStyle where Self == PrimaryButtonStyle {
    static var primary: PrimaryButtonStyle { PrimaryButtonStyle(kind: .brand) }
    static var primaryDestructive: PrimaryButtonStyle { PrimaryButtonStyle(kind: .destructive) }
}
