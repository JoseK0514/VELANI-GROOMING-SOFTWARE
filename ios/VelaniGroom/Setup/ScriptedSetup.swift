#if DEBUG
import Foundation

/// A salon's setup that answers from a script instead of the server, by the
/// server's rules. Tests and the debug scenes use it; a release build does not
/// contain it.
final class ScriptedSetup: SetupAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case book, remove
        case change(SetupChange.Kind)
    }

    /// One change that reached the salon, with the try it came in.
    struct Received: Equatable, Sendable {
        let change: SetupChange
        let key: String
    }

    private let lock = NSLock()
    private let account: ScriptedAccount?
    private var current: SetupBook
    private var failures: [Call: APIFailure] = [:]
    private var got: [Received] = []
    private var visits: [String: ComingVisits] = [:]
    private var lost: Call?
    private var isHeld = false
    private var answered: Set<String> = []

    /// - Parameter account: Whose name and roles follow the changes, the way the server's answer to "who am I" does.
    init(_ book: SetupBook, account: ScriptedAccount? = nil) {
        self.current = book
        self.account = account
    }

    /// Every change that arrived, in order, whether or not it was a repeat.
    var received: [Received] { lock.withLock { got } }

    /// Replaces what the salon has, as when someone else changed it.
    func set(_ book: SetupBook) {
        lock.withLock { current = book }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// The next call of this kind reaches the salon, and its answer is lost on the way back.
    func loseAnswer(_ call: Call) {
        lock.withLock { lost = call }
    }

    /// Never answers a call again, for a picture of the wait.
    func hold() {
        lock.withLock { isHeld = true }
    }

    /// The visits that still name a person.
    func keep(_ memberId: String, for visits: ComingVisits) {
        lock.withLock { self.visits[memberId] = visits }
    }

    func book(of businessId: String, today: @escaping @Sendable (TimeZone) -> String) async throws(APIFailure) -> SetupBook {
        await waitIfHeld()
        return try run(.book) { () throws(APIFailure) -> SetupBook in
            var book = current
            let day = today(book.locations.first?.timeZone ?? .gmt)
            book.timeOff = book.timeOff.filter { $0.lastDay >= day && $0.firstDay <= yearAfter(day) }
            return book
        }
    }

    func apply(_ change: SetupChange, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int? {
        await waitIfHeld()
        let call = Call.change(change.kind)
        let isPersonal = change.kind != .timeOff && change.kind != .endTimeOff
        let after = try run(call) { () throws(APIFailure) -> SetupBook in
            try allow(isPersonal: isPersonal, isAboutOwner: isOwnerChange(change))
            got.append(Received(change: change, key: attempt.key))
            if !answered.contains(attempt.key) {
                current = try current.applying(change)
                answered.insert(attempt.key)
            }
            return current
        }
        tellAccount(after)
        try loseAnswerIfAsked(call)
        return after.locations.first { $0.id == change.holder }?.version ?? after.members.first { $0.id == change.holder }?.version
    }

    func remove(_ memberId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> ComingVisits? {
        await waitIfHeld()
        let inTheWay = try run(.remove) { () throws(APIFailure) -> ComingVisits? in
            try allow(isPersonal: true, isAboutOwner: isOwner(memberId))
            if let visits = visits[memberId] { return visits }
            if !answered.contains(attempt.key) {
                current = try current.removing(memberId)
                answered.insert(attempt.key)
            }
            return nil
        }
        try loseAnswerIfAsked(.remove)
        return inTheWay
    }

    /// A PIN runs the day only, and an owner is changed only by somebody who just proved who they are.
    private func allow(isPersonal: Bool, isAboutOwner: Bool) throws(APIFailure) {
        if isPersonal, account?.person.session.isStaff == true { throw .refused(.personalNeeded) }
        if isAboutOwner, account?.asksIdentity == true { throw .account(.identityNeeded) }
    }

    private func isOwner(_ memberId: String) -> Bool {
        current.members.first { $0.id == memberId }?.roles.owner == true
    }

    /// Whether the change invites an owner, emails their invitation, or gives or takes the role.
    private func isOwnerChange(_ change: SetupChange) -> Bool {
        switch change {
        case .invite(let member): member.roles.owner
        case .invitation(let memberId): isOwner(memberId)
        case .member(let member): member.roles.owner != isOwner(member.id)
        default: false
        }
    }

    private func waitIfHeld() async {
        guard lock.withLock({ isHeld }) else { return }
        try? await Task.sleep(for: .seconds(3600))
    }

    private func run<Value>(_ call: Call, _ answer: () throws(APIFailure) -> Value) throws(APIFailure) -> Value {
        lock.lock()
        defer { lock.unlock() }
        if let failure = failures[call] { throw failure }
        return try answer()
    }

    private func loseAnswerIfAsked(_ call: Call) throws(APIFailure) {
        lock.lock()
        defer { lock.unlock() }
        guard lost == call else { return }
        lost = nil
        throw .noAnswer
    }

    private func tellAccount(_ book: SetupBook) {
        guard let account else { return }
        var person = account.person
        for index in person.salons.indices {
            guard let member = book.members.first(where: { $0.id == person.salons[index].memberId }) else { continue }
            person.salons[index].businessName = book.salon.name
            person.salons[index].roles = member.roles
        }
        account.set(person)
    }
}

/// Something the server counts the changes of.
private protocol Versioned: Identifiable {
    var version: Int { get set }
}

extension SalonService: Versioned {}
extension ExtraCharge: Versioned {}
extension SalonAgreement: Versioned {}
extension SetupLocation: Versioned {}
extension TeamMember: Versioned {}

private extension Array where Element: Versioned {
    /// Replaces the entry with this id by its next version, unless someone changed it first.
    mutating func replace(_ wanted: Element) throws(APIFailure) {
        guard let index = firstIndex(where: { $0.id == wanted.id }) else { throw .notFound }
        guard self[index].version == wanted.version else { throw .conflict }
        self[index] = wanted
        self[index].version += 1
    }
}

private extension SetupBook {
    /// A salon keeps at least one owner who can sign in.
    func keepOwner(_ before: TeamMember, after: TeamMember?) throws(APIFailure) {
        guard before.roles.owner, before.status == .active, after?.roles.owner != true else { return }
        guard members.contains(where: { $0.id != before.id && $0.roles.owner && $0.status == .active }) else {
            throw .invalid(fields: ["isOwner"])
        }
    }

    func removing(_ memberId: String) throws(APIFailure) -> SetupBook {
        guard let index = members.firstIndex(where: { $0.id == memberId && $0.status != .removed }) else { throw .notFound }
        try keepOwner(members[index], after: nil)
        var next = self
        next.members[index].status = .removed
        next.members[index].shifts = []
        next.members[index].version += 1
        return next
    }

    func applying(_ change: SetupChange) throws(APIFailure) -> SetupBook {
        var next = self
        switch change {
        case .salon(let salon):
            guard salon.offersWindows || salon.offersExactTimes else { throw .invalid(fields: ["offersDropOffWindows"]) }
            guard salon.version == self.salon.version else { throw .conflict }
            next.salon = salon
            next.salon.version += 1
        case .location(let location):
            try next.locations.replace(location)
        case .hours(let locationId, let version, let hours):
            var location = try self.location(locationId, version)
            location.hours = hours
            try next.locations.replace(location)
        case .windows(let locationId, let version, let windows):
            var location = try self.location(locationId, version)
            location.windows = windows
            try next.locations.replace(location)
            if let outside = windows.firstIndex(where: { !$0.isOffered(location.hours) }) { throw .invalid(fields: ["windows.\(outside)"]) }
        case .newService(let service):
            next.services.append(service)
        case .service(let service):
            try next.services.replace(service)
        case .newCharge(let charge):
            next.charges.append(charge)
        case .charge(let charge):
            try next.charges.replace(charge)
        case .newAgreement(let agreement):
            next.agreements.append(agreement)
        case .agreement(let agreement):
            try next.agreements.replace(agreement)
        case .agreementText(let agreementId, let textId, let text):
            guard let index = agreements.firstIndex(where: { $0.id == agreementId }) else { throw .notFound }
            next.agreements[index].textId = textId
            next.agreements[index].text = text
            next.agreements[index].number += 1
            next.agreements[index].version += 1
        case .invite(let member):
            guard !members.contains(where: { $0.status != .removed && $0.email == member.email }) else {
                throw .invalid(fields: ["email"])
            }
            next.members.append(member)
        case .member(let member):
            if let before = members.first(where: { $0.id == member.id }) { try keepOwner(before, after: member) }
            try next.members.replace(member)
        case .invitation(let memberId):
            guard var member = members.first(where: { $0.id == memberId }) else { throw .notFound }
            guard member.status == .invited else { throw .invalid(fields: ["memberId"]) }
            // 10:48 in the morning of December 24, 2026, in Puerto Rico.
            member.invitationSentAt = Date(timeIntervalSince1970: 1_798_123_680)
            try next.members.replace(member)
        case .shifts(let memberId, let version, let shifts):
            var member = try self.member(memberId, version)
            member.shifts = shifts
            try next.members.replace(member)
        case .performs(let memberId, let version, let serviceIds):
            var member = try self.member(memberId, version)
            member.serviceIds = serviceIds
            try next.members.replace(member)
        case .timeOff(let timeOff):
            next.timeOff.append(timeOff)
        case .endTimeOff(let id):
            guard timeOff.contains(where: { $0.id == id }) else { throw .notFound }
            next.timeOff.removeAll { $0.id == id }
        }
        return next
    }

    /// The location as the person who changes it last saw it.
    private func location(_ id: String, _ version: Int) throws(APIFailure) -> SetupLocation {
        guard var location = locations.first(where: { $0.id == id }) else { throw .notFound }
        location.version = version
        return location
    }

    /// The person as whoever changes them last saw them.
    private func member(_ id: String, _ version: Int) throws(APIFailure) -> TeamMember {
        guard var member = members.first(where: { $0.id == id && $0.status != .removed }) else { throw .notFound }
        member.version = version
        return member
    }
}
#endif
