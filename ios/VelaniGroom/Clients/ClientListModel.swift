import Foundation
import Observation

/// The Clients tab: everyone from A to Z, or whoever matches the search. The server searches and pages.
@MainActor
@Observable
final class ClientListModel {
    /// The names with one first letter.
    struct Section: Equatable, Identifiable {
        let letter: String
        var rows: [ClientRow]

        var id: String { letter }
    }

    var search: String
    /// Nil until the first answer.
    private(set) var rows: [ClientRow]?
    /// Why the latest read failed.
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    private(set) var isLoadingMore = false
    /// The search the rows answer.
    private(set) var shownSearch: String
    private var next: String?

    let salon: Membership
    @ObservationIgnored private let session: Session
    /// Counts the reads, so an answer to an older search is not shown over a newer one.
    @ObservationIgnored private var latest = 0

    init(session: Session, salon: Membership, search: String = "", rows: [ClientRow]? = nil) {
        self.session = session
        self.salon = salon
        self.search = search
        self.shownSearch = ClientEntry.trimmed(search)
        self.rows = rows
    }

    /// Reads what is in the search field from its first page. The rows that
    /// answer the same search are read again to the end of what is on screen, so
    /// a person who comes back to the list finds it where they left it.
    func load() async {
        let search = ClientEntry.trimmed(search)
        latest += 1
        let mine = latest
        isLoading = true
        isLoadingMore = false
        do {
            let shown = search == shownSearch ? rows?.count ?? 0 : 0
            var page = try await session.desk.clients.clients(matching: search, after: nil, of: salon.businessId)
            var read = page.items
            while mine == latest, let next = page.next, read.count < shown {
                page = try await session.desk.clients.clients(matching: search, after: next, of: salon.businessId)
                let known = Set(read.map(\.id))
                read += page.items.filter { !known.contains($0.id) }
            }
            guard mine == latest else { return }
            rows = read
            next = page.next
            shownSearch = search
            failure = nil
        } catch {
            guard mine == latest else { return }
            fell(error)
        }
        isLoading = false
    }

    var hasMore: Bool { next != nil }

    /// Reads the page after the last one on screen.
    func loadMore() async {
        guard let next, !isLoading, !isLoadingMore else { return }
        let mine = latest
        isLoadingMore = true
        do {
            let page = try await session.desk.clients.clients(matching: shownSearch, after: next, of: salon.businessId)
            guard mine == latest else { return }
            let known = Set((rows ?? []).map(\.id))
            rows = (rows ?? []) + page.items.filter { !known.contains($0.id) }
            self.next = page.next
            failure = nil
        } catch {
            guard mine == latest else { return }
            fell(error)
        }
        isLoadingMore = false
    }

    private func fell(_ error: APIFailure) {
        if error == .signedOut { session.expire() } else { failure = error }
    }

    /// The rows under their letters.
    var sections: [Section] {
        var letters: [String: [ClientRow]] = [:]
        for row in rows ?? [] { letters[Self.letter(of: row.name), default: []].append(row) }
        return letters.map { Section(letter: $0.key, rows: $0.value) }.sorted { first, second in
            // The names that start with no letter come last.
            if first.letter == "#" || second.letter == "#" { return second.letter == "#" && first.letter != "#" }
            return first.letter < second.letter
        }
    }

    /// The letter a name is filed under: "Ángel" is under A. A name that starts with anything else goes under "#".
    static func letter(of name: String) -> String {
        let plain = ClientEntry.trimmed(name).folding(options: .diacriticInsensitive, locale: Locale(identifier: "en_US"))
        guard let first = plain.first.map({ String($0).uppercased() }), first.count == 1, ("A"..."Z").contains(first) else { return "#" }
        return first
    }
}

extension Membership {
    /// Owners and front desk keep the clients. A groomer reads the ones whose pets they groom.
    var isOffice: Bool { roles.owner || roles.frontDesk }
}

/// The salon's clock and its people, read once for the clients and pets that are opened, until `renew`.
@MainActor
@Observable
final class SalonFacts {
    private(set) var zone: TimeZone?
    private(set) var staff: [StaffMember]
    @ObservationIgnored private let session: Session
    @ObservationIgnored private let salon: Membership
    @ObservationIgnored private var reading: Task<Result<Void, APIFailure>, Never>?
    @ObservationIgnored private var isOld = false

    init(session: Session, salon: Membership, zone: TimeZone? = nil, staff: [StaffMember] = []) {
        self.session = session
        self.salon = salon
        self.zone = zone
        self.staff = staff
    }

    /// Reads the list again after a change. Where only one client's page is open there is no list to read.
    func reload() async {
        if rows != nil { await load() }
    }

    /// Clients came back on screen. Someone may have joined the salon since, so the next read asks again.
    func renew() {
        if zone != nil { isOld = true }
    }

    /// Throws when the salon cannot be read. The next call asks again.
    func read() async throws(APIFailure) {
        guard zone == nil || isOld else { return }
        let task = reading ?? Task { await self.readOnce() }
        reading = task
        let result = await task.value
        reading = nil
        try result.get()
    }

    private func readOnce() async -> Result<Void, APIFailure> {
        do {
            let locations = try await session.salon.locations(of: salon.businessId)
            staff = try await session.salon.staff(of: salon.businessId)
            zone = locations.first?.timeZone ?? TimeZone(identifier: "America/Puerto_Rico") ?? .current
            isOld = false
            return .success(())
        } catch {
            return .failure(error)
        }
    }

    func name(of memberId: String) -> String? {
        staff.first { $0.id == memberId }?.name
    }
}

extension ClientsAPI {
    /// The clients who already have this phone number, as the server's search finds them.
    func samePhone(_ phone: String, of businessId: String) async throws(APIFailure) -> [ClientRow] {
        try await clients(matching: ClientEntry.phoneDigits(phone), after: nil, of: businessId).items
    }

    /// Every visit of a client or a pet. The server lists them oldest first and in no other order.
    func everyVisit(_ whose: VisitsOf, of businessId: String) async throws(APIFailure) -> [DayVisit] {
        try await everyPage { cursor async throws(APIFailure) -> ListPage<DayVisit> in
            try await visits(whose, after: cursor, of: businessId)
        }
    }

    /// Everything a household signed, the newest first.
    func everySignature(_ clientId: String, of businessId: String) async throws(APIFailure) -> [AgreementSignature] {
        try await everyPage { cursor async throws(APIFailure) -> ListPage<AgreementSignature> in
            try await signatures(clientId, after: cursor, of: businessId)
        }
    }

    /// Every item of a list the server hands out page by page.
    private func everyPage<Item: Equatable & Sendable>(
        _ read: @Sendable (String?) async throws(APIFailure) -> ListPage<Item>
    ) async throws(APIFailure) -> [Item] {
        var all: [Item] = []
        var cursor: String?
        repeat {
            let page = try await read(cursor)
            all += page.items
            cursor = page.next
        } while cursor != nil
        return all
    }
}
