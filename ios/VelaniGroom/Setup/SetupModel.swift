import Foundation
import Observation

/// Everything the salon has set up, read whole and changed one save at a time.
///
/// One save can take several requests, such as a person's role, shifts and
/// services. They go one after another. When one fails, the ones before it
/// stay saved, the screen says so, and saving again sends only what is
/// missing. A request that got no answer is sent again as the same try, so the
/// server applies it once.
@MainActor
@Observable
final class SetupModel {
    /// What is on its way to the server.
    enum Work: Equatable, Sendable {
        case salon, hours, arrival
        case service, serviceRetired, serviceBack
        case charge, chargeRetired, chargeBack
        case agreement, agreementRetired, agreementBack
        case rules, invite
        /// Emailing the invitation, the first time or again.
        case invitation
        case groomer, roles, shifts, performs, pay
        case timeOff, timeOffEnded, removal
    }

    /// How a save ended, for the sheet that asked for it.
    enum Outcome: Equatable, Sendable {
        /// The server confirmed all of it.
        case saved
        /// Not all of it was confirmed. The reason is in `trouble`, and the rest can be sent again.
        case notSaved
        /// Someone else changed the same thing first. The screen shows what the salon has now.
        case overtaken
    }

    struct Trouble: Equatable, Sendable {
        let work: Work
        /// Why, unless coming visits stand in the way.
        var failure: APIFailure?
        /// Some of what was sent is saved. The rest is not.
        var isPartly = false
        /// Visits that keep a person from being removed.
        var visits: ComingVisits?
    }

    /// What the server confirmed last, for the screen to say so.
    struct Saved: Equatable, Sendable {
        let work: Work
        /// Who or what it was about, such as a service's name.
        var about = ""
        /// This was the last thing the salon needed before its first booking.
        var opensBookings = false
        /// Raised on each save, so saving the same thing twice says so twice.
        var count = 1
    }

    private(set) var book: SetupBook?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    /// Asks who it is when a change is about an owner.
    let gate: IdentityGate
    private var running: Work?
    /// Who or what the latest save is about, such as a service's name.
    private(set) var about: String
    private(set) var trouble: Trouble?
    private(set) var saved: Saved?

    @ObservationIgnored private let session: Session
    private let given: Membership
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var confirmations = 0
    @ObservationIgnored private var reads = 0

    /// What was asked of the server, to recognize the same try.
    private enum Request: Equatable {
        case change(SetupChange)
        case remove(String)
    }

    /// The tries that may have reached the server.
    @ObservationIgnored private var unsent: [(request: Request, attempt: Attempt)] = []

    init(
        session: Session,
        salon: Membership,
        book: SetupBook? = nil,
        failure: APIFailure? = nil,
        working: Work? = nil,
        about: String = "",
        trouble: Trouble? = nil,
        saved: Saved? = nil,
        now: @escaping () -> Date = Date.init
    ) {
        self.session = session
        self.given = salon
        self.book = book
        self.failure = failure
        self.running = working
        self.gate = IdentityGate(session: session)
        self.about = about
        self.trouble = trouble
        self.saved = saved
        self.now = now
    }

    private static var last: (session: Session, personId: String?, model: SetupModel)?

    /// The one model of a salon's setup for the person signed in, so Today and
    /// More show the same and nothing is read twice. Someone else who signs in
    /// later starts from nothing.
    static func shared(_ session: Session, _ salon: Membership) -> SetupModel {
        if let last, last.session === session, last.personId == session.person?.id, last.model.given.businessId == salon.businessId {
            return last.model
        }
        let model = SetupModel(session: session, salon: salon)
        last = (session, session.person?.id, model)
        return model
    }

    /// Lets go of what was read for the person who leaves this phone.
    static func forget() {
        last = nil
    }

    // MARK: What the screens read

