import SwiftUI

/// One choice in a card of choices. The mark in front shows whether it is
/// chosen. It is a circle where one can be picked, and a square where several can.
struct PickRow: View {
    let title: String
    /// Each row of its card is a choice of its own, so choosing one leaves the others as they are.
    var picksSeveral = false
    /// Something about the choice, such as what it costs.
    var value: String?
    /// More about the choice, each on a line of its own under it.
    var lines: [String] = []
    let isChosen: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                Image(systemName: mark)
                    .font(.title3)
                    .foregroundStyle(isChosen ? Palette.text.color : Palette.secondaryText.color)
                    .accessibilityHidden(true)
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                        name
                        Spacer(minLength: 0)
                        amount
                    }
                    VStack(alignment: .leading, spacing: Metrics.space4) {
                        name
                        amount
                    }
                }
            }
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    private var mark: String {
        let shape = picksSeveral ? "square" : "circle"
        return isChosen ? "checkmark.\(shape).fill" : shape
    }

    private var name: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: title)
                .font(.body)
                .foregroundStyle(Palette.text.color)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                Text(verbatim: line)
                    .font(.subheadline)
                    .monospacedDigit()
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .multilineTextAlignment(.leading)
    }

    @ViewBuilder private var amount: some View {
        if let value {
            Text(verbatim: value)
                .font(.body)
                .monospacedDigit()
                .foregroundStyle(Palette.secondaryText.color)
        }
    }
}

/// An amount with a button on each side to lower or raise it.
struct AmountStepper: View {
    let title: String
    /// What the amount may move between, such as the range that was quoted.
    var note: String?
    let value: String
    let canLower: Bool
    let canRaise: Bool
    let lower: () -> Void
    let raise: () -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: Metrics.space12) {
                words
                Spacer(minLength: 0)
                controls
            }
            VStack(alignment: .leading, spacing: Metrics.space8) {
                words
                controls
            }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space8)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: [title, note].compactMap { $0 }.joined(separator: ". ")))
        .accessibilityValue(Text(verbatim: value))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if canRaise { raise() }
            case .decrement: if canLower { lower() }
            @unknown default: break
            }
        }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: title)
                .font(.body)
                .foregroundStyle(Palette.text.color)
            if let note {
                Text(verbatim: note)
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
    }

    private var controls: some View {
        HStack(spacing: 0) {
            turn("minus", isOn: canLower, action: lower)
            Text(verbatim: value)
                .font(.body)
                .fontWeight(.semibold)
                .monospacedDigit()
                .foregroundStyle(Palette.text.color)
                .frame(minWidth: 72)
            turn("plus", isOn: canRaise, action: raise)
        }
    }

    private func turn(_ symbol: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                // The sign stays inside its circle at the largest text sizes.
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(isOn ? Palette.accentText.color : Palette.onFill.color)
                .frame(width: Metrics.minimumTarget, height: Metrics.minimumTarget)
                .background(Palette.fill.color.opacity(isOn ? 1 : 0.5), in: Circle().inset(by: 5))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isOn)
    }
}

/// A save with its own words for the work and for the end of it, both already in the person's language.
struct Saving: Equatable {
    let working: String
    let done: String
    /// What else there is to say once it is saved.
    var detail: String?
    /// True only once the server has confirmed it.
    let isDone: Bool
}

/// Another way on, as plain text under the button of a bar.
struct BarStep {
    let title: String
    let action: () -> Void
}

/// What the button of a bar is about to record, right over it.
struct BarLine {
    let text: String
    /// Goes back to what the line says, to change it.
    var onEdit: (() -> Void)?
}

/// What the last try came to, at the top of its page. This is only for the
/// largest text sizes, where the words would not fit over the buttons: there
/// `ActionBar` leaves them out, and the page moves to them with `bringsOutcome`.
struct PageOutcome: View {
    fileprivate static let place = "outcome"

    var notice: Notice?
    /// Nothing failed, and the person is asked to look.
    var noticeIsReview = false
    var noticeLink: NoticeLink?
    var done: Notice?

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize, notice != nil || done != nil {
            Group {
                if let notice {
                    StatusNote(noticeIsReview ? .review : .failed, notice: notice, link: noticeLink)
                } else if let done {
                    DoneNote(notice: done)
                }
            }
            .padding(.horizontal, Metrics.space4)
            .comesIntoView(as: Self.place)
        }
    }
}

