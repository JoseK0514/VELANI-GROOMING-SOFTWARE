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

/// A name with its amount beside it, or under it where both do not fit on one line.
struct AmountLine: View {
    let title: String
    let amount: String
    var amountFont = Font.body

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                name
                Spacer(minLength: 0)
                value
            }
            VStack(alignment: .leading, spacing: 2) {
                name
                value
            }
        }
        .foregroundStyle(Palette.text.color)
    }

    private var name: some View {
        Text(verbatim: title)
            .font(.headline)
    }

    private var value: some View {
        Text(verbatim: amount)
            .font(amountFont)
            .monospacedDigit()
    }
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

/// One pet's visit as a row. The pet and its time or what is owed share the
/// first line, the client and the groomer the second, and the third says where
/// the visit stands and since when, unless the title over the row says it. Last
/// come the alerts that can hurt someone, in words.
struct DayRow: View {
    let visit: DayVisit
    let zone: TimeZone
    let showsGroomer: Bool
    /// The row is in a group of one status, such as Done.
    var isUnderItsTitle = false
    /// Where the small photos come from. A list without them shows no place for one.
    var faces: PetFaces?

    @Environment(\.dynamicTypeSize) private var typeSize

    private var isShort: Bool { isUnderItsTitle && visit.isSaidByItsTitle }

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            // At the largest text the photo goes above the words, so a name keeps the width of the row.
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space8))
                : AnyLayout(HStackLayout(alignment: .top, spacing: Metrics.space12))
            layout {
                if let faces {
                    PetFace(name: visit.petName, photoId: visit.photoId, faces: faces)
                }
                VStack(alignment: .leading, spacing: 2) {
                    line {
                        pet
                    } end: {
                        when
                            .font(.subheadline)
                            .monospacedDigit()
                            // It stays on one line. A long name wraps beside it.
                            .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
                    }
                    line {
                        Text(verbatim: visit.customerName)
                            .font(.subheadline)
                            .foregroundStyle(Palette.secondaryText.color)
                    } end: {
                        if showsGroomer { groomer }
                    }
                    if !isShort { standing }
                    if !visit.alerts.critical.isEmpty { alerts }
                }
            }
            RowArrow()
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    /// The name, and what tells it from another pet with the same one.
    private var pet: Text {
        let name = Text(verbatim: visit.petName).font(.headline).foregroundStyle(Palette.text.color)
        let kind = Text(verbatim: visit.kindName).font(.subheadline).foregroundStyle(Palette.secondaryText.color)
        return Text("\(name) \(kind)")
    }

    /// One line for each, with its mark in front, so two of them never read as one.
    private var alerts: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(visit.alerts.critical.enumerated()), id: \.offset) { _, alert in
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space4) {
                    Image(systemName: "exclamationmark.triangle")
                        .accessibilityHidden(true)
                    Text(verbatim: alert.code.name)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .font(.subheadline)
        .fontWeight(.medium)
        .foregroundStyle(Palette.caution.color)
    }

    /// Two parts on one baseline. At the largest text the second goes under the first.
    private func line(@ViewBuilder _ start: () -> some View, @ViewBuilder end: () -> some View) -> some View {
        let isLarge = typeSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Metrics.space12))
        return layout {
            start()
                .multilineTextAlignment(.leading)
                // A long name goes on in the next line. It is never cut.
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            end()
                .multilineTextAlignment(isLarge ? .leading : .trailing)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var when: some View {
        if let owed = visit.owedCents {
            owedText(owed)
                .foregroundStyle(Palette.text.color)
        } else if visit.status == .scheduled {
            Text(verbatim: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone))
                .foregroundStyle(Palette.text.color)
        } else if isShort, visit.status == .completed {
            Text(verbatim: DayWords.time(visit.statusSince, in: zone))
                .foregroundStyle(Palette.secondaryText.color)
                .accessibilityLabel(Text(verbatim: visit.statusLine(in: zone).text))
        }
    }

    @ViewBuilder private var groomer: some View {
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

    private var standing: some View {
        let line = visit.rowLine(in: zone)
        return Text(verbatim: line.text)
            .font(.subheadline)
            .fontWeight(line.tone == .quiet ? .regular : .medium)
            .foregroundStyle(line.tone.color)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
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
