import SwiftUI

/// One setup page: what it shows once the setup is read, and what stands there until then.
struct SetupPage<Content: View, Foot: View>: View {
    let model: SetupModel
    let title: String
    var info: ScreenInfo?
    /// The page is about the people of the salon.
    var isTeam = false
    @Binding var sheet: SetupSheet?
    /// Whether a save bar at the foot says how a save ended, instead of the page.
    var hasFoot = false
    /// How often the person tried to save with something missing.
    var tries = 0
    @ViewBuilder let content: Content
    @ViewBuilder let foot: Foot

    private var overtaken: SetupModel.Trouble? {
        guard !hasFoot, sheet == nil, let trouble = model.trouble, trouble.isOvertaken else { return nil }
        return trouble
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                if model.book != nil, let failure = model.failure {
                    noteCard {
                        StatusNote(
                            .review,
                            title: failure == .offline ? "No connection." : "The server did not answer.",
                            detail: String(localized: "This is what the app last read."),
                            actionTitle: "Try again"
                        ) { Task { await model.load() } }
                    }
                }
                if let overtaken {
                    noteCard {
                        VStack(alignment: .leading, spacing: 0) {
                            StatusNote(.review, notice: overtaken.notice)
                                .padding(.top, Metrics.space4)
                            Button { model.settle() } label: { Text("OK").font(.body.weight(.semibold)).fingerRoom() }
                                .tint(Palette.accentText.color)
                        }
                    }
                    .announces(overtaken.notice)
                }
                if model.book != nil {
                    if model.needsOwnSignIn { ownSignIn }
                    content
                } else if let failure = model.failure {
                    unread(failure)
                } else {
                    GhostRows()
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.top, Metrics.space8)
            .padding(.bottom, hasFoot ? 0 : Metrics.space24)
            .frame(maxWidth: .infinity)
            .motion(Motion.swap, value: model.book == nil)
            .motion(overtaken == nil ? Motion.noticeOut : Motion.noticeIn, value: overtaken)
            .motion(model.failure == nil ? Motion.noticeOut : Motion.noticeIn, value: model.failure)
        }
        .showsNotes(after: tries)
        .scrollDismissesKeyboard(.interactively)
        .background(Palette.screen.color)
        .barAtFoot(isShown: hasFoot && model.book != nil) {
            if hasFoot, model.book != nil { foot }
        }
        .refreshable { await model.load() }
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let info {
                ToolbarItem(placement: .primaryAction) { InfoButton(info) }
            }
        }
        .task { await model.load() }
        .sheet(item: $sheet) {
            // Someone else's change stays on the page until the person has seen it.
            if model.trouble?.isOvertaken != true { model.settle() }
        } content: { sheet in
            OpenSheet(sheet: sheet, model: model)
        }
        .onDisappear { model.settle() }
    }

    /// What a PIN does not open, said before anything is filled in, with the way to the sign-in that does.
    private var ownSignIn: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            QuietText(isTeam
                ? String(localized: "To change the team, sign in with your email. A PIN is not enough.")
                : String(localized: "To change this, sign in with your email. A PIN is not enough."))
            TextAction("Sign in with email") { Task { await model.signInWithOwnEmail() } }
        }
    }

    private func noteCard(@ViewBuilder _ note: () -> some View) -> some View {
        note()
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .transition(.arriving)
    }

    private func unread(_ failure: APIFailure) -> some View {
        ContentUnavailableView {
            if failure == .offline {
                Label("No connection", systemImage: "wifi.slash")
            } else {
                Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            if failure == .offline {
                Text("These settings open once the connection is back.")
            } else {
                Text("Try again in a moment.")
            }
        } actions: {
            Button { Task { await model.load() } } label: { Text("Try again").font(.body.weight(.semibold)).fingerRoom(.center) }
                .disabled(model.isLoading)
        }
        .padding(.top, Metrics.space24)
    }
}

extension SetupPage where Foot == EmptyView {
    init(
        model: SetupModel,
        title: String,
        info: ScreenInfo? = nil,
        isTeam: Bool = false,
        sheet: Binding<SetupSheet?>,
        @ViewBuilder content: () -> Content
    ) {
        self.init(model: model, title: title, info: info, isTeam: isTeam, sheet: sheet, content: content, foot: { EmptyView() })
    }
}

/// The shape of a list that is on its way, so nothing moves when it arrives.
struct GhostRows: View {
    var rows = 4

