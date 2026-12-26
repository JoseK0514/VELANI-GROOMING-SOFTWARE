import SwiftUI
import UniformTypeIdentifiers

/// What can be changed about an account, each in its own sheet.
enum AccountSheet: String, Identifiable {
    case name, email, password, code
    /// Follows a password that ended the code the person had.
    case newCode

    var id: String { rawValue }
}

/// The person's own account, on its page under More, and before a salon is open.
struct AccountView: View {
    let session: Session
    @State private var model: AccountModel
    @State private var sheet: AccountSheet?
    private let loads: Bool

    init(session: Session, model: AccountModel? = nil, sheet: AccountSheet? = nil) {
        self.session = session
        self.loads = model == nil
        _model = State(initialValue: model ?? AccountModel(session: session))
        _sheet = State(initialValue: sheet)
    }

    var body: some View {
        AccountPage(title: String(localized: "Account")) {
            if let person = session.person {
                RowCard {
                    row(String(localized: "Name"), person.name.isEmpty ? String(localized: "None yet") : person.name, .name)
                    EntryDivider()
                    row(String(localized: "Email"), SetupWords.wrapping(person.email), .email)
                }
                SetupGroup(title: String(localized: "Ways to sign in")) {
                    WaysIn(model: model, open: open)
                    if model.failure != nil, model.security == nil {
                        StatusNote(
                            .failed,
                            title: "Not read.",
                            detail: String(localized: "The server did not answer. Try again."),
                            actionTitle: "Try again"
                        ) { Task { await model.load() } }
                            .padding(.horizontal, Metrics.space4)
                    }
                }
                LockSetting(session: session)
                RowCard {
                    NavigationLink {
                        DevicesView(session: session)
                    } label: {
                        SetupRow(title: String(localized: "Your devices"))
                    }
                    .buttonStyle(RowPressStyle())
                }
                if !person.salons.isEmpty { salons(person.salons) }
                ClosedSalons(session: session)
                NavigationLink {
                    DeleteAccountView(session: session)
                } label: {
                    Text("Delete account").fingerRoom()
                }
                .font(.body)
                .tint(Palette.danger.color)
                .foregroundStyle(Palette.danger.color)
                .padding(.horizontal, Metrics.space4)
            }
        }
        .task { if loads { await model.load() } }
        .accountSheets(model, sheet: $sheet)
    }

    private func open(_ next: AccountSheet) {
        model.reset()
        sheet = next
    }

    private func row(_ title: String, _ side: String, _ next: AccountSheet) -> some View {
        EditRow(title: title, side: side) { open(next) }
    }

    private func salons(_ salons: [Membership]) -> some View {
        SetupGroup(title: salons.count == 1 ? String(localized: "Your salon") : String(localized: "Your salons")) {
            RowCard {
                ForEach(salons) { salon in
                    if salon != salons.first { EntryDivider() }
                    SalonRow(session: session, salon: salon)
                }
            }
        }
    }
}

private struct SalonRow: View {
    let session: Session
    let salon: Membership
    @State private var isLeaving = false

    var body: some View {
        OptionsRow(title: salon.businessName, lines: [salon.roles.text]) {
            if session.place != .salon(salon) {
                Button("Open this salon") { session.choose(salon) }
            }
            Button("Leave the salon", role: .destructive) { isLeaving = true }
        }
        .navigationDestination(isPresented: $isLeaving) {
            LeaveSalonView(session: session, salon: salon)
        }
    }
}

/// The password and the emergency code, with how each stands now.
private struct WaysIn: View {
    let model: AccountModel
    let open: (AccountSheet) -> Void

    var body: some View {
        RowCard {
            EditRow(title: String(localized: "Password"), side: password) { open(.password) }
            EntryDivider()
            EditRow(title: String(localized: "Emergency code"), side: code) { open(.code) }
        }
    }

    private var password: String? {
        model.security.map { $0.hasPassword ? String(localized: "Set") : String(localized: "Not set") }
    }

