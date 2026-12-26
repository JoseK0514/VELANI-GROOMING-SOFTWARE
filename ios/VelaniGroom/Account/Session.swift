import Foundation
import Observation

/// Who is signed in on this phone, and which salon they are working in.
@MainActor
@Observable
final class Session {
    enum Phase: Equatable {
        /// The app is asking the server who is here.
        case starting
        /// The server could not be asked. `isLeaving` is true when whoever was here has left.
        case unreachable(APIFailure, isLeaving: Bool = false)
        case signedOut
        /// A device the staff share, with nobody in it.
        case choosing(SharedPlace)
        case signedIn(Person)
        /// The account was deleted from this phone just now.
        case goodbye
    }

    /// What a signed-in person sees first.
    enum Place: Equatable {
        case arrival(Arrival)
        /// A salon invited this email. The person answers before anything else.
        case invitation(Invitation)
        case noSalon
        /// The person works in several salons and has not picked one on this phone.
        case chooseSalon([Membership])
        case salon(Membership)
    }

    /// What a person sees once, right after they came in.
    enum Arrival: Equatable, Sendable {
        case offerPassword
        case passwordChanged
        case recovered
        case makePin
    }

    /// How the last person left, when that is not the whole story yet.
    enum Note: Equatable, Sendable {
        /// The phone is signed out and the server does not know it yet.
        case notTold
        /// An owner took this phone off the list of shared devices.
        case notShared
    }

    private(set) var phase: Phase
    /// The invitation the person turned down in this session, for the words on the next screen.
    private(set) var declined: Invitation?
    private(set) var note: Note?
    /// Whether the owner of this phone wants it to ask who holds it before PomBop opens.
    private(set) var hasLock: Bool
    /// The salon that closed while the person was in it.
    private(set) var closedName: String?
    /// Whether staff share this phone.
    private(set) var isShared: Bool
    private var chosenSalonId: String?
    private var arrival: Arrival?
    /// The salon whose shared phone sent the person to sign in with their email, to make a PIN.
    private var pinSalonId: String?
    /// Coming back into the account ended the PIN they had here. Only a shared phone knows that there was one.
    private(set) var lostPin = false
    /// The names this phone showed before somebody went to sign in with their email.
    private var names: SharedPlace?

    @ObservationIgnored let account: any AccountAPI
    /// The salon's day. Sign-in does not need it, so a test may leave it out.
    @ObservationIgnored let salon: any SalonAPI
    /// Payments, clients, booking and setup.
    @ObservationIgnored let desk: Desk
    @ObservationIgnored let defaults: UserDefaults
    @ObservationIgnored private let tokens: any TokenStore
    /// Sessions that ended here and the server was not told about yet, one a line.
    @ObservationIgnored private let leaving: any TokenStore
    /// What opens the list of names on a shared phone.
    @ObservationIgnored private let device: any TokenStore
    /// Whether the lock is on. It lives beside the sign-in it guards, so what outlives the one outlives the other:
    /// iOS keeps the Keychain when the app is deleted and installed again, and nothing of its settings.
    @ObservationIgnored private let lock: any TokenStore
    @ObservationIgnored private let requests: Requests
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var telling: Task<APIFailure?, Never>?
    @ObservationIgnored private var lastTouch: Date?

    private static let chosenSalonKey = "chosenSalonId"
    private static let touchedKey = "device.touchedAt"
    private static func offeredKey(_ personId: String) -> String { "device.passwordOffered.\(personId)" }

    /// A shared phone goes back to the names after this long without a touch.
    static let idleTime: TimeInterval = 5 * 60

    init(
        account: any AccountAPI,
        salon: any SalonAPI = NoSalon(),
        desk: Desk = Desk(),
        tokens: any TokenStore,
        leaving: any TokenStore = MemoryTokenStore(),
        device: any TokenStore = MemoryTokenStore(),
        lock: any TokenStore = MemoryTokenStore(),
        requests: Requests = Requests(),
        defaults: UserDefaults = .standard,
        phase: Phase = .starting,
        note: Note? = nil,
        now: @escaping () -> Date = Date.init
    ) {
        self.account = account
        self.salon = salon
        self.desk = desk
        self.tokens = tokens
        self.leaving = leaving
        self.device = device
        self.lock = lock
        self.requests = requests
        self.defaults = defaults
        self.phase = phase
        self.note = note
        self.now = now
        self.isShared = device.read() != nil
        self.hasLock = lock.read() != nil
        self.chosenSalonId = defaults.string(forKey: Self.chosenSalonKey)
        requests.whenSalonCloses { [weak self] in
            Task { @MainActor in await self?.salonClosed() }
        }
    }

    var person: Person? {
        if case .signedIn(let person) = phase { person } else { nil }
    }

    /// Raised each time somebody leaves. Work that takes a while and finds another number stops: it was started by somebody else.
    var turn: Int { requests.person }

    /// Whether whoever signs in now came to make a PIN.
    var hasPinToMake: Bool { pinSalonId != nil }

    /// Where the person is about to make their PIN.
    var pinSalon: Membership? {
        person?.salons.first { $0.businessId == pinSalonId }
    }