    var body: some View {
        EntryCard {
            ForEach(0..<rows, id: \.self) { index in
                if index > 0 { EntryDivider() }
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    bar(width: 150)
                    bar(width: 96)
                }
                .padding(.horizontal, Metrics.space16)
                .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }

    private func bar(width: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(Palette.fill.color)
            .frame(width: width, height: 12)
    }
}

/// Words that stand where a list or a value would be.
struct QuietText: View {
    let text: String
    var tone = LineTone.quiet

    init(_ text: String, tone: LineTone = .quiet) {
        self.text = text
        self.tone = tone
    }

    var body: some View {
        Text(verbatim: text)
            .font(.body)
            .fontWeight(tone == .quiet ? .regular : .medium)
            .foregroundStyle(tone.color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Metrics.space4)
    }
}

/// A title and what stands there now. Inside a button or a link it shows an arrow.
struct SetupRow: View {
    let title: String
    var lines: [String] = []
    var side: String?
    var tone = LineTone.quiet
    var opens = true

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            ViewThatFits(in: .horizontal) {
                if let side {
                    HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                        words
                        Spacer(minLength: 0)
                        value(side)
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    words
                    if let side { value(side) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if opens { RowArrow() }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: title)
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                Text(verbatim: line)
                    .font(.subheadline)
                    .fontWeight(tone == .quiet ? .regular : .medium)
                    .foregroundStyle(tone.color)
            }
        }
        .multilineTextAlignment(.leading)
    }

    private func value(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.subheadline)
            .monospacedDigit()
            .foregroundStyle(Palette.secondaryText.color)
    }
}

/// A row that opens a form when the person may change it, and is only read when not.
struct EditRow: View {
    let title: String
    var lines: [String] = []
    var side: String?
    var tone = LineTone.quiet
    /// Nil for a person who can only read it.
    let action: (() -> Void)?

    var body: some View {
        if let action {
            Button(action: action) {
                SetupRow(title: title, lines: lines, side: side, tone: tone)
            }
            .buttonStyle(RowPressStyle())
        } else {
            SetupRow(title: title, lines: lines, side: side, tone: tone, opens: false)
        }
    }
}

/// A second action under a card, as text.
struct TextAction: View {
    let title: LocalizedStringKey
    var isDestructive = false
    let action: () -> Void

    init(_ title: LocalizedStringKey, isDestructive: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.isDestructive = isDestructive
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .multilineTextAlignment(.leading)
                .fingerRoom()
        }
        .font(.body)
        .tint(isDestructive ? Palette.danger.color : Palette.accentText.color)
        .padding(.horizontal, Metrics.space4)
    }
}

/// A title over what belongs to it.
struct SetupGroup<Content: View>: View {
    var title: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if let title { GroupTitle(title: title) }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A small title over one part of a form.
struct FormGroup<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle(title)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Something that is on or off.
struct SwitchRow: View {
    let title: String
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) {
            Text(verbatim: title)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
        }
        .tint(Palette.positive.color)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: 52)
    }
}

/// One choice among a few.
struct PickCard<Choice: Hashable>: View {
    let options: [(choice: Choice, title: String)]
    let chosen: Choice
    let onChoose: (Choice) -> Void

    var body: some View {
        RowCard {
            ForEach(Array(options.enumerated()), id: \.element.choice) { index, option in
                if index > 0 { EntryDivider() }
                PickRow(title: option.title, isChosen: option.choice == chosen) { onChoose(option.choice) }
            }
        }
    }
}

// MARK: Fields

/// What it is called in both languages. Each name stays on the line of its language, and a long one wraps.
struct NamesCard: View {
    @Binding var en: String
    @Binding var es: String
    let tried: Bool

    var body: some View {
        FormGroup(title: "Name") {
            Noted(tried && (en.isBlank || es.isBlank) ? String(localized: "Give it a name in both languages.") : nil) {
                EntryCard {
                    NameLine(label: "English", text: $en)
                    EntryDivider()
                    NameLine(label: "Spanish", text: $es)
                }
            }
        }
    }
}

private struct NameLine: View {
    let label: LocalizedStringKey
    @Binding var text: String

    @FocusState private var isFocused: Bool
    @ScaledMetric(relativeTo: .body) private var labelWidth: CGFloat = 76
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Metrics.space12))
        layout {
            Text(label)
                .foregroundStyle(Palette.secondaryText.color)
                .frame(minWidth: typeSize.isAccessibilitySize ? 0 : labelWidth, alignment: .leading)
                .accessibilityHidden(true)
            TextField(label, text: $text, prompt: Text(verbatim: ""), axis: .vertical)
                .accessibilityLabel(Text(label))
                .foregroundStyle(Palette.text.color)
                .focused($isFocused)
                .onChange(of: text) { _, new in
                    // The return key ends the name. It is one line of words, however long it wraps.
                    guard new.contains(where: \.isNewline) else { return }
                    text = new.filter { !$0.isNewline }
                    isFocused = false
                }
        }
        .font(.body)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
    }
}

