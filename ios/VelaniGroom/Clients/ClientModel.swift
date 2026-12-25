import Foundation
import Observation

/// One household: its people, pets, answers, agreements and visits.
@MainActor
@Observable
final class ClientModel {
    private(set) var client: ClientDetail?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    private(set) var visits: [DayVisit]?
    /// Every agreement of the salon, with the ones that are no longer signed.
    private(set) var agreements: [AgreementToSign]?
    /// What this household signed, the newest first. Empty for a groomer, who has nothing to sign or to read here.
    private(set) var signatures: [AgreementSignature] = []
    /// Why the visits or the agreements could not be read, while the client could.
    private(set) var restFailure: APIFailure?

    let session: Session
    let salon: Membership
    let clientId: String
    let facts: SalonFacts
    let sender: ClientsSender

    @ObservationIgnored private lazy var reader = PageReader { [weak self] in await self?.read() }
    @ObservationIgnored private let now: () -> Date
    /// Tells the list that something it shows changed.
    @ObservationIgnored private let onChange: () -> Void

    init(
        session: Session,
        salon: Membership,
        clientId: String,
        facts: SalonFacts,
        client: ClientDetail? = nil,
        visits: [DayVisit]? = nil,
        now: @escaping () -> Date = Date.init,
        onChange: @escaping () -> Void = {}
    ) {
        self.session = session
        self.salon = salon
        self.clientId = clientId
        self.facts = facts
        self.client = client
        self.visits = visits
        self.now = now
        self.onChange = onChange
        self.sender = ClientsSender(session: session, now: now)
    }

    var canEdit: Bool { salon.isOffice && client != nil && client?.mergedInto == nil }

    func load() async { await reader.load() }

    /// The read that follows a change. A test waits for it.
    var afterChange: Task<Void, Never>? { reader.afterChange }

    private func read() async {
        isLoading = true
        if await readClient() { await readRest() }
        isLoading = false
    }

    private func readClient() async -> Bool {
        do {
            client = try await session.desk.clients.client(clientId, of: salon.businessId)
            failure = nil
            return true
        } catch {
            failure = fell(error)
            return false
        }
    }

    private func readRest() async {
        let clients = session.desk.clients
        do {
            try await facts.read()
            let visits = try await clients.everyVisit(.client(clientId), of: salon.businessId)
            if canEdit {
                let agreements = try await clients.agreements(of: salon.businessId)
                signatures = try await clients.everySignature(clientId, of: salon.businessId)
                self.agreements = agreements
            }
            self.visits = visits
            restFailure = nil
        } catch {
            restFailure = fell(error)
        }
    }

    private func fell(_ error: APIFailure) -> APIFailure? {
        guard error == .signedOut else { return error }
        session.expire()
        return nil
    }

    /// Visits to come and pets in the salon now, the next one first.
    var coming: [DayVisit] { (visits ?? []).filter(isComing) }

    /// Everything else, the latest first.
    var past: [DayVisit] { (visits ?? []).filter { !isComing($0) }.reversed() }

    private func isComing(_ visit: DayVisit) -> Bool {
        switch visit.status {
        case .scheduled: visit.dropOffTo >= now().addingTimeInterval(-12 * 3600)
        case .checkedIn, .inProgress, .ready: true
        case .completed, .cancelled, .noShow: false
        }
    }

    /// The agreements a client can sign now.
    var toSign: [AgreementToSign] { (agreements ?? []).filter { !$0.isRetired } }

    /// The latest signature under the text in force, for the whole household.
    func signature(_ agreement: AgreementToSign) -> AgreementSignature? {
        signatures.first { $0.versionId == agreement.versionId && $0.petId == nil }
    }

    /// Every signature that does not stand beside an agreement above: earlier ones, earlier texts and agreements no longer in use.
    var earlierSignatures: [AgreementSignature] {
        let shown = Set(toSign.compactMap { signature($0)?.id })
        return signatures.filter { !shown.contains($0.id) }
    }

    var contacts: [ClientContact] {
        let here = (client?.contacts ?? []).filter { !$0.isArchived }
        return here.filter(\.isPrimary) + here.filter { !$0.isPrimary }
    }

    var primary: ClientContact? { contacts.first(where: \.isPrimary) }

    /// The answer in force. Messages go to the main contact, so theirs is the one that counts.
    func consent(_ kind: ConsentKind) -> Consent? {
        (client?.consents ?? [])
            .filter { $0.kind == kind && (kind.isAboutMessages ? $0.contactId == primary?.id : $0.petId == nil) }
            .max { $0.at < $1.at }
    }

    // MARK: Changes

    func rename(_ name: String) async -> Bool {
        await change(.savingClient) { .renameClient(clientId: $0.id, version: $0.version, name: ClientEntry.trimmed(name)) }
    }

    func setArchived(_ archived: Bool) async -> Bool {
        await change(.savingClient) { .archiveClient(clientId: $0.id, version: $0.version, archived: archived) }
    }

    func save(_ contact: ContactFields, before: ClientContact?) async -> Bool {
        await change(.savingContact) { client in
            if let before { return .editContact(clientId: client.id, contactId: before.id, version: before.version, contact: contact) }
            return .addContact(clientId: client.id, contact: contact)
        }
    }

    func remove(_ contact: ClientContact) async -> Bool {
        await change(.savingContact) { .removeContact(clientId: $0.id, contactId: contact.id, version: contact.version) }
    }

    func answer(_ consent: ConsentKind, granted: Bool, source: ConsentSource) async -> Bool {
        await change(.savingAnswers) { client in
            .recordConsent(
                clientId: client.id,
                consent: consent,
                granted: granted,
                source: source,
                contactId: consent.isAboutMessages ? self.primary?.id : nil
            )
        }
    }

    /// Moves everything the other client has to this one. The other client is gone.
    func takeOver(_ other: ClientRow) async -> Bool {
        await change(.merging) { .mergeClient(clientId: other.id, intoId: $0.id) }
    }

    /// Clients who have the phone number of this one.
    func duplicates() async throws(APIFailure) -> [ClientRow] {
        guard let phone = primary?.phone else { return [] }
        return others(try await session.desk.clients.samePhone(phone, of: salon.businessId))
    }

    func find(_ search: String) async throws(APIFailure) -> [ClientRow] {
        others(try await session.desk.clients.clients(matching: ClientEntry.trimmed(search), after: nil, of: salon.businessId).items)
    }

    private func others(_ rows: [ClientRow]) -> [ClientRow] {
        rows.filter { $0.id != clientId && !$0.isArchived }
    }

    /// One of the visits moved or was paid. A read on its way may be older than that, so the page reads itself again after it.
    func tookVisit() {
        reader.again()
    }

    /// A signature was saved. The page reads itself again to show it.
    func tookSignature() {
        reader.again()
    }

    private func change(_ work: ClientsWork, _ make: (ClientDetail) -> ClientsChange) async -> Bool {
        await sender.wait(for: work, reading: reader.afterChange)
        guard let client else { return false }
        let change = make(client)
        let clients = session.desk.clients
        let businessId = salon.businessId
        let sent = await sender.send(work, change) { attempt throws(APIFailure) in
            try await clients.apply(change, of: businessId, attempt: attempt)
        }
        switch sent {
        case .notSaved:
            return false
        case .overtaken:
            // Changed first by someone else. The page shows what the server has now.
            await reader.again().value
            return false
        case .saved:
            reader.again()
            onChange()
            return true
        }
    }
}
