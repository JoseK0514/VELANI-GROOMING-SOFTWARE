import SwiftUI

/// One thing that can be done with what a page shows.
struct ActionRow: Identifiable {
    let id: String
    let title: LocalizedStringKey
    /// What the person should know before they choose it.
    var note: LocalizedStringKey?
    /// Cannot be taken back with one tap.
    var isDestructive = false
    /// What is being saved, in place of the title.
    var working: String?
    let action: () -> Void
}

/// What else can be done with what a page shows. Each step is a row of a card,
/// in line with the rest of the page. The ones that cannot be taken back stand
/// in a card of their own, so a finger does not find them by mistake.
struct ActionRows: View {
    let rows: [ActionRow]

    var body: some View {
        VStack(spacing: Metrics.space16) {
            card(rows.filter { !$0.isDestructive })
            card(rows.filter(\.isDestructive))
        }
        .motion(Motion.row, value: rows.map(\.id))
    }

    @ViewBuilder
    private func card(_ group: [ActionRow]) -> some View {
        if !group.isEmpty {
            RowCard {
                ForEach(group) { row in
                    VStack(spacing: 0) {
                        if row.id != group.first?.id { EntryDivider() }
                        ActionRowButton(row: row)
                    }
                    .transition(.opacity)
                }
            }
            .transition(.opacity)
        }
    }
}

private struct ActionRowButton: View {
    let row: ActionRow
    @Environment(\.isEnabled) private var isEnabled

    private var color: Color {
        if !isEnabled { return Palette.onFill.color }
        return row.isDestructive ? Palette.danger.color : Palette.accentText.color
    }

    var body: some View {
        Button(action: row.action) {
            Group {
                if let working = row.working {
                    HStack(spacing: Metrics.space12) {
                        PawProgress(size: 22)
                        Text(verbatim: working)
                    }
                    .foregroundStyle(Palette.secondaryText.color)
                    .transition(.opacity)
                } else {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.title)
                            .foregroundStyle(color)
                        if let note = row.note {
                            Text(note)
                                .font(.subheadline)
                                .foregroundStyle(Palette.secondaryText.color)
                        }
                    }
                    .transition(.opacity)
                }
            }
            .font(.body)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
        .disabled(row.working != nil)
        .motion(Motion.swap, value: row.working)
    }
}
