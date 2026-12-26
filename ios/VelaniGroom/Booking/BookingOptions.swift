import SwiftUI

/// One thing that can be done from a menu of options.
struct MenuOption: Identifiable {
    let id: String
    let title: LocalizedStringKey
    /// Cannot be taken back with one tap. These come last, after a line.
    var isDestructive = false
    /// A line sets it apart from what is above it.
    var isApart = false
    let action: () -> Void
}

/// What else can be done with a row or a part of a page, behind one quiet button at its side.
struct OptionsMenu: View {
    /// What the options are for, such as "Options for Coco".
    let label: String
    let options: [MenuOption]
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        if !options.isEmpty {
            Menu {
                ForEach(Array(options.enumerated()), id: \.element.id) { index, option in
                    if index > 0, option.isApart || (option.isDestructive && !options[index - 1].isDestructive) { Divider() }
                    Button(option.title, role: option.isDestructive ? .destructive : nil, action: option.action)
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.semibold))
                    // The dots stay inside their button at the largest text sizes.
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .foregroundStyle(isEnabled ? Palette.secondaryText.color : Palette.onFill.color)
                    .frame(width: Metrics.minimumTarget, height: Metrics.minimumTarget)
                    .contentShape(Rectangle())
            }
            // In the order given, with what cannot be undone last, also when it opens upward.
            .menuOrder(.fixed)
            .accessibilityLabel(Text(verbatim: label))
        }
    }
}
