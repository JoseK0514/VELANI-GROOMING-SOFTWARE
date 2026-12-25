import SwiftUI
import UIKit

/// How long the app shows what was saved before it moves on.
private let confirmedFor: Duration = .seconds(Motion.confirmationHold)

/// A new id for something the person is about to add.
func freshId() -> String {
    UUID().uuidString.lowercased()
}

/// Saves from a form that stays on the page, and lets the confirmation go once it has been read.
@MainActor
func saveOnPage(_ model: SetupModel, _ save: @escaping @MainActor () async -> SetupModel.Outcome, then: (@MainActor () -> Void)? = nil) {
    Task {
        guard await save() == .saved else { return }
        let shown = model.saved
        try? await Task.sleep(for: confirmedFor)
        guard model.saved == shown else { return }
        then?()
        model.settle()
    }
}

// MARK: Movement

extension AnyTransition {
    /// For a part of a form that comes or goes while its neighbors slide. It
    /// shows once they have made room, and is gone before they close it.
    static var room: AnyTransition {
        .asymmetric(
            insertion: .opacity.animation(Motion.fade.animation.delay(0.12)),
            removal: .opacity.animation(Motion.press.animation)
        )
    }
}

// MARK: What is missing or wrong

private struct NoteMark: Equatable, Sendable {
    let id: UUID
    let text: String
}

private struct NoteMarks: PreferenceKey {
    static let defaultValue: [NoteMark] = []
    static func reduce(value: inout [NoteMark], nextValue: () -> [NoteMark]) {
        value += nextValue()
    }
}

extension EnvironmentValues {
    /// True from the first letter a person types in a field until they leave it. Nothing under it moves meanwhile.
    @Entry var isTyping = false
}

/// Something a form has to say about one of its parts.
private struct FieldNote: Equatable {
    let text: String
    let tone: LineTone
}

/// A part of a form with what is missing or wrong under it. While a person
/// types nothing below moves: new words wait until they leave the field, and
/// words that no longer apply leave their room empty.
struct Noted<Content: View>: View {
    private let note: FieldNote?
    private let isInCard: Bool
    private let content: Content

    @Environment(\.isTyping) private var isTyping
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// What stands here now. It changes inside an animation, so everything under it slides along.
    @State private var shown: FieldNote?

    /// - Parameter isInCard: The words then start where the row above them does, and not at the inset of a card.
    init(_ text: String?, tone: LineTone = .bad, isInCard: Bool = false, @ViewBuilder content: () -> Content) {
        let note = text.map { FieldNote(text: $0, tone: tone) }
        self.note = note
        self.isInCard = isInCard
        self.content = content()
        _shown = State(initialValue: note)
    }

    private var wanted: FieldNote? {
        guard isTyping else { return note }
        return shown == nil ? nil : note ?? shown
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content
            if let shown {
                NoteLine(note: shown)
                    .padding(.horizontal, isInCard ? 0 : Metrics.space4)
                    .padding(.top, Metrics.space8)
                    .opacity(note == nil ? 0 : 1)
                    .accessibilityHidden(note == nil)
                    .transition(.arriving)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onChange(of: wanted) { _, now in
            let timing = reduceMotion ? Motion.fade : now == nil ? Motion.noticeOut : Motion.noticeIn
            withAnimation(timing.animation) { shown = now }
        }
    }
}

private struct NoteLine: View {
    let note: FieldNote
    @State private var id = UUID()

    var body: some View {
        Text(verbatim: note.text)
            .font(.subheadline)
            .fontWeight(note.tone == .quiet ? .regular : .medium)
            .foregroundStyle(note.tone.color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .id(id)
            .preference(key: NoteMarks.self, value: note.tone == .bad ? [NoteMark(id: id, text: note.text)] : [])
    }
}

/// Something a screen brings into view when it appears. It is read aloud by whoever shows it.
private struct IntoView: ViewModifier {
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .id(id)
            .preference(key: NoteMarks.self, value: [NoteMark(id: id, text: "")])
    }
}

/// Knows when a person is typing in the page, brings the first thing that is
/// missing into view after each try, and reads it aloud.
private struct ShowsNotes: ViewModifier {
    let tries: Int

