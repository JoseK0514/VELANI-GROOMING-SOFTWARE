import Foundation
import Observation

/// The ways in: a password, an emailed code, a new password for one that was
/// forgotten, and the emergency code.
@MainActor
@Observable
final class SignInModel {
    enum Step: Equatable, Sendable {
        /// The first page: email and password, or a code by email.
        case email
        /// The emailed code that signs in.
        case code
        /// Where to send the code for a new password.
        case forgot
        /// That code and the new password.
        case newPassword
        /// The emergency code, for someone who cannot open their email.
        case recovery
    }

    enum Work: Equatable, Sendable {
        case checkingPassword
        case sendingCode
        case checkingCode
        case sendingPasswordCode
        case savingPassword
        case checkingRecovery
    }

    enum Problem: Equatable, Sendable {
        case offline
        case noAnswer
        case emailRefused
        /// The person asked for a code before writing where to send it.
        case emailMissing
        case wrongPassword
        case wrongCode
        case wrongRecovery
        /// The new password is one of the first anybody would try.
        case tooCommon
        /// The code stopped working. Only a new code helps.
        case tooManyTries
        /// Too many requests. Minutes to wait, when the server said.
        case wait(minutes: Int?)
    }

    nonisolated static let codeLength = 8
    /// The shortest and the longest password the server takes. Any characters count.
    nonisolated static let passwordRange = 10...128
    /// The emergency code is twenty letters and digits. Spaces, dashes and capitals make no difference.
    static let recoveryLength = 20

    private(set) var email: String
    private(set) var password: String
    private(set) var code: String
    private(set) var newPassword: String
    private(set) var recoveryCode: String
    /// Whether this phone keeps the person signed in. On until they turn it off, because a phone is usually one person's.
    var stays: Bool
    private(set) var step: Step
    private(set) var work: Work?
    private(set) var problem: Problem?
    /// What the person was doing when the problem happened.
    private(set) var failed: Work?
    /// True after "Send a new code", so the text says the earlier code stopped working.
    private(set) var resent = false
    /// Counts the times a field was emptied for another try, so the page puts the keyboard back in it.
    private(set) var cleared = 0
    /// The new password may be saved already: its answer never came.
    private var mayBeSaved = false

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let language: AppLanguage

    init(
        session: Session,
        language: AppLanguage = .current,
        email: String = "",
        password: String = "",
        code: String = "",
        newPassword: String = "",
        recoveryCode: String = "",
        stays: Bool = true,
        step: Step = .email,
        work: Work? = nil,
        problem: Problem? = nil,
        failed: Work? = nil
    ) {
        self.session = session
        self.language = language
        self.email = email
        self.password = password
        self.code = code
        self.newPassword = newPassword
        self.recoveryCode = recoveryCode
        self.stays = stays
        self.step = step
        self.work = work
        self.problem = problem
        self.failed = failed
    }

