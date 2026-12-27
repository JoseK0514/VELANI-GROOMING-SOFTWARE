import SwiftUI

/// What a sheet shows about its own change: on its way, or why it did not go through.
struct ClientsProgress: Equatable {
    var working: String?
    var notice: Notice?
    /// Somebody else changed it first: the notice asks for a look and the button rests.
    var isReview = false
}

extension ClientsSender {
    func progress(_ works: ClientsWork...) -> ClientsProgress {
        let trouble = trouble.flatMap { works.contains($0.work) ? $0 : nil }
        return ClientsProgress(
            working: working.flatMap { works.contains($0) ? $0.line : nil },
            notice: trouble?.notice,
            isReview: trouble?.isOvertaken ?? false
        )
    }
}

/// A second choice under the button of a sheet.
struct ClientsExtra {
    let title: LocalizedStringKey
    let action: () -> Void
}

/// A sheet for one change. After the server confirms, the line in the button's
/// place says what was saved, and then the sheet leaves by itself. A sheet
/// with no action only shows something.
struct ClientsSheet<Content: View>: View {
    let title: String
    let text: String?
    let action: String?
    let isDestructive: Bool
    let canAct: Bool
    let progress: ClientsProgress
    let warning: String?
    let info: ScreenInfo?
    let done: String?
    let extra: ClientsExtra?
    let isShort: Bool
    let holds: Bool
    let showing: String?
    let onAct: @MainActor () async -> Void
    let onDone: () -> Void
    let onClose: () -> Void
    let content: Content

    /// A scene opens with the confirmation already there, and keeps it.
    @State private var stays: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.displayScale) private var displayScale
    @Environment(\.dynamicTypeSize) private var typeSize

    /// - Parameters:
    ///   - warning: What to know before a step that cannot be undone. It stands right over the button.
    ///   - done: What the server confirmed, in the words shown to the person.
    ///   - isShort: A question that fits in half the screen.
    ///   - holds: Only its buttons close the sheet, because closing it means something.
    ///   - showing: What the person needs to see while they type, by its `id`.
    ///   - onDone: After the confirmation was shown, as the sheet leaves.
    ///   - onClose: As the person leaves without the change.
    init(
        title: String,
        text: String? = nil,
        action: String? = nil,
        isDestructive: Bool = false,
        canAct: Bool = true,
        progress: ClientsProgress = ClientsProgress(),
        warning: String? = nil,
        info: ScreenInfo? = nil,
        done: String? = nil,
        extra: ClientsExtra? = nil,
        isShort: Bool = false,
        holds: Bool = false,
        showing: String? = nil,
        onAct: @escaping @MainActor () async -> Void = {},
        onDone: @escaping () -> Void = {},
        onClose: @escaping () -> Void = {},
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.text = text
        self.action = action
        self.isDestructive = isDestructive
        self.canAct = canAct
        self.progress = progress
        self.warning = warning
        self.info = info
        self.done = done
        self.extra = extra
        self.isShort = isShort
        self.holds = holds
        self.showing = showing
        self.onAct = onAct
        self.onDone = onDone
        self.onClose = onClose
        self.content = content()
        _stays = State(initialValue: done != nil)
    }

    private var isBusy: Bool { progress.working != nil || done != nil }
    private var outcome: Notice? { isBusy ? nil : progress.notice }
    private var hasFoot: Bool { action != nil || progress.notice != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    PageOutcome(notice: outcome, noticeIsReview: progress.isReview)
                    VStack(alignment: .leading, spacing: Metrics.space4) {
                        Text(verbatim: title)
                            .font(.title2)
                            .fontWeight(.bold)
                            .foregroundStyle(Palette.text.color)
                            .accessibilityAddTraits(.isHeader)
                        if let text {
                            Text(verbatim: text)
                                .font(.body)
                                .foregroundStyle(Palette.secondaryText.color)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
                    content
                        .rests(isBusy)
                    if typeSize.isAccessibilitySize { warned }
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, hasFoot ? 0 : Metrics.space16)
                .frame(maxWidth: .infinity)
            }
            .tellsRoom()
            .scrollDismissesKeyboard(.interactively)
            .brings(showing, anchor: nil, after: .milliseconds(350))
            .bringsOutcome(outcome)
            .background(Palette.screen.color)
            .barAtFoot(isShown: hasFoot) {
                if hasFoot { foot }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action == nil || progress.isReview ? "Close" : "Cancel") {
                        onClose()
                        dismiss()
                    }
                    .tint(Palette.accentText.color)
                    .disabled(isBusy)
                }
                if let info {
                    ToolbarItem(placement: .primaryAction) { InfoButton(info) }
                }
            }
        }
        .interactiveDismissDisabled(isBusy || holds)
        .presentationDetents(isShort && !typeSize.isAccessibilitySize ? [.medium, .large] : [.large])
        .sensoryFeedback(.success, trigger: done) { _, done in done != nil }
        .sensoryFeedback(.error, trigger: progress.notice) { _, notice in notice != nil }
        .task(id: done) {
            guard done != nil, !stays else { return }
            try? await Task.sleep(for: .seconds(Motion.confirmationHold))
            guard !Task.isCancelled else { return }
            onDone()
            dismiss()
        }
    }

    @ViewBuilder private var warned: some View {
        if let warning {
            Text(verbatim: warning)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Metrics.space4)
                .padding(.bottom, Metrics.space4)
                .transition(.opacity)
        }
    }

    private var foot: some View {
        // At the largest text the words stand on the page, and the bar holds only its buttons.
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if !typeSize.isAccessibilitySize {
                if let outcome {
                    StatusNote(progress.isReview ? .review : .failed, notice: outcome)
                        .padding(.horizontal, Metrics.space4)
                        .transition(.opacity)
                }
                warned
            }
            if let action {
                if progress.working != nil || done != nil {
                    // As tall as the button it stands in for, so the sheet stays still.
                    SavingLine(working: progress.working ?? "", done: done ?? "", isDone: done != nil)
                        .transition(.asymmetric(insertion: .identity, removal: .opacity))
                } else {
                    Button {
                        Task { await onAct() }
                    } label: {
                        Text(verbatim: action)
                    }
                    .buttonStyle(PrimaryButtonStyle(kind: isDestructive ? .destructive : .brand))
                    .disabled(!canAct || progress.isReview)
                    .transition(.asymmetric(insertion: .opacity, removal: .identity))
                }
            }
            if let extra {
                // It keeps its place while the confirmation shows, so the button above does not move.
                LinkButton(extra.title, action: extra.action)
                    .disabled(isBusy)
                    .opacity(done == nil ? 1 : 0)
                    .accessibilityHidden(done != nil)
            }
        }
        .frame(maxWidth: 640)
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space12)
        .padding(.bottom, Metrics.space8)
        .frame(maxWidth: .infinity)
        .background(Palette.screen.color)
        // A line shows where the page passes under the bar.
        .overlay(alignment: .top) {
            Palette.separator.color.frame(height: 1 / displayScale)
        }
        .motion(Motion.noticeIn, value: outcome)
        .motion(Motion.noticeIn, value: warning)
        .motion(Motion.swap, value: isBusy)
        .announces(outcome)
    }
}

