#if DEBUG
import Foundation

/// What the made-up server knows about how the person gets in, and about the salon's shared devices.
struct AccessScript: Sendable {
    var password: String?
    var recoveryCode: String?
    var recoveryCodeAt: Date?
    var devices: [SignedInDevice] = []
    var sharedDevices: [SharedDevice] = []
    var sharedPlace: SharedPlace?
    /// By member. The person's own is under their member id.
    var pins: [String: String] = [:]
    /// Whoever a PIN opens, by member. Everyone else is the signed-in person.
    var staff: [String: Person] = [:]
    var deletion: [DeletionSalon] = []
    var closure = ClosurePreview(openAppointments: 0, nextDay: nil, owedCents: 0, clients: 0, pets: 0, otherMembers: 0)

    /// Setting, changing or resetting the password ends the emergency code.
    fileprivate mutating func endCode() {
        recoveryCode = nil
        recoveryCodeAt = nil
    }

    /// Coming back into the account, with a new password or the emergency code, removes the person's PINs in every salon.
    fileprivate mutating func endPins(of person: Person) {
        let mine = Set(person.salons.map(\.memberId))
        pins = pins.filter { !mine.contains($0.key) }
        guard var place = sharedPlace else { return }
        for index in place.staff.indices where mine.contains(place.staff[index].memberId) {
            place.staff[index].hasPin = false
        }
        sharedPlace = place
    }
}