    private var code: String? {
        model.security.map { security in
            security.recoveryCodeAt.map { String(localized: "Made on \(AccountWords.plainDay($0, now: .now))") } ?? String(localized: "Not set")
        }
    }
}

// MARK: Its sheets

private extension View {
    func accountSheets(_ model: AccountModel, sheet: Binding<AccountSheet?>) -> some View {
        self.sheet(item: sheet) {
            // After a password that ended the emergency code, the offer of a new one takes the form's place.
            let next: AccountSheet? = model.endedCode ? .newCode : nil
            model.reset()
            sheet.wrappedValue = next
        } content: { sheet in
            switch sheet {
            case .name: NameSheet(model: model)
            case .email: EmailSheet(model: model)
            case .password: PasswordSheet(model: model)
            case .code: RecoverySheet(model: model)
            case .newCode: RecoverySheet(model: model, isAfterPassword: true)
            }
        }
    }
}

private struct NameSheet: View {
    let model: AccountModel

    var body: some View {
        ErrandSheet(
            model: model,
            work: [.savingName],
            title: String(localized: "Your name"),
            text: String(localized: "Your salon sees it on visits and in the team."),
            action: String(localized: "Save"),
            canAct: model.canSaveName,
            done: Notice(head: String(localized: "Saved."), detail: ""),
            onAct: { _ = await model.saveName() }
        ) {
            EntryField(
                label: "Name",
                text: Binding(get: { model.name }, set: { model.type(name: $0) }),
                focusesOnAppear: true
            )
            .textContentType(.name)
        }
    }
}

private struct PasswordSheet: View {
    let model: AccountModel

    private var isChange: Bool { model.security?.hasPassword == true }

    var body: some View {
        ErrandSheet(
            model: model,
            work: [.savingPassword],
            title: isChange ? String(localized: "Change password") : String(localized: "Make a password"),
            text: AccountWords.passwordText(model.security),
            action: String(localized: "Save password"),
            canAct: model.canSavePassword,
            done: Notice(head: String(localized: "Password saved."), detail: ""),
            onAct: { _ = await model.savePassword() }
        ) {
            PasswordField(
                label: "New password",
                text: Binding(get: { model.password }, set: { model.type(password: $0) }),
                isNew: true,
                focusesOnAppear: true
            ) { Task { _ = await model.savePassword() } }
        }
    }
}

private struct EmailSheet: View {
    let model: AccountModel

    var body: some View {
        ErrandSheet(
            model: model,
            work: [.sendingEmailCode, .changingEmail],
            title: String(localized: "Change email"),
            text: model.isCodeSent
                ? String(localized: "We sent eight digits to \(model.newAddress). The code works for 5 minutes.")
                : String(localized: "You sign in with \(model.session.person?.email ?? "") now. We send a code to the new one to make sure it is yours."),
            action: model.isCodeSent ? String(localized: "Change email") : String(localized: "Send code"),
            canAct: model.isCodeSent ? model.canChangeEmail : model.canSendEmailCode,
            done: Notice(
                head: String(localized: "Email changed."),
                detail: String(localized: "Sign in with \(model.newAddress) from now on.")
            ),
            onAct: {
                if model.isCodeSent { await model.changeEmail() } else { await model.sendEmailCode() }
            }
        ) {
            if model.isCodeSent {
                CodeField(code: Binding(get: { model.code }, set: { model.type(code: $0) }), refocus: model.cleared)
                Ways {
                    TextAction("Send a new code") { Task { await model.sendEmailCode() } }
                    TextAction("Use another email") { model.useAnotherEmail() }
                }
                .disabled(model.isBusy)
            } else {
                EntryField(
                    label: "New email",
                    text: Binding(get: { model.email }, set: { model.type(email: $0) }),
                    focusesOnAppear: true
                )
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            }
        }
    }
}

