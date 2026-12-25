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

/// The one main button of a sheet. It stays the same box from the press to
/// the server's answer: first the step, then the work, then what was saved.
struct ClientsStepButton: View {
    let title: String
    var isEnabled = true
    var isDestructive = false
    var working: String?
    var done: String?
    let action: () -> Void

    private var rests: Bool { working != nil || done != nil }

    var body: some View {
        Button {
            if !rests { action() }
        } label: {
            HStack(spacing: Metrics.space8) {
                if done != nil {
                    PawCheck(isDone: true, plays: true)
                } else if working != nil {
                    PawProgress(size: 22)
                        .foregroundStyle(Palette.secondaryText.color)
                }
                Text(verbatim: done ?? working ?? title)
            }
            .id(done ?? working ?? title)
            .transition(.opacity)
        }
        .buttonStyle(ClientsStepStyle(isDestructive: isDestructive, rests: rests))
        .disabled(!isEnabled && !rests)
        .animation(.easeOut(duration: 0.18), value: done ?? working)
        .onChange(of: done) { _, done in
            if let done { AccessibilityNotification.Announcement(done).post() }
        }
    }
}

private struct ClientsStepStyle: ButtonStyle {
    let isDestructive: Bool
    let rests: Bool

    func makeBody(configuration: Configuration) -> some View {
        ClientsStepBody(isDestructive: isDestructive, rests: rests, configuration: configuration)
    }
}

private struct ClientsStepBody: View {
    let isDestructive: Bool
    let rests: Bool
    let configuration: ButtonStyleConfiguration
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        configuration.label
            .font(.headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(label)
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight)
            .background(fill, in: shape)
            .contentShape(shape)
            .opacity(configuration.isPressed && !rests ? 0.7 : 1)
    }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous) }

    private var fill: Color {
        if rests || !isEnabled { return Palette.fill.color }
        return isDestructive ? Palette.dangerFill.color : Palette.brand.color
    }

    private var label: Color {
        if rests { return Palette.text.color }
        if !isEnabled { return Palette.onFill.color }
        return isDestructive ? Palette.onDangerFill.color : Palette.onBrand.color
    }
}

/// A check mark that draws itself once.
struct DrawnCheck: View {
    @State private var isDrawn = false
    @ScaledMetric(relativeTo: .headline) private var side: CGFloat = 22
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Mark()
            .trim(from: 0, to: isDrawn || reduceMotion ? 1 : 0)
            .stroke(Palette.positive.color, style: StrokeStyle(lineWidth: side / 9, lineCap: .round, lineJoin: .round))
            .frame(width: side, height: side)
            .onAppear {
                withAnimation(.easeOut(duration: 0.32).delay(0.06)) { isDrawn = true }
            }
            .accessibilityHidden(true)
    }

    private struct Mark: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.minX + rect.width * 0.22, y: rect.minY + rect.height * 0.53))
                path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.41, y: rect.minY + rect.height * 0.71))
                path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.78, y: rect.minY + rect.height * 0.3))
            }
        }
    }
}

/// A second choice under the button of a sheet.
struct ClientsExtra {
    let title: LocalizedStringKey
    var isDestructive = false
    let action: () -> Void
}

/// A sheet for one change. After the server confirms, the button says what
/// was saved, and then the sheet leaves by itself. A sheet with no action
/// only shows something.
struct ClientsSheet<Content: View>: View {
    /// How long a confirmation stays before the sheet closes.
    private static var confirmedFor: Duration { .milliseconds(1100) }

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
        self.onAct = onAct
        self.onDone = onDone
        self.onClose = onClose
        self.content = content()
        _stays = State(initialValue: done != nil)
    }

    private var isBusy: Bool { progress.working != nil || done != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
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
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Palette.screen.color)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if action != nil || progress.notice != nil { foot }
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
            try? await Task.sleep(for: Self.confirmedFor)
            guard !Task.isCancelled else { return }
            onDone()
            dismiss()
        }
    }

    private var foot: some View {
        let notice = isBusy ? nil : progress.notice
        return VStack(alignment: .leading, spacing: Metrics.space8) {
            if let notice {
                StatusNote(progress.isReview ? .review : .failed, notice: notice)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
            if let warning {
                Text(verbatim: warning)
                    .font(.body)
                    .foregroundStyle(Palette.text.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
                    .padding(.bottom, Metrics.space4)
                    .transition(.opacity)
            }
            if let action {
                ClientsStepButton(
                    title: action,
                    isEnabled: canAct && !progress.isReview,
                    isDestructive: isDestructive,
                    working: progress.working,
                    done: done
                ) {
                    Task { await onAct() }
                }
            }
            if let extra {
                // It keeps its place while the confirmation shows, so the button above does not move.
                LinkButton(extra.title, isDestructive: extra.isDestructive, action: extra.action)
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
        .animation(.easeOut(duration: 0.2), value: notice)
        .animation(.easeOut(duration: 0.2), value: warning)
        .announces(notice)
    }
}

// MARK: Fields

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
                .accessibilityHint(Text(verbatim: problem ?? ""))
            if let problem { ClientsProblem(text: problem) }
        }
        .animation(.easeOut(duration: 0.2), value: problem)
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
            if !isFocused { onLeave() }
        }
        .onAppear {
            if focuses { isFocused = true }
        }
    }

    private var hint: Text { Text(verbatim: prompt ?? "") }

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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
                        Button("Clear") { text = "" }
                            .tint(Palette.accentText.color)
                            .frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget)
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
        .animation(reduceMotion ? nil : .smooth(duration: 0.24), value: isOpen)
        .animation(.easeOut(duration: 0.2), value: problem)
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
    var onAct: (() -> Void)?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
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
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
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
                .frame(minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        .tint(Palette.accentText.color)
    }
}

/// A row's words with its button beside them, or under them when the text is at its largest.
struct ClientsBeside<Content: View>: View {
    @ViewBuilder let content: Content

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Metrics.space12))
        layout { content }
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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
        .animation(reduceMotion ? .easeOut(duration: 0.2) : .smooth(duration: 0.26), value: items.map(\.id))
    }
}

/// Gray rows in the size of the real ones, so nothing moves when they arrive.
struct ClientsHeldRows: View {
    let count: Int
    let label: LocalizedStringKey
    @State private var isDim = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        EntryCard {
            ForEach(0..<count, id: \.self) { index in
                if index > 0 { EntryDivider() }
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    bar(width: 180)
                    bar(width: 112)
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space16)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true)) { isDim = true }
        }
    }

    private func bar(width: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 4, style: .continuous)
            .fill(Palette.fill.color)
            .opacity(isDim ? 0.45 : 1)
            .frame(width: width, height: 14)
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
            Button("Try again") { Task { await again() } }
                .font(.body.weight(.semibold))
                .tint(Palette.accentText.color)
                .frame(minHeight: Metrics.minimumTarget)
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

/// The name at the top of a page and what stands under it.
struct ClientsHead: View {
    let title: String
    let lines: [String?]

    var body: some View {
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
        .padding(.horizontal, Metrics.space4)
    }
}
