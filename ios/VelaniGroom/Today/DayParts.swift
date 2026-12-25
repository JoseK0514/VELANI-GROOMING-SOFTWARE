import SwiftUI

extension LineTone {
    var color: Color {
        switch self {
        case .quiet: Palette.secondaryText.color
        case .good: Palette.positive.color
        case .warning: Palette.caution.color
        case .bad: Palette.danger.color
        }
    }
}

/// The name of a group of rows, with how many it holds.
struct GroupTitle: View {
    let title: String
    var count: Int?

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            Text(verbatim: title)
                .font(.title3)
                .fontWeight(.semibold)
                .foregroundStyle(Palette.text.color)
            if let count {
                Text(verbatim: count.formatted())
                    .font(.title3)
                    .monospacedDigit()
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .padding(.horizontal, Metrics.space4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A card of rows a person can tap. A pressed row darkens inside the card's corners.
struct RowCard<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        EntryCard { content }
            .clipShape(RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }
}

/// Darkens a row while a finger is on it. In a card that does not clip its
/// rows, the first and the last one keep to the card's corners themselves.
struct RowPressStyle: ButtonStyle {
    var isFirst = false
    var isLast = false

    func makeBody(configuration: Configuration) -> some View {
        let top = isFirst ? Metrics.controlRadius : 0
        let bottom = isLast ? Metrics.controlRadius : 0
        configuration.label
            .background(
                configuration.isPressed ? Palette.fill.color : Color.clear,
                in: UnevenRoundedRectangle(
                    topLeadingRadius: top,
                    bottomLeadingRadius: bottom,
                    bottomTrailingRadius: bottom,
                    topTrailingRadius: top,
                    style: .continuous
                )
            )
    }
}

/// "Owes $55.00", with the amount in bold.
func owedText(_ cents: Int) -> Text {
    Text("Owes \(Text(verbatim: DayWords.money(cents)).fontWeight(.semibold))")
}

/// The arrow at the end of a row that opens something.
struct RowArrow: View {
    var body: some View {
        Image(systemName: "chevron.forward")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Palette.secondaryText.color)
            .accessibilityHidden(true)
    }
}

/// One pet's visit as a row: the pet, the client, and where the visit stands
/// and since when. A pet that has not arrived shows its drop-off time, a pet
/// that is ready shows what the client owes. With several groomers, owners
/// and front desk also see whose pet it is.
struct DayRow: View {
    let visit: DayVisit
    let zone: TimeZone
    let showsGroomer: Bool

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: Metrics.space4) {
                    names
                    side(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                names
                    .frame(maxWidth: .infinity, alignment: .leading)
                side(.trailing)
            }
            RowArrow()
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var names: some View {
        let line = visit.rowLine(in: zone)
        return VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: visit.petName)
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Text(verbatim: visit.customerName)
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
            Text(verbatim: line.text)
                .font(.subheadline)
                .fontWeight(line.tone == .quiet ? .regular : .medium)
                .foregroundStyle(line.tone.color)
        }
        .multilineTextAlignment(.leading)
    }

    @ViewBuilder
    private func side(_ alignment: HorizontalAlignment) -> some View {
        let arriving = visit.status == .scheduled
        let owed = visit.owedCents
        if arriving || owed != nil || showsGroomer {
            VStack(alignment: alignment, spacing: 2) {
                if let owed {
                    owedText(owed)
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(Palette.text.color)
                        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
                }
                if arriving {
                    // The time stays on one line. A long groomer name wraps under it.
                    Text(verbatim: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone))
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(Palette.text.color)
                        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
                }
                if showsGroomer {
                    if let groomer = visit.groomer {
                        Text(verbatim: groomer.name)
                            .font(.subheadline)
                            .foregroundStyle(Palette.secondaryText.color)
                    } else {
                        Text("No groomer")
                            .font(.subheadline)
                            .fontWeight(.medium)
                            .foregroundStyle(Palette.caution.color)
                    }
                }
            }
            .multilineTextAlignment(alignment == .trailing ? .trailing : .leading)
        }
    }
}

/// A screen that is not built yet, said plainly.
struct NotBuiltView: View {
    let title: LocalizedStringKey
    let symbol: String

    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label(title, systemImage: symbol)
            } description: {
                Text("This screen is not built yet.")
            }
            .background(Palette.screen.color)
        }
    }
}