/// Makes the emergency code and shows it once. Closing is always possible, because another can be made.
struct RecoverySheet: View {
    let model: AccountModel
    /// A new password just ended the code there was.
    var isAfterPassword = false
    @State private var isCopied = false
    @Environment(\.dismiss) private var dismiss

    private var hasOne: Bool { model.security?.recoveryCodeAt != nil }

    private var explanation: String {
        if isAfterPassword { return String(localized: "Your password is saved. The emergency code you had no longer works.") }
        return hasOne
            ? String(localized: "It opens your account when you cannot open your email. A new one replaces the one you have.")
            : String(localized: "It opens your account when you cannot open your email. Keep it on paper or with your passwords.")
    }

    var body: some View {
        ZStack {
            if let code = model.recoveryCode {
                SheetPage(
                    title: String(localized: "Save this code now"),
                    text: String(localized: "We show it only once. It works once, and it opens only your account."),
                    action: String(localized: "I saved it"),
                    closeTitle: String(localized: "Close"),
                    onAct: { dismiss() }
                ) { shown(code) }
            } else {
                SheetPage(
                    title: isAfterPassword ? String(localized: "Make a new emergency code") : String(localized: "Emergency code"),
                    text: explanation,
                    action: hasOne || isAfterPassword ? String(localized: "Make a new code") : String(localized: "Make the code"),
                    working: model.working?.line,
                    notice: model.working == nil ? model.trouble?.notice : nil,
                    closeTitle: isAfterPassword ? String(localized: "Not now") : nil,
                    onAct: { Task { await model.makeRecoveryCode() } }
                ) { EmptyView() }
            }
        }
        // On what holds both, because the question closes just as the code takes this page's place.
        .confirmsIdentity(model.gate)
    }

    private func shown(_ code: String) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            // Two parts to a line, so nobody loses their place while writing it down.
            Text(verbatim: Self.lines(code))
                .font(.system(.title2, design: .monospaced).weight(.semibold))
                .minimumScaleFactor(0.5)
                .lineSpacing(Metrics.space8)
                .foregroundStyle(Palette.text.color)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Metrics.space16)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                .speechSpellsOutCharacters()
            Ways {
                TextAction(isCopied ? "Copied" : "Copy") {
                    // Other people's devices with the same Apple account do not need it, and it does not stay for long.
                    UIPasteboard.general.setItems(
                        [[UTType.utf8PlainText.identifier: code]],
                        options: [.localOnly: true, .expirationDate: Date.now.addingTimeInterval(5 * 60)]
                    )
                    isCopied = true
                }
                ShareLink(item: String(localized: "PomBop emergency code") + "\n" + code) {
                    Text("Save or print").fingerRoom()
                }
                .font(.body)
                .tint(Palette.accentText.color)
                .padding(.horizontal, Metrics.space4)
            }
        }
    }

    private static func lines(_ code: String) -> String {
        let parts = code.split(separator: "-").map(String.init)
        return stride(from: 0, to: parts.count, by: 2)
            .map { parts[$0..<min($0 + 2, parts.count)].joined(separator: "-") }
            .joined(separator: "\n")
    }
}

// MARK: Once, on the way in

/// What a person sees once, right after they came in.
struct ArrivalView: View {
    let session: Session
    let arrival: Session.Arrival

    var body: some View {
        switch arrival {
        case .offerPassword: OfferPasswordView(session: session)
        case .passwordChanged: PasswordChangedView(session: session)
        case .recovered: RecoveredView(session: session)
        case .makePin:
            if let salon = session.pinSalon { MakePinView(session: session, salon: salon) }
        }
    }
}

/// Offers a password to someone who came in with a code. Saying no is as easy
/// as saying yes, and it is not asked again on this phone.
struct OfferPasswordView: View {
    let session: Session
    @State private var model: AccountModel
    @State private var isOfferingCode = false
    private let loads: Bool

    init(session: Session, model: AccountModel? = nil) {
        self.session = session
        self.loads = model == nil
        _model = State(initialValue: model ?? AccountModel(session: session))
    }

