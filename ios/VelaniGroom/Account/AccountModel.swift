import Foundation
import Observation

/// The person's own account: their name, email, password and emergency code.
@MainActor
@Observable
final class AccountModel: AccountErrands {
    private(set) var security: Security?
    private(set) var failure: APIFailure?

    private(set) var name: String
    private(set) var email = ""
    private(set) var code = ""
    /// The new address has a code on its way.
    private(set) var isCodeSent = false
    private(set) var password = ""
    /// The emergency code, on screen once. It is gone when its sheet closes.
    private(set) var recoveryCode: String?
    /// The password that was just saved ended the emergency code the person had.
    private(set) var endedCode = false
    /// Whether there was a code before a new password. A lost answer leaves this open for the next try.
    @ObservationIgnored private var hadCode = false
    /// Counts the times a field was emptied for another try.
    private(set) var cleared = 0

    override init(session: Session) {
        self.name = session.person?.name ?? ""
        super.init(session: session)
    }

    #if DEBUG
    init(
        session: Session,
        security: Security?,
        failure: APIFailure? = nil,
        email: String = "",
        code: String = "",
        isCodeSent: Bool = false,
        password: String = "",
        recoveryCode: String? = nil
    ) {
        self.name = session.person?.name ?? ""
        self.security = security
        self.failure = failure
        self.email = email
        self.code = code
        self.isCodeSent = isCodeSent
        self.password = password
        self.recoveryCode = recoveryCode
        super.init(session: session)
    }
    #endif

    func load() async {
        failure = await read({ try await session.account.security() }, then: { security = $0 })
    }

    func type(name text: String) {
        guard text != name else { return }
        name = text
        forgive()
    }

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

    func type(code text: String) {
        let digits = SignInModel.codeDigits(text)
        guard digits != code else { return }
        code = digits
        if trouble?.failure != .tooManyTries { forgive() }
    }

    /// Empties the forms when one opens or closes. Nothing secret waits in memory.
    func reset() {
        name = session.person?.name ?? ""
        email = ""
        code = ""
        isCodeSent = false
        password = ""
        recoveryCode = nil
        endedCode = false
        settle()
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// A PIN opens the day. The person's name stays with their own sign-in.
    var canSaveName: Bool {
        session.person?.session.isStaff != true && trimmedName.count > 1 && trimmedName != session.person?.name
    }

    func saveName() async -> Bool {
        guard let person = session.person, canSaveName else { return false }
        let name = trimmedName
        let key = key(for: "name \(name) \(person.version)")
        let answer = await run(.savingName) {
            try await session.account.setName(name, version: person.version, idempotencyKey: key)
        }
        guard let answer else {
            // Somebody changed the account elsewhere. The next try starts from what stands there now.
            if trouble?.failure == .conflict, let person = try? await session.account.me() { session.update(person) }
            return false
        }
        session.update(answer)
        return true
    }

    var canSavePassword: Bool { SignInModel.isLongEnough(password) }

    func savePassword() async -> Bool {
        guard canSavePassword else { return false }
        endedCode = false
        let answer = await run(.savingPassword) {
            // What the account had is read first when nothing on the page said it yet.
            let before = if let security { security } else { try? await session.account.security() }
            if before?.recoveryCodeAt != nil { hadCode = true }
            return try await session.account.setPassword(password)
        }
        guard let answer else {
            // Whether it arrived shows in what the account has now.
            if mayBeDone(.savingPassword) { await load() }
            return false
        }
        security = answer
        endedCode = hadCode && answer.recoveryCodeAt == nil
        hadCode = false
        password = ""
        return true
    }

    @discardableResult
    func makeRecoveryCode() async -> Bool {
        guard let made = await run(.makingCode, { try await session.account.createRecoveryCode() }) else { return false }
        recoveryCode = made.code
        endedCode = false
        security = Security(hasPassword: security?.hasPassword ?? false, recoveryCodeAt: made.at)
        return true
    }

    var newAddress: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    var canSendEmailCode: Bool {
        SignInModel.looksLikeEmail(newAddress) && !isTheirs(newAddress)
    }

    private func isTheirs(_ address: String) -> Bool {
        address.lowercased() == session.person?.email.lowercased()
    }

    func sendEmailCode() async {
        guard canSendEmailCode else { return }
        guard await run(.sendingEmailCode, { try await session.account.sendEmailCode(to: newAddress) }) != nil else { return }
        onlyRead()
        isCodeSent = true
        code = ""
        cleared += 1
    }

    /// Back to the address, when it was not the right one.
    func useAnotherEmail() {
        guard !isBusy else { return }
        isCodeSent = false
        code = ""
        forgive()
    }

    var canChangeEmail: Bool {
        isCodeSent && code.count == SignInModel.codeLength && trouble?.failure != .tooManyTries
    }

    @discardableResult
    func changeEmail() async -> Bool {
        guard canChangeEmail else { return false }
        let isAgain = mayBeDone(.changingEmail)
        let answer = await run(.changingEmail) {
            if isAgain {
                // The code works once. If the first try arrived, the account has the new email already.
                let person = try await session.account.me()
                if person.email.lowercased() == newAddress.lowercased() { return person }
            }
            return try await session.account.changeEmail(to: newAddress, code: code)
        }
        if let answer {
            session.update(answer)
            return true
        }
        if trouble?.failure == .wrongCode || trouble?.failure == .tooManyTries {
            code = ""
            cleared += 1
        }
        return false
    }

    /// Opens a salon again that the person had closed.
    @discardableResult
    func reopen(_ businessId: String) async -> Bool {
        guard let answer = await run(.reopening, { try await session.account.reopenSalon(businessId) }) else { return false }
        session.update(answer)
        return true
    }
}

/// Where the person is signed in, and ending any of it.
@MainActor
@Observable
final class DevicesModel: AccountErrands {
    private(set) var devices: [SignedInDevice]?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    /// The device being signed out.
    private(set) var endingId: String?
    /// How many sessions the server says it ended.
    private(set) var ended: Int?