    /// The person's place in the salon as it stands now. An owner can change their own roles here.
    var salon: Membership {
        session.person?.salons.first { $0.businessId == given.businessId } ?? given
    }

    /// What is on its way to the server. Nothing is while the person is asked who they are.
    var working: Work? { gate.isOpen ? nil : running }

    /// Only an owner changes what the salon has set up, and only with their own sign-in.
    var canEdit: Bool { salon.roles.owner && !isByPin }

    /// An owner a PIN let in reads the setup. The page says why nothing on it opens, and offers their own sign-in.
    var needsOwnSignIn: Bool { salon.roles.owner && isByPin }

    private var isByPin: Bool { session.person?.session.isStaff == true }

    /// Ends the session the PIN opened, and opens the sign-in with an email.
    func signInWithOwnEmail() async {
        await session.signInWithOwnEmail()
    }

    /// Owners and front desk see all of it and keep everyone's days off.
    var isOffice: Bool { salon.roles.owner || salon.roles.frontDesk }

    /// The locations in use. Archived ones stay out of the way.
    var locations: [SetupLocation] { book?.locations.filter { !$0.isArchived } ?? [] }

    var team: [TeamMember] { book.map(SetupPlans.onTeam) ?? [] }

    var me: TeamMember? { book?.members.first { $0.id == salon.memberId } }

    /// How far a new salon is. Only for an owner, because nobody else can take the steps.
    var progress: SetupProgress? { canEdit ? book.map(SetupProgress.init) : nil }

    /// True while Today still shows the steps to someone who has seen them unfinished.
    private var showsSteps = false

    /// The steps on Today: while one is missing, and once more when the last one is done.
    var steps: SetupProgress? { progress.flatMap { !$0.isDone || showsSteps ? $0 : nil } }

    /// Today shows the steps now, so it will also show the last one done.
    func sawSteps() {
        if progress?.isDone == false, !showsSteps { showsSteps = true }
    }

    /// The person has seen every step done, and Today no longer needs them.
    func closeSteps() {
        if progress?.isDone == true, showsSteps { showsSteps = false }
    }

    /// What the salon lacked when the save began.
    private var missingAtStart: [SetupStep] = []

    /// True when only the step that is being saved is missing, so its last words are known from the start.
    var mayOpenBookings: Bool {
        guard let step = working?.step else { return false }
        return missingAtStart == [step]
    }

    /// The salon's own clock.
    var zone: TimeZone { locations.first?.timeZone ?? .gmt }

    /// Today at the salon, as the server writes days.
    var today: String { TodayModel.serviceDate(at: now(), in: zone) }

