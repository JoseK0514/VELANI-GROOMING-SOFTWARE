import Foundation
import Observation

/// Who is signed in on this phone, and which salon they are working in.
@MainActor
@Observable
final class Session {
    enum Phase: Equatable {
        /// A token is stored and the app is asking the server who it belongs to.
        case starting
        /// A token is stored and the server could not be asked.
        case unreachable(APIFailure)
        case signedOut
        case signedIn(Person)
    }

    /// What a signed-in person sees first.
    enum Place: Equatable {
        /// A salon invited this email. The person answers before anything else.
        case invitation(Invitation)
        case noSalon
        /// The person works in several salons and has not picked one on this phone.
        case chooseSalon([Membership])
        case salon(Membership)
    }

    private(set) var phase: Phase
    /// The invitation the person turned down in this session, for the words on the next screen.
    private(set) var declined: Invitation?
    private var chosenSalonId: String?

    @ObservationIgnored let account: any AccountAPI
    /// The salon's day. Sign-in does not need it, so a test may leave it out.
    @ObservationIgnored let salon: any SalonAPI
    /// Payments, clients, booking and setup.
    @ObservationIgnored let desk: Desk
    @ObservationIgnored private let tokens: any TokenStore
    @ObservationIgnored let defaults: UserDefaults

    private static let chosenSalonKey = "chosenSalonId"

    init(
        account: any AccountAPI,
        salon: any SalonAPI = NoSalon(),
        desk: Desk = Desk(),
        tokens: any TokenStore,
        defaults: UserDefaults = .standard,
        phase: Phase = .starting
    ) {
        self.account = account
        self.salon = salon
        self.desk = desk
        self.tokens = tokens
        self.defaults = defaults
        self.phase = phase
        self.chosenSalonId = defaults.string(forKey: Self.chosenSalonKey)
    }

    var person: Person? {
        if case .signedIn(let person) = phase { person } else { nil }
    }

    var place: Place? {
        guard let person else { return nil }
        if let invitation = person.invitations.first { return .invitation(invitation) }
        if person.salons.isEmpty { return .noSalon }
        if person.salons.count == 1 { return .salon(person.salons[0]) }
        if let chosen = person.salons.first(where: { $0.businessId == chosenSalonId }) { return .salon(chosen) }
        return .chooseSalon(person.salons)
    }

    /// Runs when the app opens, and again when the person asks to try again.
    func start() async {
        switch phase {
        case .starting, .unreachable: break
        case .signedOut, .signedIn: return
        }
        guard tokens.read() != nil else {
            phase = .signedOut
            return
        }
        phase = .starting
        do {
            phase = .signedIn(try await account.me())
        } catch {
            if error == .signedOut {
                forget()
            } else {
                phase = .unreachable(error)
            }
        }
    }

    func signedIn(_ result: SignedIn) {
        tokens.save(result.token)
        declined = nil
        phase = .signedIn(result.person)
    }

    /// Takes the person as the server last described them.
    func update(_ person: Person) {
        guard case .signedIn = phase else { return }
        phase = .signedIn(person)
    }

    func noteDeclined(_ invitation: Invitation) {
        declined = invitation
    }

    func choose(_ salon: Membership) {
        chosenSalonId = salon.businessId
        defaults.set(salon.businessId, forKey: Self.chosenSalonKey)
    }

    /// Goes back to the list of salons.
    func leaveSalon() {
        chosenSalonId = nil
        defaults.removeObject(forKey: Self.chosenSalonKey)
    }

    /// Removes the token from this phone whatever the server answers, so the
    /// phone is signed out even with no connection. A token the server could
    /// not be told about is held by no one and stops by itself after 30 idle days.
    func signOut() async {
        try? await account.signOut()
        forget()
    }

    /// The server no longer accepts the token.
    func expire() {
        forget()
    }

    private func forget() {
        tokens.delete()
        declined = nil
        // What was under way on the visits belongs to the person who leaves.
        defaults.removeObject(forKey: Unfinished.key)
        leaveSalon()
        phase = .signedOut
    }
}
