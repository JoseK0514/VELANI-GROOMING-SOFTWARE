import Foundation
import Observation

/// Everything a person can change about their account, their devices and leaving.
enum AccountWork: Hashable, Sendable {
    case savingName, savingPassword, makingCode, sendingEmailCode, changingEmail, reopening
    case endingOne, endingOthers
    case savingPin
    case sharing, removing
    case readingPeople, makingOwner, readingClosure, closing, leaving, deleting

    var isReading: Bool { self == .readingPeople || self == .readingClosure }
}

/// A change to the account that did not go through.
struct AccountTrouble: Equatable, Sendable {
    let work: AccountWork
    let failure: APIFailure
}

/// The person closed "Confirm it's you" without confirming. Nothing was sent, and nothing went wrong.
private struct NotConfirmed: Error {}

/// "Confirm it's you", for the changes the server makes only for somebody who
/// just proved who they are. It runs the change, asks when the server wants a
/// proof, and then runs the same change again with what was typed.
@MainActor
@Observable
final class IdentityGate {
    enum Way: Equatable, Sendable {
        case password
        case code
    }

    enum Work: Equatable, Sendable {
        case sendingCode
        case checking
    }

    private(set) var isOpen = false
    private(set) var way = Way.password
    private(set) var hasPassword = false
    private(set) var password = ""
    private(set) var code = ""
    /// Whether a code is on its way, so there is something to type.
    private(set) var isSent = false
    private(set) var work: Work?
    private(set) var problem: SignInModel.Problem?
    private(set) var failed: Work?
    /// Counts the times a field was emptied for another try.
    private(set) var cleared = 0

    @ObservationIgnored private let session: Session
    @ObservationIgnored private var answer: CheckedContinuation<Bool, Never>?

    init(session: Session) {
        self.session = session
    }

    var address: String { session.person?.email ?? "" }

    #if DEBUG
    /// For scenes: the question as it stands with this much answered.
    func pose(
        _ way: Way,
        hasPassword: Bool = true,
        code: String = "",
        isSent: Bool = false,
        problem: SignInModel.Problem? = nil,
        failed: Work? = nil
    ) {
        isOpen = true
        self.way = way
        self.hasPassword = hasPassword
        self.code = code
        self.isSent = isSent
        self.problem = problem
        self.failed = failed
    }
    #endif

    func run<Answer>(_ change: @MainActor () async throws -> Answer) async throws -> Answer {
        while true {
            do {
                return try await change()
            } catch {
                guard error as? APIFailure == .account(.identityNeeded) else { throw error }
            }
            guard await ask() else { throw NotConfirmed() }
        }
    }

    private func ask() async -> Bool {
        // Without an answer the code still works: everybody has an email.
        hasPassword = (try? await session.account.security())?.hasPassword ?? false
        way = hasPassword ? .password : .code
        password = ""
        code = ""
        isSent = false
        problem = nil
        isOpen = true
        return await withCheckedContinuation { answer = $0 }
    }

    var canAct: Bool {
        guard work == nil else { return false }
        if way == .password { return !password.isEmpty }
        return !isSent || (code.count == SignInModel.codeLength && problem != .tooManyTries)
    }

    func type(password text: String) {
        guard text != password else { return }
        password = text
        problem = nil
    }

    func type(code text: String) {
        let digits = SignInModel.codeDigits(text)
        guard digits != code else { return }
        code = digits
        if problem != .tooManyTries { problem = nil }
    }

    func turn(to way: Way) {
        guard work == nil else { return }
        self.way = way
        password = ""
        code = ""
        isSent = false
        problem = nil
    }

    /// The sheet's one main button: sends the code, or checks what was typed.
    func act() async {
        if way == .code, !isSent { await sendCode() } else { await confirm() }
    }

    func sendCode() async {
        guard work == nil else { return }
        await doing(.sendingCode) {
            try await session.account.sendIdentityCode()
            isSent = true
            code = ""
            cleared += 1
        }
    }

