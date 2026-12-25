import Foundation
import Observation

/// The two steps of signing in: ask for a code, then enter it.
@MainActor
@Observable
final class SignInModel {
    enum Step: Equatable, Sendable {
        case email
        case code
    }

    enum Work: Equatable, Sendable {
        case sendingCode
        case checkingCode
    }

    enum Problem: Equatable, Sendable {
        case offline
        case noAnswer
        case emailRefused
        case wrongCode
        /// The code stopped working. Only a new code helps.
        case tooManyTries
        /// Too many requests. Minutes to wait, when the server said.
        case wait(minutes: Int?)
    }

    static let codeLength = 8

    private(set) var email: String
    private(set) var code: String
    private(set) var step: Step
    private(set) var work: Work?
    private(set) var problem: Problem?
    /// What the person was doing when the problem happened.
    private(set) var failed: Work?
    /// True after "Send a new code", so the text says the earlier code stopped working.
    private(set) var resent = false

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let language: AppLanguage

    init(
        session: Session,
        language: AppLanguage = .current,
        email: String = "",
        code: String = "",
        step: Step = .email,
        work: Work? = nil,
        problem: Problem? = nil,
        failed: Work? = nil
    ) {
        self.session = session
        self.language = language
        self.email = email
        self.code = code
        self.step = step
        self.work = work
        self.problem = problem
        self.failed = failed
    }

    /// The email without the spaces a keyboard adds around it.
    var address: String {
        email.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var canSendCode: Bool {
        work == nil && Self.looksLikeEmail(address)
    }

    var canSignIn: Bool {
        work == nil && code.count == Self.codeLength && problem != .tooManyTries
    }

    /// A text field also reports its text when it gains focus, with nothing
    /// changed. Only a real edit takes the problem off the screen.
    func type(email text: String) {
        guard text != email else { return }
        email = text
        if problem != nil { problem = nil }
    }

    /// Keeps digits only, and no more than the code holds.
    func type(code text: String) {
        let digits = String(text.filter { $0.isASCII && $0.isNumber }.prefix(Self.codeLength))
        guard digits != code else { return }
        code = digits
        if problem == .wrongCode { problem = nil }
    }

    func sendCode() async {
        await requestCode(again: false)
    }

    func sendNewCode() async {
        await requestCode(again: true)
    }

    func signIn() async {
        guard canSignIn else { return }
        work = .checkingCode
        problem = nil
        defer { work = nil }
        do {
            session.signedIn(try await session.account.signIn(email: address, code: code))
        } catch {
            problem = Problem(error)
            failed = .checkingCode
            if error == .wrongCode || error == .tooManyTries { code = "" }
        }
    }

    func useDifferentEmail() {
        guard work == nil else { return }
        step = .email
        code = ""
        problem = nil
        resent = false
    }

    private func requestCode(again: Bool) async {
        guard canSendCode else { return }
        work = .sendingCode
        problem = nil
        defer { work = nil }
        do {
            try await session.account.sendCode(to: address, language: language)
            step = .code
            code = ""
            resent = again
        } catch {
            problem = Problem(error)
            failed = .sendingCode
        }
    }

    /// Enough to catch a slip of the thumb. The server decides what a real address is.
    static func looksLikeEmail(_ text: String) -> Bool {
        let parts = text.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !text.contains(where: \.isWhitespace) else { return false }
        let domain = parts[1].split(separator: ".", omittingEmptySubsequences: false)
        return domain.count >= 2 && domain.allSatisfy { !$0.isEmpty }
    }
}

extension SignInModel.Problem {
    init(_ failure: APIFailure) {
        switch failure {
        case .offline: self = .offline
        case .wrongCode: self = .wrongCode
        case .tooManyTries: self = .tooManyTries
        case .invalid: self = .emailRefused
        case .wait(let seconds): self = .wait(minutes: seconds.map { max(1, Int((Double($0) / 60).rounded(.up))) })
        case .noAnswer, .signedOut, .conflict, .notFound, .moved, .refused, .booking, .unexpected: self = .noAnswer
        }
    }
}
