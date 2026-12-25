import SwiftUI

extension Animation {
    /// For a part that comes in, leaves or changes place. Short, and without a bounce.
    static let booking = Animation.easeOut(duration: 0.22)
}

/// A quiet line that says how things stand.
struct PartNote: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(verbatim: text)
            .font(.subheadline)
            .monospacedDigit()
            .foregroundStyle(Palette.secondaryText.color)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Metrics.space4)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A card that holds the place of one still being read.
struct WaitingCard: View {
    let title: LocalizedStringKey
    var minHeight: CGFloat = 60

    var body: some View {
        WorkingLine(title)
            .padding(.horizontal, Metrics.space16)
            .frame(minHeight: minHeight)
            .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }
}

/// Which of the salon's locations the screen is about.
struct LocationMenu: View {
    let locations: [BookingLocation]
    let current: BookingLocation
    let onChoose: (String) -> Void

    var body: some View {
        Menu {
            Picker("Location", selection: Binding(get: { current.id }, set: { onChoose($0) })) {
                ForEach(locations) { location in
                    Text(verbatim: location.name).tag(location.id)
                }
            }
        } label: {
            HStack(spacing: Metrics.space4) {
                Text(verbatim: current.name)
                    .font(.body)
                    .fontWeight(.medium)
                    .multilineTextAlignment(.leading)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.footnote.weight(.semibold))
                    .accessibilityHidden(true)
            }
            .frame(minHeight: Metrics.minimumTarget)
            .contentShape(Rectangle())
        }
        .tint(Palette.accentText.color)
        .padding(.horizontal, Metrics.space4)
        .accessibilityLabel("Location")
        .accessibilityValue(Text(verbatim: current.name))
    }
}

// MARK: Days

/// A week or a month of days, one of them chosen.
struct DaysGrid: View {
    let days: [String]
    let day: String
    let today: String
    let isClosed: (String) -> Bool
    /// How many pets are booked on a day. Left out, the days show no numbers.
    var count: ((String) -> Int?)?
    /// Days before this one cannot be chosen.
    var notBefore: String?
    let onChoose: (String) -> Void
    let onMove: (Int) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var isMonth: Bool { days.count > 7 }

    var body: some View {
        VStack(spacing: Metrics.space4) {
            head
            VStack(spacing: 0) {
                names
                ForEach(Array(weeks.enumerated()), id: \.offset) { _, week in
                    HStack(alignment: .top, spacing: 0) {
                        ForEach(0..<7, id: \.self) { column in
                            if let one = week[column] {
                                cell(one)
                            } else {
                                Color.clear
                                    .frame(maxWidth: .infinity)
                                    .frame(height: Metrics.minimumTarget)
                            }
                        }
                    }
                }
            }
            .id(days.first)
            .transition(.opacity)
        }
        .padding(.horizontal, Metrics.space4)
        .padding(.top, Metrics.space8)
        .padding(.bottom, Metrics.space12)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
        .animation(reduceMotion ? nil : .booking, value: days.first)
    }

    private var head: some View {
        HStack(spacing: 0) {
            Text(verbatim: BookingWords.monthTitle(isMonth ? days.first ?? day : day))
                .font(.headline)
                .foregroundStyle(Palette.text.color)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            turn("chevron.backward", isMonth ? "Previous month" : "Previous week", by: -1, isOn: !isBlocked(before: days.first ?? day))
            turn("chevron.forward", isMonth ? "Next month" : "Next week", by: 1, isOn: true)
        }
        .padding(.leading, Metrics.space12)
    }

    private func turn(_ symbol: String, _ label: LocalizedStringKey, by step: Int, isOn: Bool) -> some View {
        Button { onMove(step) } label: {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(isOn ? Palette.accentText.color : Palette.onFill.color.opacity(0.5))
                .frame(width: Metrics.minimumTarget, height: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isOn)
        .accessibilityLabel(label)
    }

    /// The seven names do not fit side by side at the largest text sizes. Each day says its own name to VoiceOver.
    private var names: some View {
        HStack(spacing: 0) {
            ForEach(BookingDates.week(of: day), id: \.self) { one in
                Text(verbatim: BookingWords.weekdayShort(one))
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
                    .frame(maxWidth: .infinity)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .padding(.bottom, 2)
        .accessibilityHidden(true)
    }

    /// The days in rows of seven, with nothing where the month has not begun or is over.
    private var weeks: [[String?]] {
        guard let first = days.first else { return [] }
        var cells: [String?] = Array(repeating: nil, count: BookingDates.weekday(of: first)) + days
        while cells.count % 7 != 0 { cells.append(nil) }
        return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<$0 + 7]) }
    }

    private func isBlocked(_ one: String) -> Bool {
        notBefore.map { one < $0 } ?? false
    }

    private func isBlocked(before one: String) -> Bool {
        isBlocked(BookingDates.adding(days: -1, to: one))
    }

