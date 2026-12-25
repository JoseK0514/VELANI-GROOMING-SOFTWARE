#if DEBUG
import Foundation

/// Clients that answer from a script instead of the server, by the server's
/// own rules. Tests and the debug scenes use them; a release build does not
/// contain them.
final class ScriptedClients: ClientsAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case clients, client, visits, agreements, services
        case pet, groomCard, notes, signatures, photos, fileAddress
        case createClient, addPet, apply, openUpload, sendFile
    }

    struct Script: Sendable {
        var clients: [ClientDetail] = []
        var pets: [PetDetail] = []
        /// Visits by the client they belong to.
        var visits: [String: [DayVisit]] = [:]
        var cards: [String: GroomCard] = [:]
        var notes: [String: [PetNote]] = [:]
        /// Photos by pet, the newest first.
        var photos: [String: [PetPhoto]] = [:]
        /// Signatures by client, the newest first.
        var signatures: [String: [AgreementSignature]] = [:]
        var agreements: [AgreementToSign] = []
        var services: [PricedService] = []
        /// The address each file opens at.
        var addresses: [String: URL] = [:]
        /// How many clients, notes, photos or signatures one page holds.
        var pageSize = 50
        /// The salon's own script, so money recorded on a visit is no longer owed here.
        var salon: ScriptedSalon?
    }

    /// One change that reached the salon, with the try it came in.
    struct Received: Equatable, Sendable {
        enum What: Equatable, Sendable {
            case change(ClientsChange)
            case client(NewClient)
            case pet(NewPet)
        }

        let what: What
        let attempt: Attempt
    }

    private let lock = NSLock()
    private var script: Script
    private var byId: [String: ClientDetail]
    private var petById: [String: PetDetail]
    private var failures: [Call: APIFailure] = [:]
    private var held: Set<Call> = []
    private var made: [Call] = []
    private var asked: [String] = []
    private var got: [Received] = []
    private var openedIds: [String] = []
    private var storedIds: Set<String> = []
    private var applied: Set<String> = []
    private var lostAnswers = 0

    init(_ script: Script = Script()) {
        self.script = script
        byId = Dictionary(uniqueKeysWithValues: script.clients.map { ($0.id, $0) })
        petById = Dictionary(uniqueKeysWithValues: script.pets.map { ($0.pet.id, $0) })
    }

    var calls: [Call] { lock.withLock { made } }
    var searches: [String] { lock.withLock { asked } }
    /// Every change that arrived, in order, whether or not it was a repeat.
    var received: [Received] { lock.withLock { got } }
    /// The uploads that were asked for, and those whose bytes arrived.
    var opened: [String] { lock.withLock { openedIds } }
    var stored: Set<String> { lock.withLock { storedIds } }

    func detail(ofClient id: String) -> ClientDetail? { lock.withLock { byId[id] } }
    func detail(ofPet id: String) -> PetDetail? { lock.withLock { petById[id] } }

    /// Replaces a client, as when someone else at the salon changed it.
    func set(_ client: ClientDetail) {
        lock.withLock { byId[client.id] = client }
    }

    func set(_ pet: PetDetail) {
        lock.withLock { petById[pet.pet.id] = pet }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// Applies the next changes and then loses the answer.
    func loseAnswers(_ count: Int) {
        lock.withLock { lostAnswers = count }
    }

    /// Keeps this kind of answer back until `release`.
    func hold(_ call: Call) {
        _ = lock.withLock { held.insert(call) }
    }

    func release(_ call: Call) {
        _ = lock.withLock { held.remove(call) }
    }

    private func isHeld(_ call: Call) -> Bool {
        lock.withLock { held.contains(call) }
    }

    private func run<Value>(_ call: Call, _ answer: () throws(APIFailure) -> Value?) async throws(APIFailure) -> Value {
        while isHeld(call) {
            do { try await Task.sleep(for: .milliseconds(5)) } catch { throw .noAnswer }
        }
        return try answerNow(call, answer)
    }

    private func answerNow<Value>(_ call: Call, _ answer: () throws(APIFailure) -> Value?) throws(APIFailure) -> Value {
        lock.lock()
        defer { lock.unlock() }
        made.append(call)
        if let failure = failures[call] { throw failure }
        guard let value = try answer() else { throw .notFound }
        return value
    }

    private static func row(_ client: ClientDetail) -> ClientRow {
        ClientRow(
            id: client.id,
            name: client.name,
            isArchived: client.isArchived,
            phone: client.contacts.first(where: \.isPrimary)?.phone,
            pets: client.pets
        )
    }

    /// A name the way the server compares it: without capitals or accents.
    private static func plain(_ text: String) -> String {
        text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
    }

    private func page<Item: Equatable & Sendable>(_ all: [Item], after cursor: String?) -> ListPage<Item> {
        let from = cursor.flatMap(Int.init) ?? 0
        let to = min(from + script.pageSize, all.count)
        return ListPage(items: Array(all[min(from, to)..<to]), next: all.count > to ? String(to) : nil)
    }

    // MARK: Reading

    func clients(matching search: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<ClientRow> {
        try await run(.clients) {
            asked.append(search)
            let text = Self.plain(search)
            let isPhone = search.range(of: #"^[\d\s()+.-]+$"#, options: .regularExpression) != nil
            let digits = isPhone ? search.filter(\.isNumber) : ""
            let found = byId.values
                .filter { $0.mergedInto == nil }
                .filter { client in
                    let names = [client.name] + client.contacts.map(\.name) + client.pets.map(\.name)
                    return text.isEmpty
                        || names.contains { Self.plain($0).contains(text) }
                        || (digits.count >= 3 && client.contacts.contains { $0.phone?.contains(digits) ?? false })
                }
                .sorted { ($0.name.lowercased(), $0.id) < ($1.name.lowercased(), $1.id) }
            return page(found.map(Self.row), after: cursor)
        }
    }

    func client(_ id: String, of businessId: String) async throws(APIFailure) -> ClientDetail {
        try await run(.client) {
            var client = byId[id]
            if let salon = script.salon { client?.unpaid = salon.stillUnpaid(byId[id]?.unpaid) }
            return client
        }
    }

    func visits(_ of: VisitsOf, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<DayVisit> {
        try await run(.visits) {
            switch of {
            case .client(let id):
                return ListPage(items: script.visits[id] ?? [])
            case .pet(let id):
                guard let pet = petById[id]?.pet else { return ListPage(items: []) }
                return ListPage(items: (script.visits[pet.clientId] ?? []).filter { $0.petName == pet.name })
            }
        }
    }

    func agreements(of businessId: String) async throws(APIFailure) -> [AgreementToSign] {
        try await run(.agreements) { script.agreements }
    }

    func signatures(_ clientId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<AgreementSignature> {
        try await run(.signatures) { page(script.signatures[clientId] ?? [], after: cursor) }
    }

    func services(of businessId: String) async throws(APIFailure) -> [PricedService] {
        try await run(.services) { script.services }
    }

    func pet(_ id: String, of businessId: String) async throws(APIFailure) -> PetDetail {
        try await run(.pet) { petById[id] }
    }

    func groomCard(_ petId: String, of businessId: String) async throws(APIFailure) -> GroomCard {
        try await run(.groomCard) { script.cards[petId] ?? GroomCard() }
    }

    func notes(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetNote> {
        try await run(.notes) { page(script.notes[petId] ?? [], after: cursor) }
    }

    func photos(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetPhoto> {
        try await run(.photos) { page(script.photos[petId] ?? [], after: cursor) }
    }

    func fileAddress(_ file: FileRef, of businessId: String) async throws(APIFailure) -> URL {
        try await run(.fileAddress) {
            switch file {
            case .document(let id), .photo(let id): script.addresses[id]
            }
        }
    }

    // MARK: Writing

    func createClient(_ client: NewClient, of businessId: String, attempt: Attempt) async throws(APIFailure) -> CreatedClient {
        try await run(.createClient) { () throws(APIFailure) in
            got.append(Received(what: .client(client), attempt: attempt))
            if !applied.contains(attempt.key) {
                if byId[client.id] != nil { throw .invalid(fields: ["id"]) }
                applied.insert(attempt.key)
                let contact = ClientContact(
                    id: client.contact.id,
                    name: client.name,
                    phone: client.contact.phone,
                    channel: client.contact.channel,
                    language: client.contact.language,
                    isPrimary: true,
                    mayPickUp: true,
                    isEmergency: false,
                    version: 1
                )
                byId[client.id] = ClientDetail(
                    id: client.id,
                    name: client.name,
                    version: 1,
                    contacts: [contact],
                    pets: [add(client.pet, to: client.id)]
                )
            }
            try maybeLose()
            guard let made = byId[client.id] else { return nil }
            let digits = ClientEntry.phoneDigits(client.contact.phone)
            let duplicates = byId.values.filter { other in
                other.id != client.id && other.contacts.contains { $0.phone?.contains(digits) ?? false }
            }
            return CreatedClient(client: made, duplicates: duplicates.map(Self.row))
        }
    }

    func addPet(_ pet: NewPet, to clientId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> PetRow {
        try await run(.addPet) { () throws(APIFailure) in
            got.append(Received(what: .pet(pet), attempt: attempt))
            guard byId[clientId] != nil else { return nil }
            if !applied.contains(attempt.key) {
                if petById[pet.id] != nil { throw .invalid(fields: ["id"]) }
                applied.insert(attempt.key)
                byId[clientId]?.pets.append(add(pet, to: clientId))
            }
            try maybeLose()
            return byId[clientId]?.pets.first { $0.id == pet.id }
        }
    }

    private func add(_ pet: NewPet, to clientId: String) -> PetRow {
        petById[pet.id] = PetDetail(pet: PetFacts(
            id: pet.id, clientId: clientId, name: pet.name, species: pet.species, size: pet.size, version: 1
        ))
        return PetRow(id: pet.id, name: pet.name, species: pet.species, size: pet.size)
    }

    func apply(_ change: ClientsChange, of businessId: String, attempt: Attempt) async throws(APIFailure) {
        try await run(.apply) { () throws(APIFailure) in
            got.append(Received(what: .change(change), attempt: attempt))
            if !applied.contains(attempt.key) {
                try make(change, attempt)
                applied.insert(attempt.key)
            }
            try maybeLose()
            return ()
        }
    }

    func openUpload(_ id: String, for purpose: FilePurpose, type: FileType, size: Int, of businessId: String) async throws(APIFailure) -> UploadTicket {
        try await run(.openUpload) {
            openedIds.append(id)
            return URL(string: "https://files.example/\(id)").map {
                UploadTicket(url: $0, headers: ["Content-Type": type.rawValue], expiresAt: Date().addingTimeInterval(600))
            }
        }
    }

    func sendFile(_ data: Data, to ticket: UploadTicket, onProgress: @escaping @Sendable (Double) -> Void) async throws(APIFailure) {
        onProgress(0.5)
        _ = try await run(.sendFile) { storedIds.insert(ticket.url.lastPathComponent).inserted }
        onProgress(1)
    }

    private func maybeLose() throws(APIFailure) {
        if lostAnswers > 0 {
            lostAnswers -= 1
            throw .noAnswer
        }
    }

    // MARK: What each change does

    private func edit(client id: String, _ change: (inout ClientDetail) throws(APIFailure) -> Void) throws(APIFailure) {
        guard var client = byId[id] else { throw .notFound }
        try change(&client)
        byId[id] = client
    }

    private func edit(pet id: String, _ change: (inout PetDetail) throws(APIFailure) -> Void) throws(APIFailure) {
        guard var detail = petById[id] else { throw .notFound }
        try change(&detail)
        petById[id] = detail
        let pet = detail.pet
        let row = PetRow(id: pet.id, name: pet.name, species: pet.species, size: pet.size, status: pet.status, alerts: detail.alerts.map(\.alert.code))
        guard let place = byId[pet.clientId]?.pets.firstIndex(where: { $0.id == id }) else { return }
        byId[pet.clientId]?.pets[place] = row
    }

    private func keep(_ uploadId: String) throws(APIFailure) {
        if !storedIds.contains(uploadId) { throw .invalid(fields: ["uploadId"]) }
    }

    private func make(_ change: ClientsChange, _ attempt: Attempt) throws(APIFailure) {
        switch change {
        case .renameClient(let id, let version, let name):
            try edit(client: id) { client throws(APIFailure) in
                if client.version != version { throw .conflict }
                client.version += 1
                client.name = name
            }
        case .archiveClient(let id, let version, let archived):
            try edit(client: id) { client throws(APIFailure) in
                if client.version != version { throw .conflict }
                client.version += 1
                client.isArchived = archived
            }
        case .mergeClient(let goneId, let staysId):
            guard var gone = byId[goneId], var stays = byId[staysId] else { throw .notFound }
            if stays.isArchived || stays.mergedInto != nil { throw .invalid(fields: ["intoCustomerId"]) }
            stays.version += 1
            stays.contacts += gone.contacts.map { contact in
                var contact = contact
                contact.isPrimary = false
                return contact
            }
            stays.pets += gone.pets
            if let unpaid = gone.unpaid {
                stays.unpaid = ((stays.unpaid ?? []) + unpaid).sorted { $0.serviceDate < $1.serviceDate }
                gone.unpaid = []
            }
            gone.mergedInto = staysId
            gone.contacts = []
            gone.pets = []
            byId[goneId] = gone
            byId[staysId] = stays
        case .addContact(let id, let contact):
            try edit(client: id) { client throws(APIFailure) in
                if contact.isPrimary { client.contacts.indices.forEach { client.contacts[$0].isPrimary = false } }
                client.contacts.append(ClientContact(id: attempt.key, contact, version: 1))
            }
        case .editContact(let id, let contactId, let version, let contact):
            try edit(client: id) { client throws(APIFailure) in
                guard let place = client.contacts.firstIndex(where: { $0.id == contactId }) else { throw .notFound }
                let before = client.contacts[place]
                if before.version != version { throw .conflict }
                if before.isPrimary, !contact.isPrimary { throw .invalid(fields: ["isPrimary"]) }
                if contact.isPrimary { client.contacts.indices.forEach { client.contacts[$0].isPrimary = false } }
                client.contacts[place] = ClientContact(id: contactId, contact, version: version + 1)
            }
        case .removeContact(let id, let contactId, let version):
            try edit(client: id) { client throws(APIFailure) in
                guard let place = client.contacts.firstIndex(where: { $0.id == contactId }) else { throw .notFound }
                if client.contacts[place].version != version { throw .conflict }
                if client.contacts[place].isPrimary { throw .invalid(fields: ["archived"]) }
                client.contacts[place].isArchived = true
                client.contacts[place].version += 1
            }
        case .recordConsent(let id, let kind, let granted, let source, let contactId):
            try edit(client: id) { client throws(APIFailure) in
                client.consents.append(Consent(kind: kind, granted: granted, source: source, at: attempt.at, contactId: contactId))
            }
        case .sign(let clientId, let versionId, _, let name, _, _, let uploadId):
            try keep(uploadId)
            guard let agreement = script.agreements.first(where: { $0.versionId == versionId }) else {
                throw .invalid(fields: ["agreementVersionId"])
            }
            script.signatures[clientId, default: []].insert(
                AgreementSignature(id: attempt.key, agreementId: agreement.id, versionId: versionId, name: name, at: attempt.at),
                at: 0
            )
        case .editPet(let id, let version, let fields):
            try edit(pet: id) { detail throws(APIFailure) in
                if detail.pet.version != version { throw .conflict }
                detail.pet = PetFacts(detail.pet, fields)
            }
        case .setPetStatus(let id, let version, let status):
            try edit(pet: id) { detail throws(APIFailure) in
                if detail.pet.version != version { throw .conflict }
                detail.pet.version += 1
                detail.pet.status = status
            }
        case .addAlert(let id, let code, let text, let language):
            try edit(pet: id) { detail throws(APIFailure) in
                if code != .other, detail.alerts.contains(where: { $0.alert.code == code }) { throw .invalid(fields: ["code"]) }
                detail.alerts.append(PetAlertRecord(
                    id: attempt.key,
                    alert: PetAlert(code: code, detail: text, detailLanguage: text == nil ? nil : language, translation: nil)
                ))
            }
        case .removeAlert(let id, let alertId):
            try edit(pet: id) { detail throws(APIFailure) in detail.alerts.removeAll { $0.id == alertId } }
        case .setPrices(let id, let prices):
            try edit(pet: id) { detail throws(APIFailure) in detail.prices = prices }
        case .addNote(let id, let kind, let text, let language):
            let note = PetNote(id: attempt.key, kind: kind, text: text, language: language, authorId: "", at: attempt.at)
            script.notes[id, default: []].insert(note, at: 0)
        case .addPhoto(let id, let kind, let uploadId, _):
            try keep(uploadId)
            script.photos[id, default: []].insert(PetPhoto(id: attempt.key, kind: kind, at: attempt.at), at: 0)
        case .addDocument(let id, let kind, let uploadId, let label, let expiresOn):
            try keep(uploadId)
            try edit(pet: id) { detail throws(APIFailure) in
                detail.documents.insert(
                    PetDocument(id: attempt.key, kind: kind, label: label, state: .submitted, expiresOn: expiresOn, addedAt: attempt.at),
                    at: 0
                )
                detail.require(kind, unless: .accepted, now: .submitted)
            }
        case .acceptDocument(let id, let expiresOn):
            try review(id) { document throws(APIFailure) in
                document.expiresOn = expiresOn ?? document.expiresOn
                if document.kind == .vaccinationRecord, document.expiresOn == nil { throw .invalid(fields: ["expiresOn"]) }
                document.state = .accepted
                document.rejectionReason = nil
            }
        case .refuseDocument(let id, let reason):
            try review(id) { document throws(APIFailure) in
                document.state = .rejected
                document.rejectionReason = reason
            }
        }
    }

    private func review(_ documentId: String, _ decide: (inout PetDocument) throws(APIFailure) -> Void) throws(APIFailure) {
        guard let petId = petById.values.first(where: { $0.documents.contains { $0.id == documentId } })?.pet.id else { throw .notFound }
        try edit(pet: petId) { detail throws(APIFailure) in
            guard let place = detail.documents.firstIndex(where: { $0.id == documentId }) else { throw .notFound }
            var document = detail.documents[place]
            try decide(&document)
            detail.documents[place] = document
            detail.require(document.kind, unless: nil, now: document.state)
        }
    }
}

private extension PetDetail {
    mutating func require(_ kind: DocumentKind, unless: DocumentState?, now state: DocumentState) {
        for place in required.indices where required[place].kind == kind && required[place].state != unless {
            required[place].state = state
        }
    }
}

private extension ClientContact {
    init(id: String, _ fields: ContactFields, version: Int) {
        self.init(
            id: id,
            name: fields.name,
            phone: fields.phone,
            email: fields.email,
            channel: fields.channel,
            language: fields.language,
            isPrimary: fields.isPrimary,
            mayPickUp: fields.mayPickUp,
            isEmergency: fields.isEmergency,
            version: version
        )
    }
}

private extension PetFacts {
    init(_ before: PetFacts, _ fields: PetFields) {
        self.init(
            id: before.id,
            clientId: before.clientId,
            name: fields.name,
            species: fields.species,
            size: fields.size,
            breed: fields.breed,
            coat: fields.coat,
            weightGrams: fields.weightGrams,
            birthDate: fields.birthDate,
            isBirthDateApproximate: fields.isBirthDateApproximate,
            status: before.status,
            preferences: fields.preferences,
            preferencesLanguage: fields.preferencesLanguage,
            preferredGroomerId: fields.preferredGroomerId,
            intervalWeeks: fields.intervalWeeks,
            version: before.version + 1
        )
    }
}
#endif