/// A short value on the line of its label, with its unit, such as minutes.
struct LineField: View {
    let label: LocalizedStringKey
    @Binding var text: String
    /// Already in the person's language.
    var unit: String?
    var prompt: LocalizedStringKey?
    var isDecimal = false

    @FocusState private var isFocused: Bool

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                name.fixedSize()
                Spacer(minLength: Metrics.space12)
                field(.trailing)
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name.fixedSize(horizontal: false, vertical: true)
                field(.leading)
            }
        }
        .font(.body)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
    }

    private var name: some View {
        Text(label)
            .foregroundStyle(Palette.text.color)
            .accessibilityHidden(true)
    }

    private func field(_ alignment: TextAlignment) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space4) {
            TextField(label, text: $text, prompt: (prompt.map { Text($0) } ?? Text(verbatim: "")).foregroundStyle(Palette.secondaryText.color))
                .accessibilityLabel(Text(label))
                .keyboardType(isDecimal ? .decimalPad : .numberPad)
                .multilineTextAlignment(alignment)
                .monospacedDigit()
                .foregroundStyle(Palette.text.color)
                .frame(minWidth: 92)
                .focused($isFocused)
            if let unit {
                Text(verbatim: unit)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
    }
}

/// An amount in dollars.
struct MoneyField: View {
    let label: String
    var prompt: LocalizedStringKey?
    /// The gray of the screen marks the field on a white card, and the other way round.
    var ground = Palette.screen
    @Binding var text: String

    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space4) {
            Text(verbatim: "$")
                .foregroundStyle(Palette.secondaryText.color)
                .accessibilityHidden(true)
            TextField(text: $text, prompt: (prompt.map { Text($0) } ?? Text(verbatim: "")).foregroundStyle(Palette.secondaryText.color)) {
                Text(verbatim: label)
            }
            // A field that shows a prompt is read by the prompt alone, which says no size.
            .accessibilityLabel(Text(verbatim: label))
            .keyboardType(.decimalPad)
            .monospacedDigit()
            .foregroundStyle(Palette.text.color)
            .focused($isFocused)
        }
        .font(.body)
        .padding(.horizontal, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
        .background(ground.color, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
    }
}

/// Longer writing, such as the text of an agreement. It grows with what is in it.
struct LongField: View {
    let label: LocalizedStringKey
    let prompt: LocalizedStringKey
    @Binding var text: String

    @FocusState private var isFocused: Bool

    var body: some View {
        FormGroup(title: label) {
            TextField(label, text: $text, prompt: Text(prompt).foregroundStyle(Palette.secondaryText.color), axis: .vertical)
                .accessibilityLabel(Text(label))
                .lineLimit(5...)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .focused($isFocused)
                .padding(Metrics.space16)
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                .contentShape(Rectangle())
                .onTapGesture { isFocused = true }
        }
    }
}

// MARK: Times and days

private extension View {
    /// The times are the salon's own, so the pickers show them as they are and not in the phone's zone.
    func onSalonClock() -> some View {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return environment(\.timeZone, .gmt).environment(\.calendar, calendar)
    }
}

/// From one time to another.
struct TimeSpan: View {
    let name: String
    let from: String
    let to: String
    /// On one line or on two. Without it, whichever fits.
    var isStacked: Bool?
    let onFrom: (String) -> Void
    let onTo: (String) -> Void

    var body: some View {
        Group {
            switch isStacked {
            case true?: stack
            case false?: line
            case nil:
                ViewThatFits(in: .horizontal) {
                    line
                    stack
                }
            }
        }
        .onSalonClock()
    }

    private var line: some View {
        HStack(spacing: Metrics.space8) {
            first
            dash
            last
        }
    }

    private var stack: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            first
            last
        }
    }

    private var first: some View {
        picker(String(localized: "\(name), from"), time: from, onFrom)
    }

    private var last: some View {
        picker(String(localized: "\(name), until"), time: to, onTo)
    }

    private var dash: some View {
        Text(verbatim: "–")
            .foregroundStyle(Palette.secondaryText.color)
            .accessibilityHidden(true)
    }

    private func picker(_ label: String, time: String, _ change: @escaping (String) -> Void) -> some View {
        DatePicker(
            selection: Binding(get: { SetupWords.moment(time) }, set: { change(SetupWords.time($0)) }),
            displayedComponents: .hourAndMinute
        ) { Text(verbatim: label) }
            .labelsHidden()
            .fixedSize()
            .tint(Palette.accentText.color)
    }
}

