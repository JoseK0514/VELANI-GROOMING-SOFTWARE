import SwiftUI

/// A label and its value on one row of a list, such as "Breed" and
/// "Goldendoodle". At the largest text sizes the value drops under the label.
struct FactRow: View {
    let label: LocalizedStringKey
    /// The value, already in the person's language.
    let value: String

    var body: some View {
        LabeledContent {
            Text(verbatim: value)
                .foregroundStyle(Palette.text.color)
        } label: {
            Text(label)
        }
    }
}