// MARK: Fields

extension View {
    /// Leaves a form as it looks while it is being saved, and out of reach of
    /// fingers and of VoiceOver. The line in the button's place says what is going on.
    func rests(_ isBusy: Bool) -> some View {
        allowsHitTesting(!isBusy).accessibilityHidden(isBusy)
    }

    /// Reads words aloud as they appear, for a person who does not see them come.
    func speaks(_ words: String?) -> some View {
        onChange(of: words) { _, words in
            if let words, !words.isEmpty { AccessibilityNotification.Announcement(words).post() }
        }
    }
}

/// What is wrong with a field, right under it.
struct ClientsProblem: View {
    let text: String
    var color: Color = Palette.danger.color

    var body: some View {
        Text(verbatim: text)
            .font(.footnote)
            .foregroundStyle(color)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Metrics.space4)
            .transition(.opacity)
    }
}

/// A text field with its label over it, room for more than one line, the
/// right keyboard, and what is wrong with what was typed.
struct ClientsField: View {
    enum Kind {
        case name, text, lines, phone, email, number
    }

    let label: LocalizedStringKey
    var kind: Kind = .text
    @Binding var text: String
    var prompt: String?
    var problem: String?
    var maxLength = 120
    /// Opens the keyboard as soon as the field appears.
    var focuses = false
    var onLeave: () -> Void = {}
    var onEnter: () -> Void = {}

