import SwiftUI

/// Signing in with an email and the eight-digit code sent to it.
struct SignInView: View {
    @State private var model: SignInModel

    init(session: Session) {
        _model = State(initialValue: SignInModel(session: session))
    }

    init(model: SignInModel) {
        _model = State(initialValue: model)
    }

    var body: some View {
        EntryPage(title: title, text: text, notice: notice) {
            field
            if let notice {
                StatusNote(.failed, notice: notice)
                    .comesIntoView(as: EntryPart.notice)
            }
            actions
            PublicLinks()
        }
        .announces(notice)
        .motion(Motion.noticeIn, value: notice)
        .motion(Motion.noticeIn, value: model.step)
    }

    private var title: Text {
        switch model.step {
        case .email: Text("Sign in")
        case .code: Text("Enter your code")
        }
    }

    private var text: Text {
        switch model.step {
        case .email:
            Text("Enter your email. We send you an eight-digit code, so there is no password.")
        case .code where model.resent:
            Text("We sent a new code to \(model.address). The earlier one no longer works.")
        case .code:
            Text("We sent eight digits to \(model.address). The code works for 5 minutes.")
        }
    }

    @ViewBuilder private var field: some View {
        switch model.step {
        case .email:
            EntryField(
                label: "Email",
                prompt: "name@salon.com",
                text: Binding(get: { model.email }, set: { model.type(email: $0) }),
                focusesOnAppear: true
            )
            .textContentType(.emailAddress)
            .keyboardType(.emailAddress)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.send)
            .onSubmit { Task { await model.sendCode() } }
        case .code:
            EntryField(
                label: "Code",
                prompt: "8 digits",
                text: Binding(get: { model.code }, set: { model.type(code: $0) }),
                focusesOnAppear: true,
                isSpaced: true
            )
            .textContentType(.oneTimeCode)
            .keyboardType(.numberPad)
        }
    }

    private var actions: some View {
        VStack(spacing: Metrics.space8) {
            switch (model.work, model.step) {
            case (.sendingCode?, _):
                WorkingLine("Sending the code")
            case (.checkingCode?, _):
                WorkingLine("Checking the code")
            case (.none, .email):
                Button("Send code") { Task { await model.sendCode() } }
                    .buttonStyle(.primary)
                    .disabled(!model.canSendCode)
            case (.none, .code):
                Button("Sign in") { Task { await model.signIn() } }
                    .buttonStyle(.primary)
                    .disabled(!model.canSignIn)
            }
            if model.step == .code {
                LinkButton("Send a new code") { Task { await model.sendNewCode() } }
                    .disabled(model.work != nil)
                LinkButton("Use a different email") { model.useDifferentEmail() }
                    .disabled(model.work != nil)
            }
        }
    }

    private var notice: Notice? {
        guard let problem = model.problem else { return nil }
        let notSent = model.failed == .sendingCode
        let head = notSent ? String(localized: "Not sent.") : String(localized: "Not signed in.")
        switch problem {
        case .offline:
            return Notice(head: head, detail: String(localized: "Signing in needs a connection."))
        case .noAnswer:
            return Notice(head: head, detail: String(localized: "The server did not answer. Try again."))
        case .emailRefused:
            return Notice(
                head: String(localized: "That email does not look right."),
                detail: String(localized: "Check it and send again.")
            )
        case .wrongCode:
            return Notice(
                head: String(localized: "That code is not right."),
                detail: String(localized: "Check the email and try again. A code stops working after three wrong tries.")
            )
        case .tooManyTries:
            return Notice(
                head: String(localized: "Too many tries."),
                detail: String(localized: "Send a new code to keep going.")
            )
        case .wait(let minutes?):
            return Notice(
                head: String(localized: "Too many requests."),
                detail: String(localized: "Try again in \(minutes) minutes.")
            )
        case .wait(nil):
            return Notice(
                head: String(localized: "Too many requests."),
                detail: String(localized: "Wait a few minutes and try again.")
            )
        }
    }
}
