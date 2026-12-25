import SwiftUI
import UIKit

/// How long the app shows what was saved before it moves on.
private let confirmedFor: Duration = .milliseconds(1500)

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

// MARK: What is missing

private struct MissingMark: Equatable, Sendable {
    let id: UUID
    let text: String
}

private struct MissingMarks: PreferenceKey {
    static let defaultValue: [MissingMark] = []
    static func reduce(value: inout [MissingMark], nextValue: () -> [MissingMark]) {
        value += nextValue()
    }
}

/// What is still missing or wrong, beside what it is about. It shows after the person tried to save.
struct Missing: View {
    let text: String
    @State private var id = UUID()

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(verbatim: text)
            .font(.subheadline)
            .fontWeight(.medium)
            .foregroundStyle(Palette.danger.color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Metrics.space4)
            .transition(.opacity)
            .id(id)
            .preference(key: MissingMarks.self, value: [MissingMark(id: id, text: text)])
    }
}

/// Something a screen brings into view when it appears. It is read aloud by whoever shows it.
private struct IntoView: ViewModifier {
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .id(id)
            .preference(key: MissingMarks.self, value: [MissingMark(id: id, text: "")])
    }
}

extension View {
    /// Scrolls to this once it appears, on a page that `showsMissing`.
    func comesIntoView() -> some View {
        modifier(IntoView())
    }

    /// Brings the first thing that is missing into view after each try, and reads it aloud.
    func showsMissing(after tries: Int) -> some View {
        ScrollViewReader { proxy in
            self.backgroundPreferenceValue(MissingMarks.self) { marks in
                Color.clear
                    .task {
                        // Something can be missing from the start. The page has to be laid out before it can scroll.
                        guard let mark = marks.first else { return }
                        try? await Task.sleep(for: .milliseconds(400))
                        proxy.scrollTo(mark.id, anchor: .center)
                    }
                    .onChange(of: marks) { before, marks in
                        if before.isEmpty { show(marks.first, proxy) }
                    }
                    .onChange(of: tries) { _, _ in show(marks.first, proxy) }
            }
        }
    }

    private func show(_ mark: MissingMark?, _ proxy: ScrollViewProxy) {
        guard let mark else { return }
        withAnimation(.easeInOut(duration: 0.25)) { proxy.scrollTo(mark.id, anchor: .center) }
        if !mark.text.isEmpty { AccessibilityNotification.Announcement(mark.text).post() }
    }
}

// MARK: The button, the wait and the confirmation

private struct CheckShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + rect.width * 0.21, y: rect.minY + rect.height * 0.52))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.42, y: rect.minY + rect.height * 0.73))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.81, y: rect.minY + rect.height * 0.29))
        return path
    }
}

/// A check that draws itself once, when the server has confirmed.
private struct CheckMark: View {
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 24
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isDrawn = false

    var body: some View {
        CheckShape()
            .trim(from: 0, to: isDrawn || reduceMotion ? 1 : 0)
            .stroke(Palette.positive.color, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
            .frame(width: side, height: side)
            .onAppear {
                withAnimation(.easeOut(duration: 0.35).delay(0.1)) { isDrawn = true }
            }
            .accessibilityHidden(true)
    }
}

/// What the server has confirmed.
struct SavedLine: View {
    let saved: SetupModel.Saved
    var alignment: Alignment = .center

    var body: some View {
        let notice = saved.notice
        HStack(alignment: .center, spacing: Metrics.space8) {
            PawCheck(isDone: true, plays: true)
            Text("\(Text(verbatim: notice.head).fontWeight(.semibold).foregroundStyle(Palette.positive.color)) \(Text(verbatim: notice.detail))")
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: alignment)
        .accessibilityElement(children: .combine)
        .id(saved.count)
    }
}

extension View {
    /// The small tap a phone gives when the server has confirmed, and the words for VoiceOver.
    func confirms(_ saved: SetupModel.Saved?) -> some View {
        sensoryFeedback(.success, trigger: saved?.count ?? 0) { _, count in count > 0 }
            .announces(saved?.notice)
    }
}

/// The one main button of a form, and in its place what is being saved and
/// then what was saved. The place keeps its height through all three.
struct SaveBar: View {
    let title: String
    let model: SetupModel
    let isEnabled: Bool
    /// The save this bar is for. Without it, the bar speaks for whatever is being saved.
    var work: SetupModel.Work?
    let onAct: () -> Void

    @Environment(\.displayScale) private var displayScale

    private enum Phase: Equatable {
        case idle, working, saved
    }

    private func isMine(_ one: SetupModel.Work?) -> Bool {
        one != nil && (work == nil || one == work)
    }

    private var working: SetupModel.Work? { isMine(model.working) ? model.working : nil }
    private var saved: SetupModel.Saved? { isMine(model.saved?.work) ? model.saved : nil }
    private var trouble: SetupModel.Trouble? { working == nil && isMine(model.trouble?.work) ? model.trouble : nil }
    private var phase: Phase { working != nil ? .working : saved != nil ? .saved : .idle }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if let trouble {
                StatusNote(trouble.isOvertaken ? .review : .failed, notice: trouble.notice)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
            ZStack {
                if let working {
                    WorkingLine(verbatim: working.line(model.about))
                        .transition(.opacity)
                } else if let saved {
                    SavedLine(saved: saved)
                        .transition(.opacity)
                } else {
                    Button(action: onAct) { Text(verbatim: title) }
                        .buttonStyle(.primary)
                        .disabled(!isEnabled)
                        .transition(.opacity)
                }
            }
            .frame(minHeight: Metrics.controlHeight)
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
        .animation(.easeInOut(duration: 0.2), value: phase)
        .animation(.easeInOut(duration: 0.2), value: trouble)
        .confirms(saved)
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
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
                .animation(.easeInOut(duration: 0.2), value: tried)
            }
            .showsMissing(after: tries)
            .scrollDismissesKeyboard(.interactively)
            .background(Palette.screen.color)
            .safeAreaInset(edge: .bottom, spacing: 0) {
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
