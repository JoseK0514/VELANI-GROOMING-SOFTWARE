import Foundation
import Observation

/// Leaving a salon, handing it over, closing it, and deleting the account.
@MainActor
@Observable
final class LeavingModel: AccountErrands {
    /// The salon that just closed, and the last day it can be opened again.
    struct Closed: Equatable, Sendable {
        let name: String
        let until: Date
    }

    private(set) var salons: [DeletionSalon]?
    private(set) var failure: APIFailure?
    /// Whoever could own the salon that is being handed over.
    private(set) var people: [TeamMember]?
    private(set) var personId: String?
    private(set) var closure: ClosurePreview?
    /// The salon's name as the person types it, before it closes.
    private(set) var typedName: String
    private(set) var closed: Closed?

    @ObservationIgnored let now: () -> Date

    init(
        session: Session,
        now: @escaping () -> Date = Date.init,
        salons: [DeletionSalon]? = nil,
        failure: APIFailure? = nil,
        people: [TeamMember]? = nil,
        personId: String? = nil,
        closure: ClosurePreview? = nil,
        typedName: String = "",
        closed: Closed? = nil
    ) {
        self.now = now
        self.salons = salons
        self.failure = failure
        self.people = people
        self.personId = personId
        self.closure = closure
        self.typedName = typedName
        self.closed = closed
        super.init(session: session)
    }

    func load() async {
        failure = await read({ try await session.account.deletionPreview() }, then: { salons = $0 })
    }

    /// The salons that would be left without an owner. Each is handed over or closed first.
    var undecided: [DeletionSalon] { (salons ?? []).filter(\.isOnlyOwner) }

    var canDelete: Bool { salons != nil && undecided.isEmpty }

    /// Empties what one sheet gathered.
    func reset() {
        people = nil
        personId = nil
        closure = nil
        typedName = ""
        settle()
    }

    // MARK: Another owner

    func readPeople(of businessId: String) async {
        let mine = session.person?.salons.first { $0.businessId == businessId }?.memberId
        let moment = now()
        let book = await run(.readingPeople) {
            try await session.desk.setup.book(of: businessId) { TodayModel.serviceDate(at: moment, in: $0) }
        }
        guard let book else { return }
        onlyRead()
        let able = book.members.filter { $0.status == .active && $0.id != mine }
        people = able
        if able.count == 1 { personId = able[0].id }
    }

    func choose(personId id: String) {
        personId = id
        forgive()
    }

    func makeOwner(of businessId: String) async -> Bool {
        guard var member = people?.first(where: { $0.id == personId }) else { return false }
        let attempt = Attempt(key: key(for: "owner \(businessId) \(member.id) \(member.version)"), at: now())
        member.roles.owner = true
        let change = SetupChange.member(member)
        let done: Bool? = await run(.makingOwner) {
            _ = try await session.desk.setup.apply(change, of: businessId, attempt: attempt)
            return true
        }
        guard done != nil else {
            // Somebody changed that person first. The list is read again, and what happened stays on the page.
            if let trouble, trouble.failure == .conflict {
                await readPeople(of: businessId)
                keep(trouble)
            }
            return false
        }
        await load()
        return true
    }

    // MARK: Closing

    func readClosure(of businessId: String) async {
        guard let preview = await run(.readingClosure, { try await session.account.closurePreview(of: businessId) }) else { return }
        onlyRead()
        closure = preview
    }

    func type(name text: String) {
        guard text != typedName else { return }
        typedName = text
        forgive()
    }

    /// The name has to be the salon's, so nobody closes one by accident. Capitals make no difference.
    func matches(_ name: String) -> Bool {
        Self.plain(typedName) == Self.plain(name)
    }

    private static func plain(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ").lowercased()
    }

    func close(_ businessId: String, name: String) async -> Bool {
        guard matches(name) else { return false }
        let typed = typedName.trimmingCharacters(in: .whitespacesAndNewlines)
        let key = key(for: "close \(businessId)")
        let until = await run(.closing) {
            try await session.account.closeSalon(businessId, name: typed, idempotencyKey: key)
        }
        guard let until else { return false }
        closed = Closed(name: name, until: until)
        salons?.removeAll { $0.businessId == businessId }
        return true
    }

    /// Reads who the person is now, once they are done looking at what happened.
    func refreshPerson() async {
        do {
            session.update(try await session.account.me())
        } catch {
            if error == .signedOut { session.expire() }
        }
    }

    // MARK: Leaving

    @discardableResult
    func leave(_ businessId: String) async -> Bool {
        guard let person = await run(.leaving, { try await session.account.leaveSalon(businessId) }) else { return false }
        salons?.removeAll { $0.businessId == businessId }
        session.update(person)
        return true
    }

    /// Sending it again after a lost answer uses the same try. The server says it worked, also once the account is gone.
    func deleteAccount() async {
        guard canDelete else { return }
        let key = key(for: "delete")
        let done: Bool? = await run(.deleting) {
            try await session.account.deleteAccount(idempotencyKey: key)
            return true
        }
        if done != nil {
            session.accountDeleted()
        } else if case .account = trouble?.failure {
            // Somebody may have made this person the only owner since.
            await load()
        }
    }
}