    private var notice: Notice? { model.working == nil ? model.trouble?.notice : nil }

    var body: some View {
        EntryPage(
            title: Text("Want a password?"),
            text: Text(verbatim: AccountWords.passwordText(model.security)),
            welcomes: session,
            notice: notice
        ) {
            PasswordField(
                label: "New password",
                text: Binding(get: { model.password }, set: { model.type(password: $0) }),
                isNew: true
            ) { Task { await save() } }
            if let notice {
                StatusNote(.failed, notice: notice)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView(as: EntryPart.notice)
            }
            VStack(spacing: Metrics.space8) {
                if let work = model.working {
                    WorkingLine(verbatim: work.line)
                } else {
                    Button("Save password") { Task { await save() } }
                        .buttonStyle(.primary)
                        .disabled(!model.canSavePassword)
                }
                LinkButton("Not now") { session.arrived() }
                    .disabled(model.isBusy)
            }
        }
        .announces(notice)
        .motion(Motion.noticeIn, value: notice)
        .confirmsIdentity(model.gate, isOn: !isOfferingCode)
        .task { if loads { await model.load() } }
        .sheet(isPresented: $isOfferingCode) {
            session.arrived()
        } content: {
            RecoverySheet(model: model, isAfterPassword: true)
        }
    }

    private func save() async {
        guard await model.savePassword() else { return }
        if model.endedCode { isOfferingCode = true } else { session.arrived() }
    }
}

/// The new password works, and what it did to the person's other devices.
struct PasswordChangedView: View {
    let session: Session
    @State private var model: AccountModel
    @State private var isMakingCode = false

    init(session: Session) {
        self.session = session
        _model = State(initialValue: AccountModel(session: session))
    }

    var body: some View {
        EntryPage(
            title: Text("Your new password works"),
            text: Text(verbatim: AccountWords.arrival(
                String(localized: "You are signed in here, and every other device was signed out. If you had an emergency code, it no longer works."),
                lostPin: session.lostPin
            ))
        ) {
            VStack(spacing: Metrics.space8) {
                Button("Continue") { session.arrived() }
                    .buttonStyle(.primary)
                if model.security?.recoveryCodeAt == nil {
                    LinkButton("Make an emergency code") { isMakingCode = true }
                }
            }
        }
        .sheet(isPresented: $isMakingCode) {
            model.reset()
        } content: {
            RecoverySheet(model: model)
        }
    }
}

/// The emergency code is used up and the email may be out of reach, so the
/// three ways in are offered again on one page.
struct RecoveredView: View {
    let session: Session
    @State private var model: AccountModel
    @State private var sheet: AccountSheet?

    init(session: Session) {
        self.session = session
        _model = State(initialValue: AccountModel(session: session))
    }

    var body: some View {
        EntryPage(
            title: Text("You are in"),
            text: Text(verbatim: AccountWords.arrival(
                String(localized: "Your other devices were signed out and that code is used up. Leave yourself a way back in."),
                lostPin: session.lostPin
            ))
        ) {
            RowCard {
                EditRow(title: String(localized: "Email"), side: SetupWords.wrapping(session.person?.email ?? "")) { open(.email) }
            }
            WaysIn(model: model, open: open)
            Button("Continue") { session.arrived() }
                .buttonStyle(.primary)
        }
        .task { await model.load() }
        .accountSheets(model, sheet: $sheet)
    }

    private func open(_ next: AccountSheet) {
        model.reset()
        sheet = next
    }
}

/// The account is gone. Nothing is left to do.
struct GoodbyeView: View {
    let session: Session

    var body: some View {
        EntryPage(
            title: Text("Your account is deleted"),
            text: Text("Nothing of it is left on this iPhone. If you come back one day, you start with a new account.")
        ) {
            Button("Done") { session.sayGoodbye() }
                .buttonStyle(.primary)
        }
    }
}