    @State private var isTyping = false
    /// A try was made, and its words are not on the page yet.
    @State private var isLooking = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        ScrollViewReader { proxy in
            content
                .environment(\.isTyping, isTyping)
                .backgroundPreferenceValue(NoteMarks.self) { marks in
                    Color.clear
                        .task {
                            // Something can be missing from the start. The page has to be laid out before it can scroll.
                            guard let mark = marks.first else { return }
                            try? await Task.sleep(for: .milliseconds(400))
                            proxy.scrollTo(mark.id, anchor: .center)
                        }
                        .onChange(of: marks) { before, now in
                            guard let mark = now.first, isLooking || before.isEmpty else { return }
                            // Words that came by themselves are only read. The page scrolls for a try, not under a hand.
                            if isLooking || mark.text.isEmpty { scroll(to: mark, proxy) }
                            isLooking = false
                            speak(mark)
                        }
                        .onChange(of: tries) {
                            guard let mark = marks.first else {
                                isLooking = true
                                return
                            }
                            scroll(to: mark, proxy)
                            speak(mark)
                        }
                }
        }
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidChangeNotification)) { _ in isTyping = true }
        .onReceive(NotificationCenter.default.publisher(for: UITextView.textDidChangeNotification)) { _ in isTyping = true }
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidEndEditingNotification)) { _ in isTyping = false }
        .onReceive(NotificationCenter.default.publisher(for: UITextView.textDidEndEditingNotification)) { _ in isTyping = false }
        // Trying to save ends the typing, also while the field keeps the keyboard.
        .onChange(of: tries) { isTyping = false }
    }

    private func scroll(to mark: NoteMark, _ proxy: ScrollViewProxy) {
        withAnimation((reduceMotion ? Motion.fade : Motion.row).animation) { proxy.scrollTo(mark.id, anchor: .center) }
    }

    private func speak(_ mark: NoteMark) {
        if !mark.text.isEmpty { AccessibilityNotification.Announcement(mark.text).post() }
    }
}

extension View {
    /// Scrolls to this once it appears, on a page that `showsNotes`.
    func comesIntoView() -> some View {
        modifier(IntoView())
    }

    /// Lets the page's parts say what is missing, and moves nothing under a person who types.
    func showsNotes(after tries: Int) -> some View {
        modifier(ShowsNotes(tries: tries))
    }
}

// MARK: The button, the work and the confirmation

/// One place for a button, for the work it started and for what was saved. It
/// keeps its height through all three, and the paw closes into a check only
/// once the server has confirmed.
struct SavePlace<Content: View>: View {
    let model: SetupModel
    /// The saves that show here.
    let isMine: (SetupModel.Work) -> Bool
    let content: Content

    init(_ model: SetupModel, isMine: @escaping (SetupModel.Work) -> Bool, @ViewBuilder content: () -> Content) {
        self.model = model
        self.isMine = isMine
        self.content = content()
    }

    private var work: SetupModel.Work? {
        (model.working ?? model.saved?.work).flatMap { isMine($0) ? $0 : nil }
    }