    @FocusState private var isFocused: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The largest text wraps, so a name or a phone is read whole.
    private var axis: Axis { typeSize.isAccessibilitySize ? .vertical : .horizontal }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(label)
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(Palette.secondaryText.color)
                .padding(.horizontal, Metrics.space4)
                .accessibilityHidden(true)
            field
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .focused($isFocused)
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, 14)
                .frame(minHeight: Metrics.controlHeight, alignment: .topLeading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                .contentShape(Rectangle())
                .onTapGesture { isFocused = true }
                // What is wrong is part of the name, because a person can turn hints off.
                .accessibilityLabel(problem.map { Text("\(Text(label)) \(Text(verbatim: "(\($0))"))") } ?? Text(label))
            if let problem { ClientsProblem(text: problem).accessibilityHidden(true) }
        }
        .motion(Motion.noticeIn, value: problem)
        .speaks(problem)
        .keepsInSight(problem, while: isFocused)
        .onChange(of: text) { _, new in
            // A field that wraps takes Return as a new line, and only a note has lines.
            if kind != .lines, new.contains(where: \.isNewline) {
                text = new.filter { !$0.isNewline }
                isFocused = false
            } else if new.count > maxLength {
                text = String(new.prefix(maxLength))
            }
        }
        .onChange(of: isFocused) { _, isFocused in
            if isFocused { onEnter() } else { onLeave() }
        }
        .onAppear {
            if focuses { isFocused = true }
        }
    }

    private var hint: Text { Text(verbatim: prompt ?? "").foregroundStyle(Palette.secondaryText.color) }

    @ViewBuilder private var field: some View {
        switch kind {
        case .name:
            TextField(label, text: $text, prompt: hint, axis: axis)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
        case .text:
            TextField(label, text: $text, prompt: hint, axis: axis)
        case .lines:
            TextField(label, text: $text, prompt: hint, axis: .vertical)
                .lineLimit(3...8)
        case .phone:
            TextField(label, text: $text, prompt: hint, axis: axis)
                .keyboardType(.phonePad)
                .monospacedDigit()
        case .email:
            TextField(label, text: $text, prompt: hint, axis: axis)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
        case .number:
            TextField(label, text: $text, prompt: hint)
                .keyboardType(.decimalPad)
                .monospacedDigit()
        }
    }
}

/// A date that may be left out. The calendar opens under the field, and
/// nothing is written until the person picks a day.
struct ClientsDateField: View {
    let label: LocalizedStringKey
    /// "2026-12-24", or empty.
    @Binding var text: String
    /// Where the calendar opens while no day is chosen: the salon's date.
    let today: String?
    var isPast = false
    var problem: String?

    @State private var isOpen = false

    private static var calendar: Calendar {
        var calendar = CalendarDay.calendar
        calendar.locale = .autoupdatingCurrent
        return calendar
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(label)
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(Palette.secondaryText.color)
                .padding(.horizontal, Metrics.space4)
                .accessibilityHidden(true)
            VStack(spacing: 0) {
                HStack(spacing: Metrics.space12) {
                    Button { isOpen.toggle() } label: {
                        Group {
                            if text.isEmpty {
                                Text("Choose a date").foregroundStyle(Palette.accentText.color)
                            } else {
                                Text(verbatim: ClientWords.day(text)).foregroundStyle(Palette.text.color)
                            }
                        }
                        .font(.body)
                        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(label)
                    .accessibilityValue(Text(verbatim: text.isEmpty ? "" : ClientWords.day(text)))
                    if !text.isEmpty {
                        Button { text = "" } label: { Text("Clear").fingerRoom(.trailing) }
                            .tint(Palette.accentText.color)
                    }
                }
                .padding(.horizontal, Metrics.space16)
                if isOpen {
                    EntryDivider()
                    picker
                        .datePickerStyle(.graphical)
                        .labelsHidden()
                        .tint(Palette.accentText.color)
                        .environment(\.calendar, Self.calendar)
                        .environment(\.timeZone, .gmt)
                        // The calendar's grid does not fit a phone at the largest text sizes.
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                        .padding(.horizontal, Metrics.space8)
                        .transition(.opacity)
                }
            }
            .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            if let problem { ClientsProblem(text: problem) }
        }
        .motion(Motion.row, value: isOpen)
        .motion(Motion.noticeIn, value: problem)
        .speaks(problem)
    }

    @ViewBuilder private var picker: some View {
        let first = today.flatMap { CalendarDay($0)?.date } ?? .now
        let day = Binding<Date>(
            get: { CalendarDay(text)?.date ?? first },
            set: { text = CalendarDay(date: $0).text }
        )
        if isPast {
            DatePicker(label, selection: day, in: ...first, displayedComponents: .date)
        } else {
            DatePicker(label, selection: day, displayedComponents: .date)
        }
    }
}

/// A card of choices where one is picked.
struct ClientsChoice<Value: Hashable>: View {
    let title: LocalizedStringKey
    let options: [Value]
    let name: (Value) -> String
    let chosen: Value?
    let choose: (Value) -> Void

