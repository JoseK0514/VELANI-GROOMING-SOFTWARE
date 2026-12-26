import SwiftUI

/// The three dots at the end of a row, for what can be done with what the row
/// shows. The row itself stays quiet text. A page's main action never goes in
/// here, and neither does anything a person must see before they act.
struct OptionsMenu<Options: View>: View {
    /// Who or what the options are for, such as "Options for Carlos Santiago".
    let label: String
    @ViewBuilder let options: Options

    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Menu {
            options
        } label: {
            Image(systemName: "ellipsis")
                .font(.body.weight(.medium))
                .foregroundStyle(isEnabled ? Palette.text.color : Palette.onFill.color)
                .frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        // The order here is the order a person reads, also when the menu opens upward.
        .menuOrder(.fixed)
        .accessibilityLabel(Text(verbatim: label))
    }
}