    private func cell(_ one: String) -> some View {
        let isChosen = one == day
        let closed = isClosed(one)
        let booked = count?(one)
        let label = BookingWords.dayLabel(one, count: booked, isClosed: closed)
        let color = if isChosen {
            Palette.screen.color
        } else if one == today {
            Palette.accentText.color
        } else if closed || isBlocked(one) {
            Palette.secondaryText.color
        } else {
            Palette.text.color
        }
        return Button { onChoose(one) } label: {
            VStack(spacing: 2) {
                Text(verbatim: BookingDates.dayNumber(one).formatted())
                    .font(.body)
                    .fontWeight(one == today ? .bold : isChosen ? .semibold : .regular)
                    .foregroundStyle(color)
                    .frame(width: 36, height: 36)
                    .background(isChosen ? Palette.text.color : .clear, in: Circle())
                if count != nil {
                    // The line keeps its height while the number is on its way.
                    Text(verbatim: booked.flatMap { $0 > 0 ? $0.formatted() : nil } ?? " ")
                        .font(.footnote)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .monospacedDigit()
            // Two digits fill the circle at this size. A long press shows the day larger.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.vertical, 2)
            .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(isBlocked(one) ? 0.45 : 1)
        .disabled(isBlocked(one))
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: isChosen)
        .accessibilityLabel(Text(verbatim: label))
        .accessibilityAddTraits(isChosen ? .isSelected : [])
        .accessibilityShowsLargeContentViewer { Text(verbatim: label) }
    }
}

// MARK: Times

/// Every open time of the day, under the groomer it is with. While they are
/// read again the ones on screen stay in place, and cannot be pressed.
struct TimesList: View {
    let open: OpenTimes?
    let zone: TimeZone
    /// The groomer who stands first, and why.
    let usualId: String?
    let usualNote: LocalizedStringKey
    let choice: TimeChoice?
    let isReading: Bool
    /// What to say when the day has no time at all.
    let empty: String
    let onChoose: (TimeChoice) -> Void

    @ScaledMetric(relativeTo: .body) private var exactWidth: CGFloat = 92
    @ScaledMetric(relativeTo: .body) private var windowWidth: CGFloat = 160

    var body: some View {
        Group {
            if let open {
                VStack(alignment: .leading, spacing: Metrics.space16) {
                    if open.groomers.allSatisfy(\.times.isEmpty) {
                        PartNote(empty)
                    }
                    ForEach(open.groomers, id: \.groomer.id) { entry in
                        groomer(entry)
                    }
                }
                .opacity(isReading ? 0.45 : 1)
                .disabled(isReading)
            } else {
                blanks
            }
        }
        .animation(.easeOut(duration: 0.18), value: isReading)
        .animation(.easeOut(duration: 0.18), value: open == nil)
    }

    private func groomer(_ entry: GroomerTimes) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            name(entry.groomer)
                .padding(.horizontal, Metrics.space4)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
            if entry.times.isEmpty {
                PartNote(String(localized: "No open times this day."))
            }
            grid(entry, entry.times.filter(\.dropOff.isWindow), width: windowWidth)
            grid(entry, entry.times.filter { !$0.dropOff.isWindow }, width: exactWidth)
        }
    }

    private func name(_ groomer: PersonRef) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) { nameParts(groomer) }
            VStack(alignment: .leading, spacing: 2) { nameParts(groomer) }
        }
    }

    @ViewBuilder
    private func nameParts(_ groomer: PersonRef) -> some View {
        Text(verbatim: groomer.name)
            .font(.headline)
            .foregroundStyle(Palette.text.color)
        if groomer.id == usualId {
            Text(usualNote)
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
        }
    }

    @ViewBuilder
    private func grid(_ entry: GroomerTimes, _ times: [OpenTime], width: CGFloat) -> some View {
        if !times.isEmpty {
            LazyVGrid(columns: Self.columns(width), spacing: Metrics.space8) {
                ForEach(times, id: \.dropOff) { time in
                    chip(time, isChosen: choice?.groomer.id == entry.groomer.id && choice?.dropOff.isSameTime(as: time.dropOff) == true) {
                        onChoose(TimeChoice(groomer: entry.groomer, dropOff: time.dropOff))
                    }
                }
            }
        }
    }

    /// As many columns as fit. A column is never wider than the narrowest iPhone's page.
    private static func columns(_ width: CGFloat) -> [GridItem] {
        [GridItem(.adaptive(minimum: min(width, 270)), spacing: Metrics.space8)]
    }

    private func chip(_ time: OpenTime, isChosen: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Text(verbatim: BookingWords.time(time.dropOff, in: zone))
                    .font(.body)
                    .foregroundStyle(isChosen ? Palette.screen.color : Palette.text.color)
                Text(verbatim: BookingWords.placesLeft(time.placesLeft))
                    .font(.footnote)
                    .foregroundStyle(isChosen ? Palette.screen.color : Palette.secondaryText.color)
            }
            .monospacedDigit()
            .multilineTextAlignment(.center)
            .padding(.horizontal, Metrics.space4)
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity, minHeight: 56)
        }
        .buttonStyle(TimeChipStyle(isChosen: isChosen))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    private var blanks: some View {
        LazyVGrid(columns: Self.columns(exactWidth), spacing: Metrics.space8) {
            ForEach(0..<8, id: \.self) { _ in
                RoundedRectangle(cornerRadius: Metrics.space12, style: .continuous)
                    .fill(Palette.fill.color.opacity(0.6))
                    .frame(height: 56)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Getting the open times")
    }
}

private struct TimeChipStyle: ButtonStyle {
    let isChosen: Bool

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: Metrics.space12, style: .continuous)
        configuration.label
            .background(isChosen ? Palette.text.color : configuration.isPressed ? Palette.fill.color : Palette.card.color, in: shape)
            .contentShape(shape)
            .animation(.easeOut(duration: 0.18), value: isChosen)
    }
}