    // MARK: Reading and saving

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        await read()
        isLoading = false
    }

    /// - Parameter about: Who or what it is about, for the words once it is saved.
    @discardableResult
    func save(_ changes: [SetupChange], as work: Work, about: String = "") async -> Outcome {
        // A second tap while the first is on its way does nothing.
        guard running == nil else { return .notSaved }
        begin(work, about)
        defer { running = nil }
        let wasReady = progress?.isDone
        var confirmed = 0
        // Each step raises the version of the location or person it changed, and the next one names that version.
        var versions: [String: Int] = [:]
        do {
            for planned in changes {
                let change = planned.holder.flatMap { versions[$0] }.map(planned.from) ?? planned
                let attempt = attempt(.change(change))
                let after = try await gate.run { try await session.desk.setup.apply(change, of: given.businessId, attempt: attempt) }
                if let holder = planned.holder, let after { versions[holder] = after }
                confirmed += 1
            }
        } catch {
            // The email goes out last. When only it fails, the person is invited all the same.
            let isEmail = changes[confirmed].kind == .invitation
            if error is NotConfirmed, confirmed == 0 { return .notSaved }
            // Closing "Confirm it is you" halfway leaves the rest unsaved for that reason.
            let failure = error is NotConfirmed ? APIFailure.account(.identityNeeded) : APIFailure(caught: error)
            return await stopped(failure, isEmail ? .invitation : work, isPartly: confirmed > 0)
        }
        unsent = []
        await read()
        await refreshPerson(after: changes)
        // The one save that makes a new salon bookable says so.
        confirm(work, opensBookings: wasReady == false && progress?.isDone == true)
        return .saved
    }

    /// Takes a person off the team, unless visits still name them.
    @discardableResult
    func remove(_ member: TeamMember) async -> Outcome {
        guard running == nil else { return .notSaved }
        begin(.removal, member.name)
        defer { running = nil }
        do {
            let attempt = attempt(.remove(member.id))
            let visits = try await gate.run { try await session.desk.setup.remove(member.id, of: given.businessId, attempt: attempt) }
            unsent = []
            if let visits {
                trouble = Trouble(work: .removal, visits: visits)
                return .notSaved
            }
        } catch {
            if error is NotConfirmed { return .notSaved }
            return await stopped(APIFailure(caught: error), .removal, isPartly: false)
        }
        await read()
        confirm(.removal, opensBookings: false)
        return .saved
    }

    /// Forgets how the last save ended, once the person has moved on.
    func settle() {
        saved = nil
        trouble = nil
    }

    private func begin(_ work: Work, _ about: String) {
        // A groomer who only waits for a service is ready with it.
        missingAtStart = SetupStep.allCases.filter { step in
            guard let gap = progress?.gap(step) else { return false }
            return gap != .waitsForServices
        }
        running = work
        self.about = about
        trouble = nil
        saved = nil
    }

    private func confirm(_ work: Work, opensBookings: Bool) {
        confirmations += 1
        saved = Saved(work: work, about: about, opensBookings: opensBookings, count: confirmations)
    }

    private func attempt(_ request: Request) -> Attempt {
        if let same = unsent.first(where: { $0.request == request }) { return same.attempt }
        let attempt = Attempt(at: now())
        unsent.append((request, attempt))
        return attempt
    }

    private func stopped(_ answer: APIFailure, _ work: Work, isPartly: Bool) async -> Outcome {
        var failure = answer
        // The server refuses to email someone who joined or was removed since.
        if work == .invitation, case .invalid = answer { failure = .conflict }
        switch failure {
        case .signedOut:
            session.expire()
            return .notSaved
        case .conflict, .notFound:
            unsent = []
            trouble = Trouble(work: work, failure: failure, isPartly: isPartly)
            await read()
            return .overtaken
        default:
            trouble = Trouble(work: work, failure: failure, isPartly: isPartly)
            // What was saved shows as saved, and saving again leaves it out.
            if isPartly { await read() }
            return .notSaved
        }
    }

    private func read() async {
        // An answer that a later read has overtaken would show what a save just changed.
        reads += 1
        let mine = reads
        let moment = now()
        do {
            let fresh = try await session.desk.setup.book(of: given.businessId) { TodayModel.serviceDate(at: moment, in: $0) }
            guard mine == reads else { return }
            book = fresh
            failure = nil
        } catch {
            guard mine == reads else { return }
            if error == .signedOut {
                session.expire()
            } else {
                failure = error
            }
        }
    }

    /// The rest of the app knows the salon's name and the person's roles from the account, so it is read again when they changed.
    private func refreshPerson(after changes: [SetupChange]) async {
        let isOurs = changes.contains { change in
            switch change {
            case .salon: true
            case .member(let member): member.id == given.memberId
            default: false
            }
        }
        guard isOurs else { return }
        // The save itself is confirmed. If this fails, the name and roles follow when the app next starts.
        if let person = try? await session.account.me() { session.update(person) }
    }
}

private extension SetupModel.Work {
    /// The step of a new salon that it can finish.
    var step: SetupStep? {
        switch self {
        case .hours, .arrival: .hours
        case .service, .serviceBack: .services
        case .groomer, .shifts, .performs, .invite: .team
        default: nil
        }
    }
}