/// An account that answers from a script instead of the server. Tests and the
/// debug scenes use it; a release build does not contain it.
final class ScriptedAccount: AccountAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case sendCode, signIn, signInWithPassword, sendPasswordCode, resetPassword, signInWithRecoveryCode, signInWithPin
        case me, setName, accept, decline, createSalon, signOut
        case security, sendIdentityCode, confirmIdentity, setPassword, createRecoveryCode, sendEmailCode, changeEmail
        case devices, signOutDevice, signOutOthers
        case sharedDevices, shareThisDevice, removeSharedDevice, sharedPlace, hasPin, setPin
        case deletionPreview, closurePreview, closeSalon, leaveSalon, reopenSalon, deleteAccount
    }

    /// One call and what it was given, for tests that look at more than its name.
    struct Given: Equatable, Sendable {
        let call: Call
        let values: [String]
    }

    static let moment = Date(timeIntervalSince1970: 1_798_117_200)

    private struct State {
        var person: Person
        var script: AccessScript
        var failures: [Call: APIFailure] = [:]
        var lost: Set<Call> = []
        var given: [Given] = []
        var drafts: [SalonDraft] = []
        var asksIdentity = false
        var isGone = false
        var isHeld = false
        var waiting: [CheckedContinuation<Void, Never>] = []
    }

    private let lock = NSLock()
    private var state: State

    init(person: Person, script: AccessScript = AccessScript()) {
        self.state = State(person: person, script: script)
    }

    var person: Person { lock.withLock { state.person } }
    var calls: [Call] { lock.withLock { state.given.map(\.call) } }
    var given: [Given] { lock.withLock { state.given } }
    var sentDrafts: [SalonDraft] { lock.withLock { state.drafts } }

    var script: AccessScript {
        get { lock.withLock { state.script } }
        set { lock.withLock { state.script = newValue } }
    }

    /// While true, a sensitive change is refused until the person confirms it is them.
    var asksIdentity: Bool {
        get { lock.withLock { state.asksIdentity } }
        set { lock.withLock { state.asksIdentity = newValue } }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { state.failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { state.failures[call] = nil }
    }

    /// The next call of this kind does its work, and its answer never arrives.
    func loseAnswer(_ call: Call) {
        _ = lock.withLock { state.lost.insert(call) }
    }

    /// Keeps every answer back until `release`.
    func hold() {
        lock.withLock { state.isHeld = true }
    }

    func release() {
        let waiting = lock.withLock {
            state.isHeld = false
            defer { state.waiting = [] }
            return state.waiting
        }
        for one in waiting { one.resume() }
    }

    func set(_ person: Person) {
        lock.withLock { state.person = person }
    }

    private func waitIfHeld() async {
        await withCheckedContinuation { (one: CheckedContinuation<Void, Never>) in
            let goesOn = lock.withLock {
                guard state.isHeld else { return true }
                state.waiting.append(one)
                return false
            }
            if goesOn { one.resume() }
        }
    }

    private func run<Value: Sendable>(
        _ call: Call,
        _ values: [String] = [],
        needsProof: Bool = false,
        _ change: (inout State) throws(APIFailure) -> Value
    ) async throws(APIFailure) -> Value {
        lock.withLock { state.given.append(Given(call: call, values: values)) }
        await waitIfHeld()
        let result: Result<Value, APIFailure> = lock.withLock {
            if let failure = state.failures[call] { return .failure(failure) }
            if needsProof, state.asksIdentity, !state.isGone { return .failure(.account(.identityNeeded)) }
            do {
                let answer = try change(&state)
                return state.lost.remove(call) == nil ? .success(answer) : .failure(.noAnswer)
            } catch {
                return .failure(APIFailure(caught: error))
            }
        }
        return try result.get()
    }

    // MARK: Signing in

    private static func entered(_ person: Person) -> SignedIn {
        SignedIn(token: "scripted-token", person: person)
    }

    func sendCode(to email: String, language: AppLanguage) async throws(APIFailure) {
        try await run(.sendCode, [email]) { _ in }
    }

    func signIn(email: String, code: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        try await run(.signIn, [email, code, "\(stays)"]) { Self.entered($0.person) }
    }

    func signIn(email: String, password: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        try await run(.signInWithPassword, [email, password, "\(stays)"]) { (state) throws(APIFailure) in
            guard state.script.password == password else { throw .account(.wrongPassword) }
            return Self.entered(state.person)
        }
    }

    func sendPasswordCode(to email: String, language: AppLanguage) async throws(APIFailure) {
        try await run(.sendPasswordCode, [email]) { _ in }
    }

    func resetPassword(email: String, code: String, to password: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        try await run(.resetPassword, [email, code, password, "\(stays)"]) {
            $0.script.endCode()
            $0.script.endPins(of: $0.person)
            $0.script.password = password
            return Self.entered($0.person)
        }
    }

    func signIn(email: String, recoveryCode: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        try await run(.signInWithRecoveryCode, [email, recoveryCode, "\(stays)"]) {
            $0.script.recoveryCode = nil
            $0.script.recoveryCodeAt = nil
            $0.script.endPins(of: $0.person)
            return Self.entered($0.person)
        }
    }

    func signIn(memberId: String, pin: String) async throws(APIFailure) -> SignedIn {
        try await run(.signInWithPin, [memberId, pin]) { (state) throws(APIFailure) in
            guard state.script.pins[memberId] == pin else { throw .account(.wrongPin) }
            var person = state.script.staff[memberId] ?? state.person
            person.session = OpenSession(id: "staff-\(memberId)", isStaff: true, businessId: state.script.sharedPlace?.businessId)
            state.person = person
            return SignedIn(token: "staff-token", person: person)
        }
    }

    func me() async throws(APIFailure) -> Person {
        try await run(.me) { $0.person }
    }

    func setName(_ name: String, version: Int, idempotencyKey: String) async throws(APIFailure) -> Person {
        try await run(.setName, [name, "\(version)", idempotencyKey]) {
            $0.person.name = name
            $0.person.version += 1
            return $0.person
        }
    }

    // MARK: Salons

    func accept(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        try await run(.accept, [businessId]) { state in
            if let index = state.person.invitations.firstIndex(where: { $0.businessId == businessId }) {
                let invitation = state.person.invitations.remove(at: index)
                state.person.salons.append(Membership(
                    businessId: invitation.businessId,
                    businessName: invitation.businessName,
                    memberId: "scripted-member",
                    roles: invitation.roles
                ))
            }
            return state.person
        }
    }

    func decline(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        try await run(.decline, [businessId]) {
            $0.person.invitations.removeAll { $0.businessId == businessId }
            return $0.person
        }
    }

    func createSalon(_ draft: SalonDraft) async throws(APIFailure) {
        // The draft is recorded even when the answer is scripted to fail, the
        // way a real request can reach the server and lose its answer.
        lock.withLock { state.drafts.append(draft) }
        try await run(.createSalon) {
            $0.person.salons.append(Membership(
                businessId: draft.id,
                businessName: draft.name,
                memberId: draft.memberId,
                roles: Roles(owner: true)
            ))
        }
    }

    func signOut(token: String) async throws(APIFailure) {
        try await run(.signOut, [token]) { _ in }
    }

    // MARK: The person's own access

    private static func secured(_ script: AccessScript) -> Security {
        Security(hasPassword: script.password != nil, recoveryCodeAt: script.recoveryCodeAt)
    }

    func security() async throws(APIFailure) -> Security {
        try await run(.security) { Self.secured($0.script) }
    }

    func sendIdentityCode() async throws(APIFailure) {
        try await run(.sendIdentityCode) { _ in }
    }

    func confirmIdentity(_ proof: IdentityProof) async throws(APIFailure) {
        try await run(.confirmIdentity) { (state) throws(APIFailure) in
            if case .password(let password) = proof, password != state.script.password { throw .account(.wrongPassword) }
            state.asksIdentity = false
        }
    }

    func setPassword(_ password: String) async throws(APIFailure) -> Security {
        try await run(.setPassword, [password], needsProof: true) {
            if $0.script.password != password { $0.script.endCode() }
            $0.script.password = password
            return Self.secured($0.script)
        }
    }

    func createRecoveryCode() async throws(APIFailure) -> NewRecoveryCode {
        try await run(.createRecoveryCode, needsProof: true) {
            let at = $0.script.recoveryCodeAt ?? Self.moment
            $0.script.recoveryCode = "K7QM2-9XTRB-4HWDN-P6VCA"
            $0.script.recoveryCodeAt = at
            return NewRecoveryCode(code: "K7QM2-9XTRB-4HWDN-P6VCA", at: at)
        }
    }

    func sendEmailCode(to email: String) async throws(APIFailure) {
        try await run(.sendEmailCode, [email], needsProof: true) { _ in }
    }

    func changeEmail(to email: String, code: String) async throws(APIFailure) -> Person {
        try await run(.changeEmail, [email, code], needsProof: true) {
            $0.person.email = email
            $0.person.version += 1
            return $0.person
        }
    }

    func devices() async throws(APIFailure) -> [SignedInDevice] {
        try await run(.devices) { $0.script.devices }
    }

    func signOutDevice(_ id: String) async throws(APIFailure) {
        try await run(.signOutDevice, [id]) { $0.script.devices.removeAll { $0.id == id } }
    }

    func signOutOthers() async throws(APIFailure) -> Int {
        try await run(.signOutOthers) {
            let all = $0.script.devices.count
            $0.script.devices.removeAll { !$0.isCurrent }
            return all - $0.script.devices.count
        }
    }

    // MARK: Shared devices

    func sharedDevices(of businessId: String) async throws(APIFailure) -> [SharedDevice] {
        try await run(.sharedDevices, [businessId]) { $0.script.sharedDevices }
    }

    func shareThisDevice(with businessId: String, id: String, name: String) async throws(APIFailure) -> String {
        try await run(.shareThisDevice, [businessId, id, name], needsProof: true) {
            $0.script.sharedDevices.removeAll { $0.id == id }
            $0.script.sharedDevices.append(SharedDevice(
                id: id,
                name: name,
                authorizedBy: $0.person.name,
                authorizedAt: Self.moment
            ))
            return "scripted-device"
        }
    }

    func removeSharedDevice(_ id: String, of businessId: String) async throws(APIFailure) {
        try await run(.removeSharedDevice, [id]) { $0.script.sharedDevices.removeAll { $0.id == id } }
    }

    func sharedPlace() async throws(APIFailure) -> SharedPlace {
        try await run(.sharedPlace) { (state) throws(APIFailure) in
            guard let place = state.script.sharedPlace else { throw .account(.deviceNotShared) }
            return place
        }
    }

    private static func member(of person: Person, in businessId: String) -> String {
        person.salons.first { $0.businessId == businessId }?.memberId ?? ""
    }

    func hasPin(at businessId: String) async throws(APIFailure) -> Bool {
        try await run(.hasPin) { $0.script.pins[Self.member(of: $0.person, in: businessId)] != nil }
    }

    func setPin(_ pin: String, at businessId: String) async throws(APIFailure) {
        try await run(.setPin, [pin], needsProof: true) {
            $0.script.pins[Self.member(of: $0.person, in: businessId)] = pin
        }
    }

    // MARK: Leaving

    func deletionPreview() async throws(APIFailure) -> [DeletionSalon] {
        try await run(.deletionPreview) { state in
            state.script.deletion.filter { one in state.person.salons.contains { $0.businessId == one.businessId } }
        }
    }

    func closurePreview(of businessId: String) async throws(APIFailure) -> ClosurePreview {
        try await run(.closurePreview, [businessId]) { $0.script.closure }
    }

    func closeSalon(_ businessId: String, name: String, idempotencyKey: String) async throws(APIFailure) -> Date {
        try await run(.closeSalon, [businessId, name, idempotencyKey], needsProof: true) { state in
            let erasedAfter = Self.moment.addingTimeInterval(30 * 24 * 60 * 60)
            if let index = state.person.salons.firstIndex(where: { $0.businessId == businessId }) {
                let salon = state.person.salons.remove(at: index)
                state.person.closedSalons.append(ClosedSalon(
                    businessId: businessId,
                    businessName: salon.businessName,
                    erasedAfter: erasedAfter
                ))
            }
            return erasedAfter
        }
    }

    func leaveSalon(_ businessId: String) async throws(APIFailure) -> Person {
        try await run(.leaveSalon, [businessId], needsProof: true) {
            $0.person.salons.removeAll { $0.businessId == businessId }
            return $0.person
        }
    }

    func reopenSalon(_ businessId: String) async throws(APIFailure) -> Person {
        try await run(.reopenSalon, [businessId], needsProof: true) { (state) throws(APIFailure) in
            guard let index = state.person.closedSalons.firstIndex(where: { $0.businessId == businessId }) else { throw .notFound }
            let closed = state.person.closedSalons.remove(at: index)
            state.person.salons.append(Membership(
                businessId: businessId,
                businessName: closed.businessName,
                memberId: "scripted-member",
                roles: Roles(owner: true)
            ))
            return state.person
        }
    }

    func deleteAccount(idempotencyKey: String) async throws(APIFailure) {
        // The same try again, after the account is gone, is told it worked.
        try await run(.deleteAccount, [idempotencyKey], needsProof: true) { $0.isGone = true }
    }
}
#endif