    private func confirm() async {
        guard canAct else { return }
        let proof = way == .password ? IdentityProof.password(password) : .code(code)
        if await doing(.checking, { try await session.account.confirmIdentity(proof) }) { close(isConfirmed: true) }
    }

    @discardableResult
    private func doing(_ work: Work, _ ask: @MainActor () async throws -> Void) async -> Bool {
        self.work = work
        problem = nil
        defer { self.work = nil }
        do {
            try await ask()
            return true
        } catch {
            let failure = APIFailure(caught: error)
            if failure == .signedOut {
                close(isConfirmed: false)
                session.expire()
                return false
            }
            let problem = SignInModel.Problem(failure)
            self.problem = problem
            failed = work
            if problem == .wrongPassword { password = "" }
            if problem == .wrongCode || problem == .tooManyTries { code = "" }
            cleared += 1
            return false
        }
    }

    func cancel() {
        if work == nil { close(isConfirmed: false) }
    }

    private func close(isConfirmed: Bool) {
        isOpen = false
        password = ""
        code = ""
        let answer = answer
        self.answer = nil
        answer?.resume(returning: isConfirmed)
    }
}

/// One change to the account at a time: what is on its way, what went wrong and
/// what was saved. Nothing says it is saved before the server does.
@MainActor
@Observable
class AccountErrands {
    fileprivate(set) var trouble: AccountTrouble?
    fileprivate(set) var saved: AccountWork?
    let gate: IdentityGate
    private var running: AccountWork?

    @ObservationIgnored let session: Session
    @ObservationIgnored private var attempts: [String: String] = [:]

    init(session: Session) {
        self.session = session
        self.gate = IdentityGate(session: session)
    }

    /// What is on its way to the server. Nothing is while the person is asked who they are.
    var working: AccountWork? { gate.isOpen ? nil : running }

    var isBusy: Bool { running != nil }

    #if DEBUG
    /// For scenes.
    func pose(working: AccountWork? = nil, trouble: AccountTrouble? = nil, saved: AccountWork? = nil) {
        running = working
        self.trouble = trouble
        self.saved = saved
    }
    #endif

    /// Forgets what went wrong and what was saved, when its sheet closes.
    func settle() {
        trouble = nil
        saved = nil
    }

    /// Takes the words of the last try away, because the person is changing what they typed.
    func forgive() {
        if trouble != nil { trouble = nil }
    }

    /// Something was read, not saved.
    func onlyRead() {
        saved = nil
    }

    /// What went wrong stays on the page after the list under it was read again.
    func keep(_ trouble: AccountTrouble) {
        if self.trouble == nil { self.trouble = trouble }
    }

    /// The same change sent again after a lost answer is the same try, so the server applies it once.
    func key(for change: String) -> String {
        if let key = attempts[change] { return key }
        let key = freshId()
        attempts[change] = key
        return key
    }

    /// Whether the last try of this work may have arrived without its answer.
    func mayBeDone(_ work: AccountWork) -> Bool {
        trouble?.work == work && trouble?.failure.maybeSaved == true
    }

    func run<Answer>(_ work: AccountWork, _ change: @MainActor () async throws -> Answer) async -> Answer? {
        // A second tap while the first is on its way does nothing.
        guard running == nil else { return nil }
        running = work
        trouble = nil
        saved = nil
        defer { running = nil }
        do {
            let answer = try await gate.run(change)
            attempts = [:]
            saved = work
            return answer
        } catch is NotConfirmed {
            return nil
        } catch {
            let failure = APIFailure(caught: error)
            if failure == .signedOut {
                session.expire()
            } else {
                trouble = AccountTrouble(work: work, failure: failure)
                if !failure.maybeSaved { attempts = [:] }
            }
            return nil
        }
    }

    /// Reads something for a page. Answers with why it could not, or nil.
    func read<Answer>(_ ask: @MainActor () async throws -> Answer, then keep: (Answer) -> Void) async -> APIFailure? {
        do {
            keep(try await ask())
            return nil
        } catch {
            let failure = APIFailure(caught: error)
            if failure == .signedOut { session.expire() }
            return failure
        }
    }
}
