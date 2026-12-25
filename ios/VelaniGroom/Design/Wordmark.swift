import SwiftUI

/// The official VELANI Groom artwork. The files in the asset catalog are the
/// supplied ones, unchanged. They are never redrawn, recolored or set in a font.
enum Brand {
    /// The product's name. It is the same in every language.
    static let name = "VELANI Groom"
    /// The Comb V with the lettering: charcoal on a light screen, ivory on a dark one.
    static let logo = Image(.groomLogo)
    /// The Comb V alone, for a place too small for the lettering.
    static let symbol = Image(.combV)
    /// The width of the logo for one point of height.
    static let logoShape: CGFloat = 1750 / 408
}

/// The logo, for the screens a person sees before they are in a salon.
struct Wordmark: View {
    /// It grows with the text, until it would crowd the smallest phone.
    @ScaledMetric(relativeTo: .headline) private var height = 44.0

    var body: some View {
        Brand.logo
            .resizable()
            .scaledToFit()
            .frame(width: min(height, 64) * Brand.logoShape, height: min(height, 64))
            .accessibilityLabel(Text(verbatim: Brand.name))
    }
}