/// The foot of a screen or a sheet: what went wrong with the last try, then
/// the one main button, or the line that stands in for it while the server
/// works. Once the server confirms, the paw there closes into a check, and
/// the next step can be pressed at once, under what was saved. At the largest
/// text sizes the words stand on the page, and the bar holds only its buttons.
struct ActionBar: View {
    /// The button's label, already in the person's language. Nil when there is no step to take.
    var title: String?
    var isEnabled = true
    /// The step cannot be taken back.
    var isDestructive = false
    /// What is being saved. The button gives way to this line until the server answers.
    var working: String?
    /// The same, for a step that says what was saved in that place.
    var saving: Saving?
    var notice: Notice?
    /// A notice about someone else's change asks the person to look. Any other is a failure.
    var noticeIsReview = false
    /// The way to what the notice asks for, such as another time.
    var noticeLink: NoticeLink?
    /// What the server just confirmed.
    var done: Notice?
    /// Shows with the button and never alone.
    var second: BarStep?
    var line: BarLine?
    var action: () -> Void = {}

    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// Whether the next step shows under what was saved. It waits for the check to close.
    @State private var isOpen = true

    private var isBusy: Bool { working != nil || saving?.isDone == false }
    private var hasWords: Bool { !typeSize.isAccessibilitySize && !isBusy && saving == nil }
    /// The words are on the page, and there is no button to go with them.
    private var isEmpty: Bool { typeSize.isAccessibilitySize && title == nil && working == nil && saving == nil }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if let notice, hasWords {
                StatusNote(noticeIsReview ? .review : .failed, notice: notice, link: noticeLink)
                    .padding(.horizontal, Metrics.space4)
            }
            if let done, hasWords {
                DoneNote(notice: done)
                    .padding(.horizontal, Metrics.space4)
            }
            if let saving {
                SavingLine(working: saving.working, done: saving.done, detail: saving.detail, isDone: saving.isDone)
                    .transition(.asymmetric(insertion: .identity, removal: .opacity))
            } else if let working {
                SavingLine(working: working, done: "", isDone: false)
            }
            if let line, title != nil, hasWords {
                BarLineView(line: line)
                    .padding(.horizontal, Metrics.space4)
            }
            if let title, !isBusy, isOpen || saving == nil {
                Button(action: action) {
                    Text(verbatim: title)
                }
                .buttonStyle(PrimaryButtonStyle(kind: isDestructive ? .destructive : .brand))
                .disabled(!isEnabled)
                .transition(.asymmetric(insertion: .opacity.animation((reduceMotion ? Motion.fade : Motion.swap).animation), removal: .identity))
                if let second, saving == nil {
                    Button(action: second.action) {
                        Text(verbatim: second.title)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                        .font(.body)
                        .tint(Palette.accentText.color)
                        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
                }
            }
        }
        .frame(maxWidth: 640)
        .padding(.horizontal, Metrics.space16)
        .padding(.top, isEmpty ? 0 : Metrics.space12)
        .padding(.bottom, isEmpty ? 0 : Metrics.space8)
        .frame(maxWidth: .infinity)
        .background(Palette.screen.color)
        // A line shows where the page passes under the bar.
        .overlay(alignment: .top) {
            if !isEmpty { Palette.separator.color.frame(height: 1 / displayScale) }
        }
        // The line folds away. Work takes the button's place at once.
        .animation(saving == nil ? Motion.noticeOut.animation(reduced: reduceMotion) : nil, value: saving == nil)
        // The next step opens under what was saved. The button comes where the last one was,
        // and the line and the edge of the bar step up together.
        .task(id: saving?.isDone) {
            guard saving?.isDone == true else {
                isOpen = saving == nil
                return
            }
            guard !isOpen else { return }
            if reduceMotion {
                isOpen = true
            } else {
                try? await Task.sleep(for: .seconds(Motion.Length.pawCheck))
                guard !Task.isCancelled else { return }
                withAnimation(Motion.swap.animation) { isOpen = true }
            }
        }
        .announces(isBusy ? nil : notice)
    }
}

/// The button beside a notice.
struct NoticeLink {
    let title: LocalizedStringKey
    let action: () -> Void
}

/// The line over the button, with the way back to change it at its side.
private struct BarLineView: View {
    let line: BarLine
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(alignment: .center, spacing: Metrics.space12))
        layout {
            Text(verbatim: line.text)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
            if let onEdit = line.onEdit {
                Button("Edit", action: onEdit)
                    .font(.body)
                    .tint(Palette.accentText.color)
                    .frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget)
            }
        }
    }
}

/// A sheet for one decision: a title, what staff choose, and the button that saves it.
/// The sheet stays open until the server confirms, and cannot be swiped away while it saves.
struct SheetPage<Content: View>: View {
    let title: String
    var text: String?
    /// The button that saves. Nil while there is nothing to save yet.
    let action: String?
    var canAct = true
    var isDestructive = false
    var working: String?
    /// For a sheet that says what was saved before it leaves.
    var saving: Saving?
    var notice: Notice?
    /// The notice asks the person to look, and nothing failed.
    var noticeIsReview = false
    var noticeLink: NoticeLink?
    /// Replaces "Cancel" once something in the sheet was saved.
    let closeTitle: String?
    var info: ScreenInfo?
    /// Everything is saved, so the main button is the only one.
    var isSaved = false
    /// Under the button, and right over it.
    var second: BarStep?
    var line: BarLine?
    /// The part of the page to bring into view, by its `id`. The title is `SheetPart.title`.
    var showing: String?
    let onAct: () -> Void
    let content: Content

    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize

