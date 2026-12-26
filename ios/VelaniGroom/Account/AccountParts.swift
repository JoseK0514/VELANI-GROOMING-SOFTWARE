import SwiftUI

/// The parts the account's pages share.

/// One page about the account: its title, and what it shows once it is read.
struct AccountPage<Content: View>: View {
    let title: String
    var info: ScreenInfo?
    var failure: APIFailure?
    /// False until there is something to show.
    var isRead = true
    var onRetry: () async -> Void = {}
    /// What went wrong on the page, to bring it into view.
    var notice: Notice?
    @ViewBuilder let content: Content
    /// The page is being read again, so it waits as it did the first time.
    @State private var isRetrying = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                if isRead {
                    content
                } else if let failure, !isRetrying {
                    unread(failure)
                } else {
                    GhostRows(rows: 3)
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.top, Metrics.space8)
            .padding(.bottom, Metrics.space24)
            .frame(maxWidth: .infinity)
            .motion(Motion.swap, value: isRead)
            .motion(notice == nil ? Motion.noticeOut : Motion.noticeIn, value: notice)
        }
        .tellsRoom()
        .brings(notice, as: EntryPart.notice, anchor: .center)
        .scrollDismissesKeyboard(.interactively)
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        .toolbar {
            if let info {
                ToolbarItem(placement: .primaryAction) { InfoButton(info) }
            }
        }
        .announces(notice)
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
            Button {
                isRetrying = true
                Task {
                    await onRetry()
                    isRetrying = false
                }
            } label: { Text("Try again").font(.body.weight(.semibold)).fingerRoom(.center) }
        }
        .padding(.top, Metrics.space24)
    }
}

/// A sheet for one change to the account. It says what is on its way, stays
/// open when that did not work, and leaves by itself once the server confirmed.
struct ErrandSheet<Content: View>: View {
    let model: AccountErrands
    /// The changes this sheet makes. The last one is what it closes after.
    let work: [AccountWork]
    let title: String
    var text: String?
    let action: String
    var canAct = true
    var isDestructive = false
    /// What to say once it is saved.
    let done: Notice
    let onAct: () async -> Void
    @ViewBuilder let content: Content

    @Environment(\.dismiss) private var dismiss

    private var last: AccountWork? { work.last }
    private var isSaved: Bool { last != nil && model.saved == last }

    var body: some View {
        let working = model.working.flatMap { work.contains($0) ? $0 : nil }
        SheetPage(
            title: title,
            text: text,
            action: action,
            canAct: canAct,
            isDestructive: isDestructive,
            working: working == last ? nil : working?.line,
            saving: saving(working),
            notice: working == nil ? model.trouble.flatMap { work.contains($0.work) ? $0.notice : nil } : nil,
            onAct: { Task { await onAct() } }
        ) { content }
            .confirmsIdentity(model.gate)
            .task(id: isSaved) {
                guard isSaved else { return }
                try? await Task.sleep(for: .seconds(Motion.confirmationHold))
                if !Task.isCancelled { dismiss() }
            }
    }

    private func saving(_ working: AccountWork?) -> Saving? {
        guard let last, isSaved || working == last else { return nil }
        return Saving(working: last.line, done: done.head, detail: done.detail.isEmpty ? nil : done.detail, isDone: isSaved)
    }
}

/// "Confirm it's you", over whatever asked for it. When it closes, what was being done carries on.
private struct IdentitySheet: View {
    let gate: IdentityGate

    private var isByCode: Bool { gate.way == .code }

    var body: some View {
        SheetPage(
            title: String(localized: "Confirm it is you"),
            text: text,
            action: isByCode && !gate.isSent ? String(localized: "Email me a code") : String(localized: "Confirm"),
            canAct: gate.canAct,
            working: working,
            notice: gate.work == nil ? notice : nil,
            onAct: { Task { await gate.act() } }
        ) {
            if !isByCode {
                PasswordField(
                    label: "Password",
                    text: Binding(get: { gate.password }, set: { gate.type(password: $0) }),
                    focusesOnAppear: true,
                    refocus: gate.cleared
                ) { if gate.canAct { Task { await gate.act() } } }
            } else if gate.isSent {
                CodeField(code: Binding(get: { gate.code }, set: { gate.type(code: $0) }), refocus: gate.cleared)
            }
            Ways {
                if isByCode, gate.isSent {
                    TextAction("Send a new code") { Task { await gate.sendCode() } }
                }
                if gate.hasPassword {
                    if isByCode {
                        TextAction("Use my password") { gate.turn(to: .password) }
                    } else {
                        TextAction("Email me a code instead") { gate.turn(to: .code) }
                    }
                }
            }
            .disabled(gate.work != nil)
        }
        .presentationDetents([.medium, .large])
        .onAppear {
            // The keyboard of the page below would cover the button. A field here opens its own.
            if isByCode, !gate.isSent { closesKeyboard() }
        }
    }