    init(_ title: LocalizedStringKey, _ options: [Value], name: @escaping (Value) -> String, chosen: Value?, choose: @escaping (Value) -> Void) {
        self.title = title
        self.options = options
        self.name = name
        self.chosen = chosen
        self.choose = choose
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle(title)
            RowCard {
                ForEach(Array(options.enumerated()), id: \.element) { index, option in
                    if index > 0 { EntryDivider() }
                    PickRow(title: name(option), isChosen: option == chosen) { choose(option) }
                }
            }
        }
    }
}

struct ClientsLanguage: View {
    let title: LocalizedStringKey
    @Binding var chosen: AppLanguage

    var body: some View {
        ClientsChoice(title, [AppLanguage.es, .en], name: \.name, chosen: chosen) { chosen = $0 }
    }
}

// MARK: Parts of a page

/// A part of a page, with its one action beside the title.
struct ClientsPart<Content: View>: View {
    let title: String
    var action: LocalizedStringKey?
    /// The action adds one more of what the part holds, so a plus sign says it.
    var adds: LocalizedStringKey?
    var onAct: (() -> Void)?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            if let adds, let onAct {
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                    GroupTitle(title: title)
                    Spacer(minLength: 0)
                    AddButton(title: adds, action: onAct)
                }
                // It lines up with the marks of the rows under it.
                .padding(.trailing, Metrics.space4)
            } else {
                head
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var head: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                GroupTitle(title: title)
                Spacer(minLength: 0)
                link
            }
            VStack(alignment: .leading, spacing: 0) {
                GroupTitle(title: title)
                link
            }
        }
        .frame(minHeight: Metrics.minimumTarget)
    }

    @ViewBuilder private var link: some View {
        if let action, let onAct { ClientsLink(action, action: onAct) }
    }
}

/// A choice as plain text that is only as wide as its words.
struct ClientsLink: View {
    let title: LocalizedStringKey
    let action: () -> Void

    init(_ title: LocalizedStringKey, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.body)
                .multilineTextAlignment(.leading)
                .padding(.horizontal, Metrics.space4)
                .fingerRoom()
        }
        .tint(Palette.accentText.color)
    }
}

/// One quiet line where a card would be, such as "No pets yet."
struct ClientsLine: View {
    let text: Text

    init(_ text: LocalizedStringKey) {
        self.text = Text(text)
    }

    init(verbatim text: String) {
        self.text = Text(verbatim: text)
    }

    var body: some View {
        text
            .font(.body)
            .foregroundStyle(Palette.secondaryText.color)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Metrics.space4)
    }
}

/// A row of a card. With an action it is a button with an arrow.
struct ClientsRow<Content: View>: View {
    var onOpen: (() -> Void)?
    @ViewBuilder let content: Content

    var body: some View {
        if let onOpen {
            Button(action: onOpen) {
                HStack(spacing: Metrics.space12) {
                    inside
                    RowArrow()
                }
                .padding(.trailing, Metrics.space16)
                .contentShape(Rectangle())
            }
            .buttonStyle(RowPressStyle())
        } else {
            inside
                .padding(.trailing, Metrics.space16)
                .accessibilityElement(children: .combine)
        }
    }

    private var inside: some View {
        content
            .multilineTextAlignment(.leading)
            .padding(.leading, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
    }
}

/// The lines of a row: a name, then what is known about it.
struct ClientsLines: View {
    struct Line {
        let text: String
        var tone: LineTone = .quiet
        var isPlain = false
        /// A phone number: one line, a little smaller where the largest text would break it.
        var isWhole = false
    }

    let title: String
    var isStrong = true
    let lines: [Line?]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: title)
                .font(isStrong ? .headline : .body)
                .foregroundStyle(Palette.text.color)
            ForEach(Array(lines.compactMap(\.self).enumerated()), id: \.offset) { _, line in
                Text(verbatim: line.text)
                    .font(.subheadline)
                    .monospacedDigit()
                    .foregroundStyle(line.isPlain ? Palette.text.color : line.tone.color)
                    .lineLimit(line.isWhole ? 1 : nil)
                    .minimumScaleFactor(line.isWhole ? 0.6 : 1)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// A card of rows that come and go. A row that leaves fades while the rest
/// close in, instead of the list jumping.
struct ClientsRows<Item: Identifiable, Row: View>: View {
    let items: [Item]
    @ViewBuilder let row: (Item) -> Row

    init(_ items: [Item], @ViewBuilder row: @escaping (Item) -> Row) {
        self.items = items
        self.row = row
    }

    var body: some View {
        RowCard {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                VStack(spacing: 0) {
                    if index > 0 { EntryDivider() }
                    row(item)
                }
                .transition(.opacity)
            }
        }
        .motion(Motion.row, value: items.map(\.id))
    }
}

/// What a client owes from earlier visits, each one a way to that visit, where it can be paid. Nothing when nothing is owed.
struct OwesPart: View {
    /// How many unpaid visits show before the person asks for the rest.
    private static let few = 3