    var place: Place? {
        guard let person else { return nil }
        if person.session.isStaff {
            // A PIN opens one salon, whatever else the person belongs to.
            return person.salons.first { $0.businessId == person.session.businessId }.map(Place.salon) ?? .noSalon
        }
        if let arrival, arrival != .offerPassword { return .arrival(arrival) }
        if let invitation = person.invitations.first { return .invitation(invitation) }
        if person.salons.isEmpty { return .noSalon }
        // A password is offered once the person has somewhere to be, not before.
        if let arrival { return .arrival(arrival) }
        if person.salons.count == 1 { return .salon(person.salons[0]) }
        if let chosen = person.salons.first(where: { $0.businessId == chosenSalonId }) { return .salon(chosen) }
        return .chooseSalon(person.salons)
    }

    /// Runs when the app opens, and again when the person asks to try again.
    func start() async {
        switch phase {
        case .starting, .unreachable: break
        case .signedOut, .choosing, .signedIn, .goodbye: return
        }
        guard tokens.read() != nil else {
            phase = isShared ? .starting : .signedOut
            // The server hears first about whoever left without a connection.
            let isUntold = await tellServer() != nil
            if isShared {
                await showNames()
            } else if isUntold, phase == .signedOut {
                note = .notTold
            }
            return
        }
        phase = .starting
        do {
            let person = try await account.me()
            phase = .signedIn(person)
            // A shared phone that slept, or an app that was closed, was left all the same.
            if isShared, isLeftAlone { await switchPerson() }
        } catch {
            if error == .signedOut {
                letGo()
            } else {
                phase = .unreachable(error)
            }
        }
    }

    /// What somebody who is about to come in has set up. Their token is not on this phone yet.
    func security(for result: SignedIn) async throws -> Security {
        try await Backend.$givenToken.withValue(result.token) { try await account.security() }
    }

    func signedIn(_ result: SignedIn, arrival: Arrival? = nil) {
        tokens.save(result.token)
        declined = nil
        note = nil
        closedName = nil
        let isOld = arrival == .offerPassword && (isShared || defaults.bool(forKey: Self.offeredKey(result.person.id)))
        self.arrival = isOld ? nil : arrival
        let cameBack = arrival == .passwordChanged || arrival == .recovered
        lostPin = cameBack && (names?.staff ?? []).contains { one in
            one.hasPin && result.person.salons.contains { $0.memberId == one.memberId }
        }
        names = nil
        if isShared { touched() }
        phase = .signedIn(result.person)
        if self.arrival == nil, pinSalon != nil { self.arrival = .makePin }
    }

    /// The person has seen what there was to see on the way in.
    func arrived() {
        if arrival == .offerPassword, let person { defaults.set(true, forKey: Self.offeredKey(person.id)) }
        arrival = arrival != .makePin && pinSalon != nil ? .makePin : nil
        if arrival == nil { pinSalonId = nil }
        lostPin = false
    }

    /// Takes the person as the server last described them. An answer about somebody who left is let go.
    func update(_ person: Person) {
        guard case .signedIn(let current) = phase, current.id == person.id else { return }
        phase = .signedIn(person)
    }

    func noteDeclined(_ invitation: Invitation) {
        declined = invitation
    }

    func choose(_ salon: Membership) {
        chosenSalonId = salon.businessId
        closedName = nil
        defaults.set(salon.businessId, forKey: Self.chosenSalonKey)
    }

    /// Goes back to the list of salons.
    func leaveSalon() {
        chosenSalonId = nil
        defaults.removeObject(forKey: Self.chosenSalonKey)
    }

    /// The server says the salon in use is closed. What the person has now is read again.
    func salonClosed() async {
        guard case .salon(let salon)? = place else { return }
        do {
            let person = try await account.me()
            guard !person.salons.contains(where: { $0.businessId == salon.businessId }) else { return }
            if person.session.isStaff { return await switchPerson() }
            closedName = salon.businessName
            update(person)
        } catch {
            if error == .signedOut { expire() }
        }
    }

    /// Keeps the choice on this phone for as long as the person is signed in.
    func setLock(_ on: Bool) {
        hasLock = on && !isShared
        if hasLock { lock.save("on") } else { lock.delete() }
    }

    // MARK: Leaving

    /// Signs out of this phone. What was on the screen is gone at once, and the
    /// token with it. If the server cannot be told, the page says so, and it is
    /// told as soon as there is a connection.
    func signOut() async {
        if isShared { return await switchPerson() }
        clear(to: .signedOut)
        if await tellServer() != nil, phase == .signedOut { note = .notTold }
    }

    /// Takes a shared phone from one person to the next. The first person's
    /// clients, drafts and pages are gone before the names show, and their
    /// session ends on the server.
    func switchPerson() async {
        guard case .signedIn = phase else { return }
        clear(to: .starting)
        _ = await tellServer()
        await showNames()
    }

    /// The server no longer accepts the token.
    func expire() {
        guard case .signedIn = phase else { return }
        letGo()
    }

    private func letGo() {
        clear(to: isShared ? .starting : .signedOut, tellsServer: false)
        if isShared { Task { await showNames() } }
    }

