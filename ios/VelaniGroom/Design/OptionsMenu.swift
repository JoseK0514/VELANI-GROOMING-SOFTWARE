import SwiftUI

/// The three dots at the end of a row, for what can be done with what the row
/// shows. The row itself stays quiet text. A page's main action never goes in
/// here, and neither does anything a person must see before they act.
struct OptionsMenu<Options: View>: View {
    /// Who or what the options are for, such as "Options for Carlos Santiago".
    let label: String
    @ViewBuilder let options: Options

    var body: some View {
        Menu {
            options
        } label: {
            RowMark(symbol: "ellipsis")
        }
        // The order here is the order a person reads, also when the menu opens upward.
        .menuOrder(.fixed)
        .accessibilityLabel(Text(verbatim: label))
    }
}

/// Adds one more to the part of a page it stands beside, such as a contact.
struct AddButton: View {
    /// What it adds, for VoiceOver and for the large picture of a long press.
    let title: LocalizedStringKey
    let action: () -> Void

    var body: some View {
        Button(action: action) { RowMark(symbol: "plus") }
            .accessibilityLabel(Text(title))
            .accessibilityShowsLargeContentViewer { Label(title, systemImage: "plus") }
    }
}

/// A mark alone, in the color of the text, with room for a finger around it.
private struct RowMark: View {
    let symbol: String
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Image(systemName: symbol)
            .font(.body.weight(.medium))
            // Any larger, the mark is wider than its room and touches the edge of its card.
            .dynamicTypeSize(...DynamicTypeSize.accessibility2)
            .foregroundStyle(isEnabled ? Palette.text.color : Palette.onFill.color)
            .fingerRoom(.center)
    }
}
