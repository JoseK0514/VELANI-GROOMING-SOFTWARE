import Foundation
import Observation

private func newId() -> String { UUID().uuidString.lowercased() }

/// The new-client form: the client with one pet, then the answers about
/// messages and photos.
///
/// The client is saved first. When an answer does not go through after that,
/// the client stays saved and only the answers are sent again.
@MainActor
@Observable
final class NewClientModel {
    struct Created: Equatable {
        var client: ClientDetail
        var pet: PetRow
    }

    var draft: ClientDraft {
        didSet {
            if ClientEntry.phoneNumber(draft.phone) != checked { matches = [] }
        }
    }

    /// Clients who already have the phone number in the form.
    private(set) var matches: [ClientRow]
    /// The client, once the server confirmed it.
    private(set) var created: Created?
    let salon: Membership
    let sender: ClientsSender

    @ObservationIgnored private let session: Session
    /// One client per form. A second try after a lost answer cannot make another.
    @ObservationIgnored private let clientId = newId()
    @ObservationIgnored private let contactId = newId()
    @ObservationIgnored private let petId = newId()
    @ObservationIgnored private var checked: String?
    @ObservationIgnored private var answered: Set<ConsentKind> = []

    init(
        session: Session,
        salon: Membership,
        draft: ClientDraft = ClientDraft(),
        matches: [ClientRow] = [],
        created: Created? = nil,
        now: @escaping () -> Date = Date.init
    ) {
        self.session = session
        self.salon = salon
        self.draft = draft
        self.matches = matches
        self.created = created
        self.checked = matches.isEmpty ? nil : ClientEntry.phoneNumber(draft.phone)
        self.sender = ClientsSender(session: session, now: now)
    }

    /// A number is on the way but not whole yet, or not a number.
    var isPhoneWrong: Bool {
        ClientEntry.filled(draft.phone) != nil && ClientEntry.phoneNumber(draft.phone) == nil
    }

    var canSave: Bool { created != nil || wanted != nil }

    private var wanted: NewClient? { draft.client(id: clientId, contactId: contactId, petId: petId) }

    /// Looks for clients with this phone number. A check that fails says
    /// nothing: the server compares again when the client is saved.
    func checkPhone() async {
        let phone = ClientEntry.phoneNumber(draft.phone)
        guard phone != checked else { return }
        checked = phone
        guard let phone else { return }
        do {
            let found = try await session.desk.clients.samePhone(phone, of: salon.businessId)
            guard checked == phone else { return }
            matches = found.filter { $0.id != clientId }
        } catch {
            if checked == phone { checked = nil }
            if error == .signedOut { session.expire() }
        }
    }

    /// True once the client and every answer are saved.
    func save() async -> Bool {
        if created == nil {
            guard await saveClient() else { return false }
        }
        return await saveAnswers()
    }

    private func saveClient() async -> Bool {
        guard let wanted else { return false }
        let clients = session.desk.clients
        let businessId = salon.businessId
        let sent = await sender.send(.addingClient, wanted) { attempt throws(APIFailure) in
            do throws(APIFailure) {
                return try await clients.createClient(wanted, of: businessId, attempt: attempt).client
            } catch {
                // An earlier try did arrive, and its answer was lost. That client is this one.
                guard case .invalid(let fields) = error, fields.contains("id") else { throw error }
                return try await clients.client(wanted.id, of: businessId)
            }
        }
        guard case .saved(let client) = sent, let pet = client.pets.first(where: { $0.id == petId }) ?? client.pets.first else { return false }
        created = Created(client: client, pet: pet)
        return true
    }

    /// The answers that are left to save. The photo question covers the report card and the salon's own posts.
    private var changes: [(kind: ConsentKind, change: ClientsChange)] {
        var answers: [(ConsentKind, Bool, String?)] = []
        if draft.messages != .notAsked { answers.append((.appointmentMessages, draft.messages == .yes, contactId)) }
        if draft.photos != .notAsked {
            answers.append((.reportCardPhotos, draft.photos == .yes, nil))
            answers.append((.marketingPhotos, draft.photos == .yes, nil))
        }
        return answers.filter { !answered.contains($0.0) }.map { kind, granted, contactId in
            (kind, .recordConsent(clientId: clientId, consent: kind, granted: granted, source: .inPerson, contactId: contactId))
        }
    }

    private func saveAnswers() async -> Bool {
        let clients = session.desk.clients
        let businessId = salon.businessId
        for (kind, change) in changes {
            let sent = await sender.send(.savingAnswers, change) { attempt throws(APIFailure) in
                try await clients.apply(change, of: businessId, attempt: attempt)
            }
            guard case .saved = sent else { return false }
            answered.insert(kind)
        }
        return true
    }
}

/// The form that adds a pet to a client.
@MainActor
@Observable
final class NewPetModel {
    var draft: PetDraft
    private(set) var created: PetRow?
    let salon: Membership
    let clientId: String
    let sender: ClientsSender

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let petId = newId()

    init(session: Session, salon: Membership, clientId: String, draft: PetDraft = PetDraft(), now: @escaping () -> Date = Date.init) {
        self.session = session
        self.salon = salon
        self.clientId = clientId
        self.draft = draft
        self.sender = ClientsSender(session: session, now: now)
    }

    var canSave: Bool { draft.pet(id: petId) != nil }

    func save() async -> Bool {
        guard let wanted = draft.pet(id: petId) else { return false }
        let clients = session.desk.clients
        let businessId = salon.businessId
        let clientId = clientId
        let sent = await sender.send(.addingPet, wanted) { attempt throws(APIFailure) in
            do throws(APIFailure) {
                return try await clients.addPet(wanted, to: clientId, of: businessId, attempt: attempt)
            } catch {
                guard case .invalid(let fields) = error, fields.contains("id") else { throw error }
                let pet = try await clients.pet(wanted.id, of: businessId).pet
                return PetRow(id: pet.id, name: pet.name, species: pet.species, size: pet.size, status: pet.status)
            }
        }
        guard case .saved(let pet) = sent else { return false }
        created = pet
        return true
    }
}