    init(
        title: String,
        text: String? = nil,
        action: String?,
        canAct: Bool = true,
        isDestructive: Bool = false,
        working: String? = nil,
        saving: Saving? = nil,
        notice: Notice? = nil,
        noticeIsReview: Bool = false,
        noticeLink: NoticeLink? = nil,
        closeTitle: String? = nil,
        info: ScreenInfo? = nil,
        isSaved: Bool = false,
        second: BarStep? = nil,
        line: BarLine? = nil,
        showing: String? = nil,
        onAct: @escaping () -> Void,
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.text = text
        self.action = action
        self.canAct = canAct
        self.isDestructive = isDestructive
        self.working = working
        self.saving = saving
        self.notice = notice
        self.noticeIsReview = noticeIsReview
        self.noticeLink = noticeLink
        self.closeTitle = closeTitle
        self.info = info
        self.isSaved = isSaved
        self.second = second
        self.line = line
        self.showing = showing
        self.onAct = onAct
        self.content = content()
    }

    private var isBusy: Bool { working != nil || saving?.isDone == false }
    /// A new try, or its answer, takes the place of the one before.
    private var outcome: Notice? { isBusy || saving != nil ? nil : notice }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    PageOutcome(notice: outcome, noticeIsReview: noticeIsReview, noticeLink: noticeLink)
                    VStack(alignment: .leading, spacing: Metrics.space4) {
                        // Everything is saved, so the title says what was.
                        if isSaved {
                            PawCheck(isDone: true, size: 28, plays: true)
                                .padding(.bottom, Metrics.space4)
                        }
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
                    .padding(.horizontal, Metrics.space4)
                    .padding(.top, isSaved ? Metrics.space24 : 0)
                    .id(SheetPart.title)
                    content
                    if let line, typeSize.isAccessibilitySize, action != nil, !isBusy, saving == nil {
                        BarLineView(line: line)
                            .padding(.horizontal, Metrics.space4)
                    }
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, action == nil ? Metrics.space16 : 0)
                .frame(maxWidth: .infinity)
            }
            // What was saved is a page of its own. It opens at its title, wherever the page before it was.
            .id(isSaved)
            .tellsRoom()
            .scrollDismissesKeyboard(.interactively)
            .brings(showing)
            .bringsOutcome(outcome)
            .background(Palette.screen.color)
            .barAtFoot(isShown: action != nil) {
                if action != nil {
                    ActionBar(
                        title: saving == nil ? action : nil,
                        isEnabled: canAct,
                        isDestructive: isDestructive,
                        working: working,
                        saving: saving,
                        notice: notice,
                        noticeIsReview: noticeIsReview,
                        noticeLink: noticeLink,
                        second: second,
                        line: line,
                        action: onAct
                    )
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !isSaved {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(closeTitle ?? (saving?.isDone == true ? String(localized: "Close") : String(localized: "Cancel"))) { dismiss() }
                            .tint(Palette.accentText.color)
                            .disabled(isBusy)
                    }
                }
                if let info {
                    ToolbarItem(placement: .primaryAction) { InfoButton(info) }
                }
            }
        }
        .interactiveDismissDisabled(isBusy)
    }
}

extension View {
    /// Keeps the bar with the button at the foot of a page that scrolls, and over the keyboard while it is open.
    /// It also gives the page its last space. While someone types, that space keeps the
    /// whole field above the bar and not only its words.
    func barAtFoot<Bar: View>(isShown: Bool = true, @ViewBuilder _ bar: () -> Bar) -> some View {
        safeAreaInset(edge: .bottom, spacing: isShown ? Metrics.space16 : 0, content: bar)
    }
}

extension EnvironmentValues {
    /// The height in which a page can show its content at once, over its bar and the keyboard.
    @Entry var pageRoom = CGFloat.infinity
    /// Moves the page that a part stands on.
    @Entry var pageScroll: ScrollViewProxy?
}

extension View {
    /// Goes on the scroll view of a page, so a part in it knows how much of it can be seen at once and can come into view.
    func tellsRoom() -> some View {
        modifier(TellsRoom())
    }

    /// Marks a note the page scrolls to by this `id`. Of a note that is taller than
    /// the page has room for, the start comes into view and not the end.
    func comesIntoView(as id: some Hashable) -> some View {
        modifier(ComesIntoView(id: id))
    }
}