    override init(session: Session) {
        super.init(session: session)
    }

    #if DEBUG
    init(session: Session, devices: [SignedInDevice]?, failure: APIFailure? = nil, ended: Int? = nil) {
        self.devices = devices
        self.failure = failure
        self.ended = ended
        super.init(session: session)
    }
    #endif

    var others: [SignedInDevice] { (devices ?? []).filter { !$0.isCurrent } }

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        failure = await read({ try await session.account.devices() }, then: {
            devices = $0
            // What the list shows now is what happened, whatever answer was lost.
            forgive()
        })
    }

    @discardableResult
    func signOut(_ id: String) async -> Bool {
        endingId = id
        ended = nil
        guard await run(.endingOne, { try await session.account.signOutDevice(id) }) != nil else { return false }
        devices?.removeAll { $0.id == id }
        return true
    }

    @discardableResult
    func signOutOthers() async -> Bool {
        ended = nil
        guard let count = await run(.endingOthers, { try await session.account.signOutOthers() }) else { return false }
        ended = count
        devices?.removeAll { !$0.isCurrent }
        return true
    }
}

/// The four digits that open a shared phone.
enum PIN {
    static let length = 4

    static func digits(_ text: String) -> String {
        String(text.filter { $0.isASCII && $0.isNumber }.prefix(length))
    }

    /// Four of the same, or four in a row up or down. The server refuses them too.
    static func isEasy(_ pin: String) -> Bool {
        let digits = pin.compactMap(\.wholeNumberValue)
        guard digits.count == length else { return false }
        let steps = zip(digits.dropFirst(), digits).map { $0 - $1 }
        return steps.allSatisfy { $0 == steps[0] } && abs(steps[0]) <= 1
    }
}

/// The person's own PIN in one salon.
@MainActor
@Observable
final class PinModel: AccountErrands {
    private(set) var hasPin: Bool?
    private(set) var failure: APIFailure?
    private(set) var pin = ""

    @ObservationIgnored let businessId: String

    init(session: Session, businessId: String, hasPin: Bool? = nil, pin: String = "", failure: APIFailure? = nil) {
        self.businessId = businessId
        self.hasPin = hasPin
        self.pin = pin
        self.failure = failure
        super.init(session: session)
    }

    func load() async {
        failure = await read({ try await session.account.hasPin(at: businessId) }, then: { hasPin = $0 })
    }

    func type(_ text: String) {
        let digits = PIN.digits(text)
        guard digits != pin else { return }
        pin = digits
        forgive()
    }

    var isEasy: Bool { PIN.isEasy(pin) }

    var canSave: Bool { pin.count == PIN.length && !isEasy }

    @discardableResult
    func save() async -> Bool {
        guard canSave else { return false }
        guard await run(.savingPin, { try await session.account.setPin(pin, at: businessId) }) != nil else { return false }
        hasPin = true
        return true
    }

    func reset() {
        pin = ""
        settle()
    }
}

/// The devices a salon shares among its staff, and making this phone one of them.
@MainActor
@Observable
final class SharingModel: AccountErrands {
    private(set) var devices: [SharedDevice]?
    private(set) var failure: APIFailure?
    private(set) var name: String
    private(set) var removingId: String?
    /// The owner's own PIN, made in the same step when they have none: without it they could not get back in here.
    let pin: PinModel

    @ObservationIgnored let salon: Membership
    @ObservationIgnored private let deviceId = freshId()

    init(
        session: Session,
        salon: Membership,
        devices: [SharedDevice]? = nil,
        failure: APIFailure? = nil,
        name: String = "",
        pin: PinModel? = nil
    ) {
        self.salon = salon
        self.devices = devices
        self.failure = failure
        self.name = name
        self.pin = pin ?? PinModel(session: session, businessId: salon.businessId)
        super.init(session: session)
    }

    func load() async {
        async let ownPin: Void = pin.load()
        failure = await read({ try await session.account.sharedDevices(of: salon.businessId) }, then: {
            devices = $0
            forgive()
        })
        await ownPin
    }

    func type(name text: String) {
        guard text != name else { return }
        name = text
        forgive()
    }

    var needsPin: Bool { pin.hasPin == false }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var canShare: Bool { !trimmedName.isEmpty && (!needsPin || pin.canSave) }

    /// Shares this phone and leaves it with the names on it. Nobody's own account stays signed in here.
    func share() async {
        guard canShare else { return }
        let account = session.account
        let token = await run(.sharing) {
            if needsPin { try await account.setPin(pin.pin, at: salon.businessId) }
            return try await account.shareThisDevice(with: salon.businessId, id: deviceId, name: trimmedName)
        }
        if let token { await session.becameShared(opensWith: token) }
    }

    @discardableResult
    func remove(_ id: String) async -> Bool {
        removingId = id
        let businessId = salon.businessId
        guard await run(.removing, { try await session.account.removeSharedDevice(id, of: businessId) }) != nil else { return false }
        devices?.removeAll { $0.id == id }
        return true
    }
}
