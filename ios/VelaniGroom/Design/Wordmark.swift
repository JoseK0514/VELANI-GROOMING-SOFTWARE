import SwiftUI

/// The name with the dog beside it, for the screens a person sees before they are in a salon.
struct Wordmark: View {
    var body: some View {
        HStack(spacing: Metrics.space8) {
            Image(systemName: "dog.fill")
                .font(.title3)
                .accessibilityHidden(true)
            Text(verbatim: "VELANI")
                .font(.headline)
                .tracking(3)
        }
        .foregroundStyle(Palette.text.color)
        .accessibilityElement(children: .combine)
    }
}