/// A day of the calendar, on the line of its label.
struct DayField: View {
    let label: LocalizedStringKey
    let day: String
    let least: String
    let onChange: (String) -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Metrics.space12) {
                name.fixedSize()
                Spacer(minLength: 0)
                picker
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name
                picker
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .onSalonClock()
    }

    private var name: some View {
        Text(label)
            .foregroundStyle(Palette.text.color)
            .accessibilityHidden(true)
    }

    private var picker: some View {
        DatePicker(
            selection: Binding(get: { SetupWords.date(day) }, set: { onChange(SetupWords.serviceDay($0)) }),
            in: SetupWords.date(least)...,
            displayedComponents: .date
        ) { Text(label) }
            .labelsHidden()
            .fixedSize()
            .tint(Palette.accentText.color)
    }
}

/// The seven days, each on or off with its times.
struct WeekEditor: View {
    let week: Week
    /// What a day that is off is called.
    let off: LocalizedStringKey
    let tried: Bool
    var needsADay = true
    /// What these days would change for the salon, such as a window that no longer fits.
    var note: String?
    let onChange: (Week) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Noted(note ?? (tried && needsADay && !week.hasADay ? String(localized: "Choose at least one day.") : nil), tone: note == nil ? .bad : .warning) {
                RowCard {
                    ForEach(week.days) { day in
                        if day.weekday != week.days.first?.weekday { EntryDivider() }
                        row(day)
                    }
                }
            }
            TextAction("Use the first day's times every day") {
                var next = week
                next.copyFirstDay(newId: freshId)
                onChange(next)
            }
            .disabled(!week.varies)
        }
    }

    private func row(_ day: WeekDay) -> some View {
        let name = SetupWords.dayTitle(day.weekday)
        return VStack(alignment: .leading, spacing: 0) {
            Button {
                var next = week
                next.toggle(day.weekday)
                onChange(next)
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                    Image(systemName: day.isOn ? "checkmark.square.fill" : "square")
                        .font(.title3)
                        .foregroundStyle(day.isOn ? Palette.text.color : Palette.secondaryText.color)
                        .accessibilityHidden(true)
                    Text(verbatim: name)
                        .foregroundStyle(Palette.text.color)
                    Spacer(minLength: 0)
                    if !day.isOn {
                        Text(off)
                            .foregroundStyle(Palette.secondaryText.color)
                    }
                }
                .font(.body)
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(RowPressStyle())
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(day.isOn ? .isSelected : [])
            if day.isOn {
                Noted(tried && week.faults.contains(day.weekday) ? String(localized: "The end must come after the start.") : nil, isInCard: true) {
                    VStack(alignment: .leading, spacing: Metrics.space8) {
                        ForEach(day.spans) { span in
                            TimeSpan(name: name, from: span.from, to: span.to) { from in
                                var next = week
                                next.set(span.id, from: from)
                                onChange(next)
                            } onTo: { to in
                                var next = week
                                next.set(span.id, to: to)
                                onChange(next)
                            }
                        }
                    }
                }
                .padding(.leading, 48)
                .padding(.trailing, Metrics.space16)
                .padding(.bottom, Metrics.space12)
                .transition(.room)
            }
        }
    }
}

/// Which location the hours and shifts are for, when the salon has more than one.
struct LocationPicker: View {
    let locations: [SetupLocation]
    let chosenId: String
    let onChoose: (String) -> Void

    var body: some View {
        if locations.count > 1, let chosen = locations.first(where: { $0.id == chosenId }) {
            Menu {
                Picker("Location", selection: Binding(get: { chosen.id }, set: { onChoose($0) })) {
                    ForEach(locations) { location in
                        Text(verbatim: location.name).tag(location.id)
                    }
                }
            } label: {
                HStack(spacing: Metrics.space4) {
                    Text(verbatim: chosen.name)
                        .fontWeight(.medium)
                        .multilineTextAlignment(.leading)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.footnote.weight(.semibold))
                        .accessibilityHidden(true)
                }
                .font(.body)
                .frame(minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
            }
            .tint(Palette.accentText.color)
            .padding(.horizontal, Metrics.space4)
            .accessibilityLabel("Location")
            .accessibilityValue(Text(verbatim: chosen.name))
        }
    }
}