extension View {
    /// Goes on the scroll view of a page: brings what went wrong into view, and
    /// once more when the keyboard comes back over it. The note is marked with
    /// `comesIntoView`.
    /// - Parameter anchor: Where on the page it lands. Nil moves the page only when the note is not in sight yet.
    func brings(_ notice: Notice?, as part: some Hashable, anchor: UnitPoint? = nil) -> some View {
        modifier(BringsNotice(notice: notice, part: part, anchor: anchor))
    }

    /// Goes on the scroll view of a page that starts with a `PageOutcome`.
    func bringsOutcome(_ notice: Notice?) -> some View {
        modifier(BringsOutcome(notice: notice))
    }
}

extension View {
    /// Goes on a field that says what is wrong under it while a person still
    /// types. The page moves as far as it takes to see those words, because the
    /// keyboard only leaves room for the line that is typed on.
    func keepsInSight(_ problem: String?, while isFocused: Bool) -> some View {
        modifier(KeepsInSight(problem: problem, isFocused: isFocused))
    }
}

private extension View {
    /// Once the keyboard is up and the page has moved to the field by itself.
    func afterKeyboardOpens(_ act: @escaping () -> Void) -> some View {
        modifier(AfterKeyboardOpens(act: act))
    }
}

private struct AfterKeyboardOpens: ViewModifier {
    let act: () -> Void
    @State private var openings = 0

    func body(content: Content) -> some View {
        content
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in openings += 1 }
            .task(id: openings) {
                guard openings > 0 else { return }
                // The system slides the page to the field for a third of a second, and a move made meanwhile is lost.
                try? await Task.sleep(for: .milliseconds(400))
                guard !Task.isCancelled else { return }
                act()
            }
    }
}

private struct KeepsInSight: ViewModifier {
    let problem: String?
    let isFocused: Bool
    @Namespace private var field
    @Environment(\.pageScroll) private var page
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .comesIntoView(as: field)
            .task(id: isFocused ? problem : nil) {
                guard isFocused, problem != nil else { return }
                // The words cannot be scrolled to before they have their place.
                try? await Task.sleep(for: .milliseconds(80))
                guard !Task.isCancelled else { return }
                show()
            }
            .afterKeyboardOpens { if isFocused, problem != nil { show() } }
    }

    private func show() {
        withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { page?.scrollTo(field) }
    }
}

private struct BringsNotice<Part: Hashable>: ViewModifier {
    let notice: Notice?
    let part: Part
    let anchor: UnitPoint?
    /// While the notice is new. A field that was emptied for another try opens
    /// the keyboard again, and that can end after the page has moved.
    @State private var isNew = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        ScrollViewReader { page in
            content
                .task(id: notice) {
                    isNew = notice != nil
                    guard isNew else { return }
                    // It cannot be scrolled to before it has its place.
                    try? await Task.sleep(for: .milliseconds(80))
                    guard !Task.isCancelled else { return }
                    move(page, to: anchor)
                    // Later the keyboard opens because the person chose a field, and the page stays with it.
                    try? await Task.sleep(for: .seconds(3))
                    guard !Task.isCancelled else { return }
                    isNew = false
                }
                .afterKeyboardOpens { if isNew { move(page, to: nil) } }
        }
    }

    private func move(_ page: ScrollViewProxy, to anchor: UnitPoint?) {
        withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { page.scrollTo(part, anchor: anchor) }
    }
}

private struct BringsOutcome: ViewModifier {
    let notice: Notice?
    @Environment(\.dynamicTypeSize) private var typeSize

    func body(content: Content) -> some View {
        content.brings(typeSize.isAccessibilitySize ? notice : nil, as: PageOutcome.place, anchor: .top)
    }
}

private struct TellsRoom: ViewModifier {
    @State private var room = CGFloat.infinity

    func body(content: Content) -> some View {
        ScrollViewReader { page in
            content
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { room = $0 }
                .environment(\.pageRoom, room)
                .environment(\.pageScroll, page)
        }
    }
}

private struct ComesIntoView<ID: Hashable>: ViewModifier {
    let id: ID
    @Environment(\.pageRoom) private var room

    func body(content: Content) -> some View {
        // The page scrolls to this mark, which covers no more of the note than fits.
        content.overlay(alignment: .top) {
            Color.clear
                .frame(maxHeight: max(0, room - Metrics.space16))
                .id(id)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

/// A small heading over a card inside a sheet.
struct FieldTitle: View {
    let title: LocalizedStringKey

    init(_ title: LocalizedStringKey) {
        self.title = title
    }

    var body: some View {
        Text(title)
            .font(.subheadline)
            .fontWeight(.medium)
            .foregroundStyle(Palette.secondaryText.color)
            .padding(.horizontal, Metrics.space4)
            .accessibilityAddTraits(.isHeader)
    }
}
