import SwiftUI

/// The ways in: a password, a code by email, a new password for a forgotten
/// one, and the emergency code.
struct SignInView: View {
    let session: Session
    @State private var model: SignInModel

    init(session: Session) {
        self.init(session: session, model: SignInModel(session: session))
    }

    init(session: Session, model: SignInModel) {
        self.session = session
        _model = State(initialValue: model)
    }

    private var isBusy: Bool { model.work != nil }
    private var isCodeStep: Bool { model.step == .code || model.step == .newPassword }

    private var notice: Notice? {
        isBusy ? nil : model.problem?.notice(for: model.failed)
    }

    var body: some View {
        EntryPage(title: title, text: text, notice: notice) {
            if model.step == .email, let left { StatusNote(.review, notice: left) }
            fields
            if let notice {
                VStack(alignment: .leading, spacing: 0) {
                    StatusNote(.failed, notice: notice)
                        .padding(.horizontal, Metrics.space4)
                    // What helps stands with what went wrong, so both are over the keyboard.
                    if isCodeStep { codeHelp }
                }
                .comesIntoView(as: EntryPart.notice)
            }
            VStack(alignment: .leading, spacing: Metrics.space8) {
                if model.canStay, model.step != .forgot {
                    QuietCheck(title: "Stay signed in on this iPhone", isOn: $model.stays)
                        .disabled(isBusy)
                }
                if let work = model.work {
                    WorkingLine(verbatim: work.line)
                } else {
                    mainButton
                }
                help
            }
            PublicLinks()
        }
        .announces(notice)
        .motion(Motion.noticeIn, value: notice)
        .motion(Motion.noticeIn, value: model.step)
    }

    // MARK: The words over each way in

    /// The first page needs few words, because the fields say the rest.
    private var title: Text {
        switch model.step {
        case .email: Text("Sign in")
        case .code: Text("Enter your code")
        case .forgot: Text("Forgot your password?")
        case .newPassword: Text("Choose a new password")
        case .recovery: Text("Use your emergency code")
        }
    }

    private var text: Text? {
        switch model.step {
        case .email:
            session.hasPinToMake ? Text("After that you choose your PIN.") : nil
        case .code where model.resent:
            Text("We sent a new code to \(model.address). The earlier one no longer works.")
        case .code:
            Text("We sent eight digits to \(model.address). The code works for 5 minutes.")
        case .forgot:
            Text("We send a code to your email. With it you choose a new password.")
        case .newPassword:
            Text("If \(model.address) has an account, a code is on its way. It works for 5 minutes.")
        case .recovery:
            Text("The twenty letters and digits you saved when you made it. It works once.")
        }
    }

    /// How the last person left, when that is not the whole story yet.
    private var left: Notice? {
        switch session.note {
        case .notTold:
            Notice(
                head: String(localized: "You signed out without a connection."),
                detail: String(localized: "Nothing of yours is left on this iPhone. It tells the server when it is back online.")
            )
        case .notShared:
            Notice(
                head: String(localized: "This device is no longer shared."),
                detail: String(localized: "Sign in with your email. An owner can share it again.")
            )
        case nil: nil
        }
    }

    // MARK: Fields

    @ViewBuilder private var fields: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            switch model.step {
            case .email:
                email
                PasswordField(
                    label: "Password",
                    text: Binding(get: { model.password }, set: { model.type(password: $0) }),
                    refocus: model.problem == .wrongPassword ? model.cleared : 0
                ) { Task { await model.signInWithPassword() } }
            case .forgot:
                email
            case .recovery:
                email
                EntryField(
                    label: "Emergency code",
                    text: Binding(get: { model.recoveryCode }, set: { model.type(recoveryCode: $0) })
                )
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .onSubmit { Task { await model.useRecoveryCode() } }
            case .code:
                code
            case .newPassword:
                code
                PasswordField(
                    label: "New password",
                    text: Binding(get: { model.newPassword }, set: { model.type(newPassword: $0) }),
                    isNew: true
                ) { Task { await model.saveNewPassword() } }
            }
        }
    }

    private var email: some View {
        EntryField(
            label: "Email",
            prompt: "name@salon.com",
            text: Binding(get: { model.email }, set: { model.type(email: $0) }),
            focusesOnAppear: model.step != .email,
            refocus: model.problem == .emailMissing || model.problem == .emailRefused ? model.cleared : 0
        )
        .textContentType(.username)
        .keyboardType(.emailAddress)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(model.step == .forgot ? .send : .next)
        .onSubmit { if model.step == .forgot { Task { await model.sendCode() } } }
    }

    private var code: some View {
        CodeField(code: Binding(get: { model.code }, set: { model.type(code: $0) }), refocus: model.cleared)
    }

    // MARK: Steps

    private var mainButton: some View {
        Group {
            switch model.step {
            case .email:
                Button("Sign in") { Task { await model.signInWithPassword() } }
                    .disabled(!model.canUsePassword)
            case .code:
                Button("Sign in") { Task { await model.signIn() } }
                    .disabled(!model.canSignIn)
            case .forgot:
                Button("Send code") { Task { await model.sendCode() } }
                    .disabled(!model.canSendCode)
            case .newPassword:
                Button("Save and sign in") { Task { await model.saveNewPassword() } }
                    .disabled(!model.canSaveNewPassword)
            case .recovery:
                Button("Sign in") { Task { await model.useRecoveryCode() } }
                    .disabled(!model.canUseRecovery)
            }
        }
        .buttonStyle(.primary)
    }

    private var codeHelp: some View {
        Ways {
            TextAction("Send a new code") { Task { await model.sendNewCode() } }
            TextAction("Use another email") { model.useDifferentEmail() }
        }
        .disabled(isBusy)
    }

    @ViewBuilder private var help: some View {
        Group {
            switch model.step {
            case .email:
                LinkButton("Email me a code") { Task { await model.sendCode() } }
                Text("First time here, or invited by a salon? Write your email and ask for a code.")
                    .font(.subheadline)
                    .foregroundStyle(Palette.secondaryText.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
                Ways {
                    TextAction("Forgot password?") { model.turn(to: .forgot) }
                    if session.isShared {
                        TextAction("Back to the names") { Task { await session.closeSignIn() } }
                    }
                }
            case .code:
                if notice == nil { codeHelp }
                TextAction("I cannot open my email") { model.turn(to: .recovery) }
            case .newPassword:
                if notice == nil { codeHelp }
            case .forgot:
                Ways {
                    TextAction("I cannot open my email") { model.turn(to: .recovery) }
                    TextAction("Back to sign in") { model.turn(to: .email) }
                }
            case .recovery:
                TextAction("Back to sign in") { model.turn(to: .email) }
            }
        }
        .disabled(isBusy)
    }
}