    let visits: [UnpaidVisit]?
    /// Nil shows the visits and opens none.
    let onOpen: ((String) -> Void)?

    @State private var showsAll = false

    var body: some View {
        if let visits, let title = ClientWords.owes(visits) {
            ClientsPart(title: title) {
                ClientsRows(showsAll ? visits : Array(visits.prefix(Self.few))) { visit in
                    ClientsRow(onOpen: onOpen.map { open in { open(visit.id) } }) { lines(visit) }
                }
                if !showsAll, visits.count > Self.few {
                    ClientsLink("Show all \(visits.count) unpaid visits") { showsAll = true }
                }
            }
        }
    }

    private func lines(_ visit: UnpaidVisit) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            AmountLine(title: visit.petName, amount: DayWords.money(visit.dueCents))
            Text(verbatim: ClientWords.day(visit.serviceDate))
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
        }
    }
}

/// Gray rows in the size of the real ones, so nothing moves when they arrive.
struct ClientsHeldRows: View {
    let count: Int
    let label: LocalizedStringKey
    /// How many lines of text each row has once it is read.
    var lines = 2
    @ScaledMetric(relativeTo: .body) private var barHeight: CGFloat = 14
    @State private var isDim = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        EntryCard {
            ForEach(0..<count, id: \.self) { index in
                if index > 0 { EntryDivider() }
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(0..<lines, id: \.self) { line in
                        bar(width: line == 0 ? 180 : 112)
                            .font(line == 0 ? .headline : .subheadline)
                    }
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        // Reduce Motion can be turned on while the rows are waiting, and then they come to rest.
        .onChange(of: reduceMotion, initial: true) { _, isStill in
            if isStill {
                withAnimation(.linear(duration: 0)) { isDim = false }
            } else {
                withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true)) { isDim = true }
            }
        }
    }

    /// Takes the height of a line of text, whatever its size.
    private func bar(width: CGFloat) -> some View {
        Text(verbatim: " ")
            .frame(maxWidth: width, alignment: .leading)
            .overlay {
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(Palette.fill.color)
                    .opacity(isDim ? 0.45 : 1)
                    .frame(height: barHeight)
            }
    }
}

/// A page or a part of it that could not be read, with the way to ask again.
struct ClientsUnread: View {
    let failure: APIFailure
    let again: @MainActor () async -> Void

    var body: some View {
        let notice = ClientWords.unread(failure)
        VStack(alignment: .leading, spacing: 0) {
            StatusNote(.review, notice: notice)
            Button { Task { await again() } } label: { Text("Try again").font(.body.weight(.semibold)).fingerRoom() }
                .tint(Palette.accentText.color)
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
        .transition(.opacity)
    }
}

/// The frame of a client's or a pet's page. Its name is the first line, so the
/// bar holds only the way back and the page's one (i).
struct ClientsPage<Content: View>: View {
    let title: String
    var info: ScreenInfo?
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                content
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.top, Metrics.space8)
            .padding(.bottom, Metrics.space24)
            .frame(maxWidth: .infinity)
        }
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Color.clear
                    .frame(width: 1, height: 1)
                    .accessibilityHidden(true)
            }
            if let info {
                ToolbarItem(placement: .primaryAction) { InfoButton(info) }
            }
        }
    }
}

/// The name at the top of a page and what stands under it, with room for a picture beside them.
struct ClientsHead<Picture: View>: View {
    let title: String
    let lines: [String?]
    @ViewBuilder let picture: Picture

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // The largest text needs the whole width, and the picture is in its own part further down too.
        if typeSize.isAccessibilitySize {
            words
        } else {
            HStack(alignment: .top, spacing: Metrics.space12) {
                words
                picture
            }
        }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            Text(verbatim: title)
                .font(.largeTitle)
                .fontWeight(.bold)
                .foregroundStyle(Palette.text.color)
                .accessibilityAddTraits(.isHeader)
            ForEach(Array(lines.compactMap(\.self).enumerated()), id: \.offset) { _, line in
                Text(verbatim: line)
                    .font(.body)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Metrics.space4)
    }
}

extension ClientsHead where Picture == EmptyView {
    init(title: String, lines: [String?]) {
        self.init(title: title, lines: lines) { EmptyView() }
    }
}
