import Foundation
import Observation

/// One pet: what staff must know, how the last grooms went, and its papers.
@MainActor
@Observable
final class PetModel {
    /// The visit a new photo belongs to.
    struct LatestVisit: Equatable {
        var visitId: String
        var at: Date
    }

    /// What the row on the client's page knew, shown until the rest is read.
    let known: PetRow?
    /// The client's name, as the page before this one showed it.
    let knownClient: String?
    private(set) var detail: PetDetail?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    private(set) var client: ClientDetail?
    private(set) var card: GroomCard?
    private(set) var notes: [PetNote]?
    private(set) var services: [PricedService]?
    /// The newest first.
    private(set) var photos: [PetPhoto]?
    /// The latest visit that has begun. New photos belong to it. Nil when there is none.
    private(set) var latestVisit: LatestVisit?
    private(set) var restFailure: APIFailure?
    private(set) var isLoadingNotes = false
    private(set) var isLoadingPhotos = false
    private var nextNotes: String?
    private var nextPhotos: String?

    let session: Session
    let salon: Membership
    let petId: String
    let facts: SalonFacts
    let sender: ClientsSender

    @ObservationIgnored private lazy var reader = PageReader { [weak self] in await self?.read() }
    @ObservationIgnored private let now: () -> Date
    /// Tells the client's page that something it shows changed.
    @ObservationIgnored private let onChange: () -> Void

    init(
        session: Session,
        salon: Membership,
        petId: String,
        facts: SalonFacts,
        known: PetRow? = nil,
        knownClient: String? = nil,
        detail: PetDetail? = nil,
        now: @escaping () -> Date = Date.init,
        onChange: @escaping () -> Void = {}
    ) {
        self.session = session
        self.salon = salon
        self.petId = petId
        self.facts = facts
        self.known = known
        self.knownClient = knownClient
        self.detail = detail
        self.now = now
        self.onChange = onChange
        self.sender = ClientsSender(session: session, now: now)
    }

    var canEdit: Bool { salon.isOffice && detail != nil }

    var canSetPrices: Bool { salon.roles.owner && detail != nil }

    /// The salon's date now. Nil until its clock is known.
    var today: String? {
        facts.zone.map { TodayModel.serviceDate(at: now(), in: $0) }
    }

    func load() async { await reader.load() }

    /// The read that follows a change. A test waits for it.
    var afterChange: Task<Void, Never>? { reader.afterChange }

    private func read() async {
        isLoading = true
        do {
            let detail = try await session.desk.clients.pet(petId, of: salon.businessId)
            self.detail = detail
            failure = nil
            await readRest(of: detail.pet)
        } catch {
            failure = fell(error)
        }
        isLoading = false
    }

    private func readRest(of pet: PetFacts) async {
        let clients = session.desk.clients
        let businessId = salon.businessId
        do {
            try await facts.read()
            client = try await clients.client(pet.clientId, of: businessId)
            card = try await clients.groomCard(pet.id, of: businessId)
            let notes = try await clients.notes(pet.id, after: nil, of: businessId)
            self.notes = notes.items
            nextNotes = notes.next
            services = try await clients.services(of: businessId)
            let begun = try await clients.everyVisit(.pet(pet.id), of: businessId).last(where: \.hasBegun)
            latestVisit = begun.map { LatestVisit(visitId: $0.id, at: $0.dropOffFrom) }
            let photos = try await clients.photos(pet.id, after: nil, of: businessId)
            self.photos = photos.items
            nextPhotos = photos.next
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

    var hasMoreNotes: Bool { nextNotes != nil }

    func loadMoreNotes() async {
        guard let nextNotes, !isLoadingNotes, !isLoading else { return }
        isLoadingNotes = true
        do {
            let page = try await session.desk.clients.notes(petId, after: nextNotes, of: salon.businessId)
            notes = (notes ?? []) + page.items
            self.nextNotes = page.next
            restFailure = nil
        } catch {
            restFailure = fell(error)
        }
        isLoadingNotes = false
    }

    var hasMorePhotos: Bool { nextPhotos != nil }

    func loadMorePhotos() async {
        guard let nextPhotos, !isLoadingPhotos, !isLoading else { return }
        isLoadingPhotos = true
        do {
            let page = try await session.desk.clients.photos(petId, after: nextPhotos, of: salon.businessId)
            photos = (photos ?? []) + page.items
            self.nextPhotos = page.next
            restFailure = nil
        } catch {
            restFailure = fell(error)
        }
        isLoadingPhotos = false
    }

    /// Whether the client said yes to photos of this pet for this use. A later answer about this pet counts over one for all.
    func allows(_ kind: ConsentKind) -> Bool {
        (client?.consents ?? [])
            .filter { $0.kind == kind && ($0.petId == nil || $0.petId == petId) }
            .max { $0.at < $1.at }?
            .granted ?? false
    }

    /// The alerts this pet does not have yet. Only "other" can be there more than once.
    var codesLeft: [PetAlert.Code] {
        let there = Set((detail?.alerts ?? []).map(\.alert.code))
        return PetAlert.Code.allCases.filter { $0 == .other || !there.contains($0) }
    }

    // MARK: Changes

    func save(_ pet: PetFields) async -> Bool {
        await change(.savingPet) { .editPet(petId: $0.id, version: $0.version, pet: pet) }
    }

    func setStatus(_ status: PetStatus) async -> Bool {
        await change(.savingPet) { .setPetStatus(petId: $0.id, version: $0.version, status: status) }
    }

    func addAlert(_ code: PetAlert.Code, detail: String, language: AppLanguage) async -> Bool {
        await change(.addingAlert) { .addAlert(petId: $0.id, code: code, detail: ClientEntry.filled(detail), language: language) }
    }

    func removeAlert(_ alertId: String) async -> Bool {
        await change(.removingAlert) { .removeAlert(petId: $0.id, alertId: alertId) }
    }

    func setPrices(_ prices: [PetPrice]) async -> Bool {
        await change(.savingPrices) { .setPrices(petId: $0.id, prices: prices) }
    }

    func addNote(_ note: NoteKind, text: String, language: AppLanguage) async -> Bool {
        await change(.savingNote) { .addNote(petId: $0.id, note: note, text: ClientEntry.trimmed(text), language: language) }
    }

    func acceptDocument(_ documentId: String, expiresOn: String?) async -> Bool {
        await change(.reviewing) { _ in .acceptDocument(documentId: documentId, expiresOn: expiresOn) }
    }

    func refuseDocument(_ documentId: String, reason: String) async -> Bool {
        await change(.reviewing) { _ in .refuseDocument(documentId: documentId, reason: ClientEntry.trimmed(reason)) }
    }

    /// A photo or a document was saved. The page reads itself again to show it.
    func tookFile() {
        reader.again()
    }

    private func change(_ work: ClientsWork, _ make: (PetFacts) -> ClientsChange) async -> Bool {
        await sender.wait(for: work, reading: reader.afterChange)
        guard let pet = detail?.pet else { return false }
        let change = make(pet)
        let clients = session.desk.clients
        let businessId = salon.businessId
        let sent = await sender.send(work, change) { attempt throws(APIFailure) in
            try await clients.apply(change, of: businessId, attempt: attempt)
        }
        switch sent {
        case .notSaved:
            return false
        case .overtaken:
            await reader.again().value
            return false
        case .saved:
            reader.again()
            onChange()
            return true
        }
    }
}

private extension DayVisit {
    var hasBegun: Bool {
        switch status {
        case .checkedIn, .inProgress, .ready, .completed: true
        case .scheduled, .cancelled, .noShow: false
        }
    }
}