    /// The email without the spaces a keyboard adds around it.
    var address: String {
        email.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// On a phone the staff share nobody stays signed in, so there is nothing to choose.
    var canStay: Bool { !session.isShared }

    var canSendCode: Bool {
        work == nil && Self.looksLikeEmail(address)
    }

    var canUsePassword: Bool {
        canSendCode && !password.isEmpty
    }

    var canSignIn: Bool {
        work == nil && code.count == Self.codeLength && problem != .tooManyTries
    }

    var canSaveNewPassword: Bool {
        canSignIn && Self.isLongEnough(newPassword)
    }

    var canUseRecovery: Bool {
        canSendCode && recoveryCode.filter { !$0.isWhitespace && $0 != "-" }.count == Self.recoveryLength
    }

    // A text field also reports its text when it gains focus, with nothing
    // changed. Only a real edit takes the problem off the screen.

    func type(email text: String) {
        guard text != email else { return }
        email = text
        forgive()
    }

    func type(password text: String) {
        guard text != password else { return }
        password = text
        forgive()
    }

    func type(newPassword text: String) {
        guard text != newPassword else { return }
        newPassword = text
        forgive()
    }

    func type(recoveryCode text: String) {
        guard text != recoveryCode else { return }
        recoveryCode = text
        forgive()
    }

    /// Keeps digits only, and no more than the code holds.
    func type(code text: String) {
        let digits = Self.codeDigits(text)
        guard digits != code else { return }
        code = digits
        forgive()
    }

    /// A code that stopped working does not start again because something was typed.
    private func forgive() {
        if problem != nil, problem != .tooManyTries { problem = nil }
    }

    // MARK: Between the pages

    /// Opens another page. The email comes along, and nothing secret does.
    func turn(to step: Step) {
        guard work == nil else { return }
        self.step = step
        emptySecrets()
        code = ""
        problem = nil
        resent = false
        mayBeSaved = false
    }

    func useDifferentEmail() {
        turn(to: step == .newPassword ? .forgot : .email)
    }

    private func emptySecrets() {
        password = ""
        newPassword = ""
        recoveryCode = ""
    }

    // MARK: Sending

    func signInWithPassword() async {
        guard canUsePassword else { return }
        await enter(.checkingPassword) { [self] in
            try await session.account.signIn(email: address, password: password, stays: staysHere)
        }
    }

    func sendCode() async {
        await requestCode(again: false)
    }

    func sendNewCode() async {
        await requestCode(again: true)
    }

    func signIn() async {
        guard canSignIn else { return }
        await enter(.checkingCode, arrival: .offerPassword) { [self] in
            try await session.account.signIn(email: address, code: code, stays: staysHere)
        }
    }

    func saveNewPassword() async {
        guard canSaveNewPassword else { return }
        await enter(.savingPassword, arrival: .passwordChanged) { [self] in
            if mayBeSaved {
                // The code works once. If the first try arrived, the new password already opens the account.
                do {
                    return try await session.account.signIn(email: address, password: newPassword, stays: staysHere)
                } catch {
                    if APIFailure(caught: error) != .account(.wrongPassword) { throw error }
                }
            }
            return try await session.account.resetPassword(email: address, code: code, to: newPassword, stays: staysHere)
        }
    }

    func useRecoveryCode() async {
        guard canUseRecovery else { return }
        await enter(.checkingRecovery, arrival: .recovered) { [self] in
            let typed = recoveryCode.trimmingCharacters(in: .whitespacesAndNewlines)
            return try await session.account.signIn(email: address, recoveryCode: typed, stays: staysHere)
        }
    }

    private var staysHere: Bool { stays && canStay }

    private func enter(
        _ work: Work,
        arrival: Session.Arrival? = nil,
        _ ask: @MainActor () async throws -> SignedIn
    ) async {
        self.work = work
        problem = nil
        do {
            let result = try await ask()
            let seen = if arrival == .offerPassword { await lacksPassword(result) ? arrival : nil } else { arrival }
            self.work = nil
            session.signedIn(result, arrival: seen)
            emptySecrets()
            code = ""
        } catch {
            let failure = APIFailure(caught: error)
            let problem = Problem(failure)
            self.problem = problem
            failed = work
            mayBeSaved = work == .savingPassword && failure.maybeSaved
            empty(for: problem)
            self.work = nil
        }
    }

    /// What was wrong is taken away, so the next try starts in an empty field. The rest stays.
    private func empty(for problem: Problem) {
        switch problem {
        case .wrongCode, .tooManyTries: code = ""
        case .wrongPassword: password = ""
        default: return
        }
        cleared += 1
    }

    /// Whether to offer a password. Without an answer nobody is asked.
    private func lacksPassword(_ result: SignedIn) async -> Bool {
        guard !session.isShared else { return false }
        guard let security = try? await session.security(for: result) else { return false }
        return !security.hasPassword
    }

    /// The code for signing in, or on the forgotten password's pages the one for a new password.
    private func requestCode(again: Bool) async {
        guard work == nil else { return }
        guard Self.looksLikeEmail(address) else {
            problem = address.isEmpty ? .emailMissing : .emailRefused
            failed = nil
            cleared += 1
            return
        }
        let isForgotten = step == .forgot || step == .newPassword
        let sending: Work = isForgotten ? .sendingPasswordCode : .sendingCode
        work = sending
        problem = nil
        defer { work = nil }
        do {
            if isForgotten {
                try await session.account.sendPasswordCode(to: address, language: language)
            } else {
                try await session.account.sendCode(to: address, language: language)
            }
            step = isForgotten ? .newPassword : .code
            password = ""
            code = ""
            mayBeSaved = false
            resent = again
            cleared += 1
        } catch {
            problem = Problem(error)
            failed = sending
        }
    }

    // MARK: What was typed

    /// The digits of a code, however they were pasted, and no more than it holds.
    nonisolated static func codeDigits(_ text: String) -> String {
        String(text.filter { $0.isASCII && $0.isNumber }.prefix(codeLength))
    }

    nonisolated static func isLongEnough(_ password: String) -> Bool {
        passwordRange.contains(password.utf16.count)
    }

    /// Enough to catch a slip of the thumb. The server decides what a real address is.
    nonisolated static func looksLikeEmail(_ text: String) -> Bool {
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
        case .wait(let seconds): self = .wait(minutes: failure.minutes(from: seconds))
        case .account(.wrongPassword): self = .wrongPassword
        case .account(.wrongRecoveryCode): self = .wrongRecovery
        case .account(.tooCommon): self = .tooCommon
        case .account, .noAnswer, .signedOut, .conflict, .notFound, .moved, .refused, .booking, .unexpected:
            self = .noAnswer
        }
    }
}

extension APIFailure {
    /// What a call of the API threw, where Swift no longer knows its type.
    init(caught error: any Error) {
        self = error as? APIFailure ?? .noAnswer
    }

    /// Whole minutes to wait, rounded up, so nobody comes back too early.
    func minutes(from seconds: Int?) -> Int? {
        seconds.map { max(1, Int((Double($0) / 60).rounded(.up))) }
    }
}