    private var text: String? {
        guard isByCode else { return nil }
        return gate.isSent
            ? String(localized: "We sent eight digits to \(gate.address). The code works for 5 minutes.")
            : String(localized: "We send a code to \(gate.address).")
    }

    private var working: String? {
        switch gate.work {
        case .sendingCode: String(localized: "Sending the code")
        case .checking: String(localized: "Checking")
        case nil: nil
        }
    }

    private var notice: Notice? {
        // Only the password was asked, so the words are not about an email.
        if gate.problem == .wrongPassword {
            return Notice(
                head: String(localized: "That password is not right."),
                detail: String(localized: "Try again, or get a code by email.")
            )
        }
        return gate.problem?.typedNotice
    }
}

extension View {
    /// Asks who it is when a change here needs it. A page leaves this to its own sheet while one is open.
    func confirmsIdentity(_ gate: IdentityGate, isOn: Bool = true) -> some View {
        sheet(isPresented: Binding(
            get: { isOn && gate.isOpen },
            set: { if !$0 { gate.cancel() } }
        )) { IdentitySheet(gate: gate) }
    }
}

/// A row and what can be done to it, behind the one ⋯ at its side.
struct OptionsRow<Options: View>: View {
    let title: String
    var lines: [String] = []
    /// What is happening to it now, in place of its options.
    var working: String?
    var hasOptions = true
    @ViewBuilder let options: Options

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                ForEach(lines, id: \.self) { line in
                    Text(verbatim: line)
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
                if let working {
                    Text(verbatim: working)
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if working != nil {
                PawProgress(size: 22)
                    .foregroundStyle(Palette.secondaryText.color)
                    .frame(width: Metrics.minimumTarget)
                    .accessibilityHidden(true)
            } else if hasOptions {
                OptionsMenu(label: String(localized: "Options for \(title)")) { options }
            }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space8)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    }
}

/// The salons the person closed, for as long as each can be opened again.
struct ClosedSalons: View {
    let session: Session
    @State private var model: AccountModel
    @State private var asked: ClosedSalon?

    init(session: Session, model: AccountModel? = nil) {
        self.session = session
        _model = State(initialValue: model ?? AccountModel(session: session))
    }

    private var notice: Notice? { model.working == nil ? model.trouble?.notice : nil }

    var body: some View {
        if let closed = session.person?.closedSalons, !closed.isEmpty {
            VStack(alignment: .leading, spacing: Metrics.space12) {
                RowCard {
                    ForEach(closed) { salon in
                        if salon != closed.first { EntryDivider() }
                        Button {
                            asked = salon
                            Task { await model.reopen(salon.businessId) }
                        } label: {
                            SetupRow(
                                title: String(localized: "Open \(salon.businessName) again"),
                                lines: [String(localized: "Possible until \(AccountWords.plainDay(salon.erasedAfter, now: .now)). After that its records are erased.")]
                            )
                        }
                        .buttonStyle(RowPressStyle())
                        .disabled(model.isBusy)
                    }
                }
                if model.working != nil {
                    WorkingLine(verbatim: String(localized: "Opening \(asked?.businessName ?? "")"))
                }
                if let notice {
                    StatusNote(.failed, notice: notice)
                        .padding(.horizontal, Metrics.space4)
                }
            }
            .announces(notice)
            .confirmsIdentity(model.gate)
        }
    }
}

/// Words that explain a page, over what can be done on it.
struct AccountText: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(verbatim: text)
            .font(.body)
            .foregroundStyle(Palette.secondaryText.color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Metrics.space4)
    }
}