    var body: some View {
        ZStack(alignment: .leading) {
            if let work {
                line(work)
                    .transition(.opacity)
            } else {
                content
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
        .motion(Motion.swap, value: work)
    }

    private func line(_ work: SetupModel.Work) -> some View {
        let isDone = model.working == nil
        // Before the answer the line already keeps room for its last words, so nothing moves when they come.
        let opensBookings = isDone ? model.saved?.opensBookings ?? false : model.mayOpenBookings
        let notice = work.notice(model.about, opensBookings: opensBookings)
        return SavingLine(working: work.line(model.about), done: notice.head, detail: notice.detail, isDone: isDone)
    }
}

/// The one main button of a form that stays in view, with what went wrong above it.
struct SaveBar: View {
    let title: String
    let model: SetupModel
    let isEnabled: Bool
    /// The save this bar is for. Without it, the bar speaks for whatever is being saved.
    var work: SetupModel.Work?
    let onAct: () -> Void

    @Environment(\.displayScale) private var displayScale

    private var trouble: SetupModel.Trouble? {
        guard model.working == nil, let trouble = model.trouble else { return nil }
        // A sheet that leaves for someone else's change says nothing on its way out. The page under it does.
        return work == nil ? (trouble.isOvertaken ? nil : trouble) : (trouble.work == work ? trouble : nil)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if let trouble {
                StatusNote(trouble.isOvertaken ? .review : .failed, notice: trouble.notice)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.arriving)
            }
            SavePlace(model, isMine: { work == nil || $0 == work }) {
                Button(action: onAct) { Text(verbatim: title) }
                    .buttonStyle(.primary)
                    .disabled(!isEnabled)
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
        .motion(trouble == nil ? Motion.noticeOut : Motion.noticeIn, value: trouble)
        .announces(trouble?.notice)
    }
}

/// Another thing a form can save, such as no longer offering a service.
struct SecondSave {
    let title: String
    let isDestructive: Bool
    let save: @MainActor () async -> SetupModel.Outcome
}

/// A sheet for one save. It stays while the server is asked, shows what was
/// saved where the button was, and then leaves. When someone else changed the
/// same thing first it leaves too, and the page under it says so.
struct SetupSheetPage<Content: View>: View {
    let model: SetupModel
    let title: String
    var info: ScreenInfo?
    var infoIsOpen = false
    let action: String
    /// Whether the form is filled in well enough to send. When it is not, a try sets `tried` and the form shows what is missing.
    let isReady: Bool
    @Binding var tried: Bool
    /// What saving would change. The button stays off while that is nothing.
    let plan: [SetupChange]
    let work: SetupModel.Work
    /// Who or what it is about.
    var about = ""
    var second: SecondSave?
    /// What was filled in is saved, and only something after it is left to send.
    var isFixed = false
    /// What decides which parts of the form are open. When it changes, the rest slides.
    var shape: AnyHashable = 0
    @ViewBuilder let content: Content

    @Environment(\.dismiss) private var dismiss
    @State private var tries = 0

    private var isBusy: Bool { model.working != nil || model.saved != nil }

    /// After a save that stopped, the rest may turn out to be saved too. Pressing again asks the server.
    private var canPress: Bool { !isReady || !plan.isEmpty || model.trouble != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    Text(verbatim: title)
                        .font(.title2)
                        .fontWeight(.bold)
                        .foregroundStyle(Palette.text.color)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, Metrics.space4)
                        .accessibilityAddTraits(.isHeader)
                    content
                        .disabled(isFixed)
                    if let second {
                        Button(role: second.isDestructive ? .destructive : nil) { run(second.save) } label: {
                            Text(verbatim: second.title)
                                .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
                                .contentShape(Rectangle())
                        }
                        .tint(second.isDestructive ? Palette.danger.color : Palette.accentText.color)
                    }
                }
                .allowsHitTesting(!isBusy)
                .motion(Motion.row, value: shape)
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, Metrics.space8)
                .frame(maxWidth: .infinity)
            }
            .showsNotes(after: tries)
            .scrollDismissesKeyboard(.interactively)
            .background(Palette.screen.color)
            // The space keeps the field being typed in whole above the bar when the keyboard is open.
            .safeAreaInset(edge: .bottom, spacing: Metrics.space16) {
                SaveBar(title: action, model: model, isEnabled: canPress, onAct: press)
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isFixed ? "Close" : "Cancel") { dismiss() }
                        .tint(Palette.accentText.color)
                        .disabled(isBusy)
                }
                if let info {
                    ToolbarItem(placement: .primaryAction) { InfoButton(info, isOpen: infoIsOpen) }
                }
            }
        }
        .interactiveDismissDisabled(isBusy)
    }

    private func press() {
        guard isReady else {
            tried = true
            tries += 1
            return
        }
        run { await model.save(plan, as: work, about: about) }
    }

    private func run(_ save: @escaping @MainActor () async -> SetupModel.Outcome) {
        guard !isBusy else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        Task {
            switch await save() {
            case .saved:
                try? await Task.sleep(for: confirmedFor)
                dismiss()
            case .overtaken:
                dismiss()
            case .notSaved:
                break
            }
        }
    }
}