    /// The account is gone on the server, and so is everything of it here.
    func accountDeleted() {
        clear(to: .goodbye, tellsServer: false)
    }

    /// From the last page of a deleted account back to the start.
    func sayGoodbye() {
        phase = .signedOut
    }

    /// Reads the names of a shared phone again, such as when one was locked for a while.
    func readNames() async {
        await showNames(showsTrouble: false)
    }

    /// From now on this phone shows the staff's names. Whoever shared it is signed out of it first.
    func becameShared(opensWith deviceToken: String) async {
        device.save(deviceToken)
        isShared = true
        await switchPerson()
    }

    /// The person signs in here with their email, to make a PIN or to manage the salon.
    func openSignIn(toMakePin: Bool) {
        guard case .choosing(let place) = phase else { return }
        pinSalonId = toMakePin ? place.businessId : nil
        names = place
        phase = .signedOut
    }

    /// From what a PIN may not do to the sign-in that may. The PIN's session ends first, as when anybody leaves.
    func signInWithOwnEmail() async {
        await switchPerson()
        openSignIn(toMakePin: false)
    }

    /// Back from the sign-in page to the names.
    func closeSignIn() async {
        guard phase == .signedOut, isShared else { return }
        phase = .starting
        pinSalonId = nil
        await showNames()
    }

    /// Goes from the person's own sign-in to the one their PIN opens, which is the only one a shared phone keeps.
    func enterWithPin(memberId: String, pin: String) async {
        clear(to: .starting)
        _ = await tellServer()
        do {
            signedIn(try await account.signIn(memberId: memberId, pin: pin))
        } catch {
            await showNames()
        }
    }

    /// The connection is back: the server hears about whoever left without one.
    func settleLeaving() async {
        guard leaving.read() != nil, await tellServer() == nil, note == .notTold else { return }
        note = nil
    }

    // MARK: A shared phone left alone

    func touched() {
        let time = now()
        // One note every few seconds is enough, and a finger moves many times a second.
        if let lastTouch, time.timeIntervalSince(lastTouch) < 5, time >= lastTouch { return }
        lastTouch = time
        defaults.set(time.timeIntervalSince1970, forKey: Self.touchedKey)
    }

    /// Whether nobody has touched this phone for five minutes.
    var isLeftAlone: Bool {
        let last = defaults.double(forKey: Self.touchedKey)
        return now().timeIntervalSince1970 - last >= Self.idleTime
    }

    /// Ends on the server what ended here. Nil once it knows, or the reason it does not.
    private func tellServer() async -> APIFailure? {
        if let telling { return await telling.value }
        let task = Task { () -> APIFailure? in
            while let token = leaving.read()?.split(separator: "\n").first.map(String.init) {
                do {
                    try await account.signOut(token: token)
                } catch {
                    let failure = APIFailure(caught: error)
                    if failure != .signedOut { return failure }
                }
                let rest = (leaving.read() ?? "").split(separator: "\n").filter { $0 != token }
                if rest.isEmpty { leaving.delete() } else { leaving.save(rest.joined(separator: "\n")) }
            }
            return nil
        }
        telling = task
        defer { telling = nil }
        return await task.value
    }

    /// Nobody is signed in: the names on a shared phone, the sign-in page anywhere else.
    private func showNames(showsTrouble: Bool = true) async {
        guard isShared else {
            phase = .signedOut
            return
        }
        do {
            let place = try await account.sharedPlace()
            // Somebody may have come in, or gone to sign in, while the names were read again.
            if showsTrouble || isChoosing { phase = .choosing(place) }
        } catch {
            guard showsTrouble || isChoosing else { return }
            if error == .account(.deviceNotShared) || error == .signedOut {
                device.delete()
                isShared = false
                clear(to: .signedOut, tellsServer: false)
                note = .notShared
            } else if showsTrouble {
                phase = .unreachable(error, isLeaving: true)
            }
        }
    }

    private var isChoosing: Bool {
        if case .choosing = phase { true } else { false }
    }

    /// Lets go of everything of the person who leaves, before anything else is shown.
    private func clear(to next: Phase, tellsServer: Bool = true) {
        requests.leaveBehind()
        SetupModel.forget()
        PetFaces.forget()
        if tellsServer, let token = tokens.read() {
            leaving.save([leaving.read(), token].compactMap { $0 }.joined(separator: "\n"))
        }
        tokens.delete()
        for key in defaults.dictionaryRepresentation().keys where Self.belongsToPerson(key) {
            defaults.removeObject(forKey: key)
        }
        lastTouch = nil
        hasLock = false
        lock.delete()
        declined = nil
        closedName = nil
        note = nil
        arrival = nil
        pinSalonId = nil
        lostPin = false
        names = nil
        chosenSalonId = nil
        phase = next
    }

    /// What the app remembers for a person. What it remembers about the phone, and which moments have played, stays.
    private static func belongsToPerson(_ key: String) -> Bool {
        personKeys.contains { key == $0 || key.hasPrefix($0 + ".") }
    }

    private static let personKeys = [chosenSalonKey, "chosenLocationId", Unfinished.key, BookingDrafts.name]
}