// MARK: Saved, and not read

/// A circle and a check that draw themselves once, when the server has saved something.
struct BookedCheck: View {
    var size: CGFloat = 22

    @State private var isDrawn = false
    @ScaledMetric(relativeTo: .body) private var textScale: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let side = size * textScale
        let line = StrokeStyle(lineWidth: side * 0.075, lineCap: .round, lineJoin: .round)
        let end: CGFloat = isDrawn || reduceMotion ? 1 : 0
        ZStack {
            Circle()
                .inset(by: side * 0.125)
                .trim(from: 0, to: end)
                .stroke(style: line)
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.42), value: isDrawn)
            CheckLine()
                .trim(from: 0, to: end)
                .stroke(style: line)
                .animation(.easeOut(duration: 0.24).delay(0.28), value: isDrawn)
        }
        .foregroundStyle(Palette.positive.color)
        .frame(width: side, height: side)
        .opacity(reduceMotion && !isDrawn ? 0 : 1)
        .animation(.easeOut(duration: 0.2), value: isDrawn)
        .onAppear { isDrawn = true }
        .accessibilityHidden(true)
    }
}

private struct CheckLine: Shape {
    func path(in rect: CGRect) -> Path {
        func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + rect.width * x / 24, y: rect.minY + rect.height * y / 24)
        }
        var path = Path()
        path.move(to: point(8, 12.4))
        path.addLine(to: point(10.7, 15.1))
        path.addLine(to: point(16, 9.6))
        return path
    }
}

/// What the server just saved, in words that name it.
struct SavedNote: View {
    let notice: Notice

    var body: some View {
        HStack(alignment: .top, spacing: Metrics.space8) {
            BookedCheck()
            Text("\(Text(verbatim: notice.head).fontWeight(.semibold)) \(Text(verbatim: notice.detail).foregroundStyle(Palette.secondaryText.color))")
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.body)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// A part of a page that could not be read, with a way to try again.
struct UnreadPart: View {
    let notice: Notice
    let onRetry: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            StatusNote(.review, notice: notice)
                .padding(.top, Metrics.space4)
            Button("Try again", action: onRetry)
                .font(.body.weight(.semibold))
                .tint(Palette.accentText.color)
                .frame(minHeight: Metrics.minimumTarget)
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }
}

/// What an owner still has to set up, in place of a calendar nobody could book on.
struct MissingSetup: View {
    let gaps: [BookingRules.Gap]
    let isOwner: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "This salon cannot take bookings yet"))
            EntryCard {
                ForEach(Array(gaps.enumerated()), id: \.offset) { index, gap in
                    if index > 0 { EntryDivider() }
                    Text(verbatim: gap.text)
                        .font(.body)
                        .foregroundStyle(Palette.text.color)
                        .padding(.horizontal, Metrics.space16)
                        .padding(.vertical, Metrics.space12)
                        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                }
            }
            PartNote(isOwner ? String(localized: "Add what is missing in More.") : String(localized: "Ask an owner to add what is missing."))
        }
    }
}

enum SheetPart {
    static let title = "title"
}

/// Scrolls to a part of the page when there is one to show.
private struct BringsPart: ViewModifier {
    let part: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        ScrollViewReader { page in
            content.task(id: part) {
                guard let part else { return }
                // A part that has just appeared cannot be scrolled to before it has its place.
                try? await Task.sleep(for: .milliseconds(80))
                guard !Task.isCancelled else { return }
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.3)) { page.scrollTo(part, anchor: .center) }
            }
        }
    }
}

extension View {
    /// For a scroll view: brings the part with this `id` into view.
    func brings(_ part: String?) -> some View {
        modifier(BringsPart(part: part))
    }

    /// Says what was saved to a person using VoiceOver, ahead of anything else waiting to be said.
    func saysSaved(_ notice: Notice?) -> some View {
        onChange(of: notice) { _, notice in
            guard let notice else { return }
            var words = AttributedString(notice.spoken)
            words.accessibilitySpeechAnnouncementPriority = .high
            AccessibilityNotification.Announcement(words).post()
        }
    }
}
