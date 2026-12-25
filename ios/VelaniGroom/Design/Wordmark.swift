import SwiftUI

/// The official VELANI Groom artwork. The files in the asset catalog are the
/// supplied ones, unchanged. They are never redrawn, recolored or set in a font.
enum Brand {
    /// The product's name. It is the same in every language.
    static let name = "VELANI Groom"
    /// Velo over the lettering: espresso on a light screen, ivory on a dark one.
    static let logo = Image(.groomLogo)
    /// The size of the logo's file, and the empty border the file has around the drawing.
    static let logoSize = CGSize(width: 2200, height: 1850)
    static let logoBorder = EdgeInsets(top: 87, leading: 132, bottom: 104, trailing: 131)
}

/// The logo, for the screens a person sees before they are in a salon.
struct Wordmark: View {
    /// It grows with the text, until it would crowd the smallest phone.
    @ScaledMetric(relativeTo: .headline) private var height = 124.0

    var body: some View {
        let scale = min(height, 148) / Brand.logoSize.height
        let border = Brand.logoBorder
        Brand.logo
            .resizable()
            .frame(width: Brand.logoSize.width * scale, height: Brand.logoSize.height * scale)
            // The empty border takes no room, so the lettering lines up with the words below it.
            .padding(EdgeInsets(
                top: -border.top * scale,
                leading: -border.leading * scale,
                bottom: -border.bottom * scale,
                trailing: -border.trailing * scale
            ))
            .accessibilityLabel(Text(verbatim: Brand.name))
    }
}
