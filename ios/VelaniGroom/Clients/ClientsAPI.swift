import Foundation

enum Species: String, Hashable, Sendable, CaseIterable {
    case dog, cat, other
}

enum PetStatus: String, Hashable, Sendable, CaseIterable {
    case active, archived, deceased
}

/// How a contact gets the salon's messages.
enum ContactChannel: String, Hashable, Sendable, CaseIterable {
    case sms, whatsapp, email
}

enum ConsentKind: String, Hashable, Sendable, CaseIterable {
    case appointmentMessages, marketingMessages, reportCardPhotos, marketingPhotos

    /// Messages go to one person, so the answer is that person's.
    var isAboutMessages: Bool { self == .appointmentMessages || self == .marketingMessages }
}

/// How the client gave the answer.
enum ConsentSource: String, Hashable, Sendable, CaseIterable {
    case inPerson, phone, written
}

enum DocumentState: String, Hashable, Sendable, CaseIterable {
    case missing, submitted, accepted, rejected, expired
}

enum NoteKind: String, Hashable, Sendable, CaseIterable {
    case instructions, `internal`, condition, incident, reportCard
}

enum PhotoKind: String, Hashable, Sendable, CaseIterable {
    case condition, reportCard
}

enum FilePurpose: String, Hashable, Sendable {
    case document, photo, signature
}

enum SignatureMethod: String, Hashable, Sendable, CaseIterable {
    case onDevice, paper
}

/// The types of file the server takes.
enum FileType: String, Hashable, Sendable, CaseIterable {
    case jpeg = "image/jpeg"
    case png = "image/png"
    case heic = "image/heic"
    case pdf = "application/pdf"
}

/// One page of a list. `next` asks for the page after it.
struct ListPage<Item: Equatable & Sendable>: Equatable, Sendable {
    var items: [Item]
    var next: String?
}

/// A pet as lists show it.
struct PetRow: Hashable, Identifiable, Sendable {
    let id: String
    var name: String
    var species: Species
    var size: PetSize
    var status: PetStatus = .active
    var alerts: [PetAlert.Code] = []
}

/// A client in the list.
struct ClientRow: Hashable, Identifiable, Sendable {
    let id: String
    var name: String
    var isArchived = false
    var phone: String?
    var pets: [PetRow] = []
}

struct ClientContact: Hashable, Identifiable, Sendable {
    let id: String
    var name: String
    var phone: String?
    var email: String?
    var channel: ContactChannel?
    var language: AppLanguage
    var isPrimary: Bool
    var mayPickUp: Bool
    var isEmergency: Bool
    var isArchived = false
    var version: Int
}

/// The latest answer to one question about messages or photos.
struct Consent: Hashable, Sendable {
    var kind: ConsentKind
    var granted: Bool
    var source: ConsentSource
    var at: Date
    var contactId: String?
    var petId: String?
}

/// A visit the pet went home from with money still owed.
struct UnpaidVisit: Equatable, Identifiable, Sendable {
    let id: String
    /// "2026-12-24".
    var serviceDate: String
    var petName: String
    var dueCents: Int
}

/// A household in full.
struct ClientDetail: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var isArchived = false
    /// Set when this client was merged into another one, which took over everything.
    var mergedInto: String?
    var version: Int
    var contacts: [ClientContact]
    var pets: [PetRow]
    var noShows = 0
    var consents: [Consent] = []
    /// The oldest first. Nil for a groomer, who does not see what a household owes.
    var unpaid: [UnpaidVisit]?
}

struct PetFacts: Equatable, Identifiable, Sendable {
    let id: String
    var clientId: String
    var name: String
    var species: Species
    var size: PetSize
    var breed: String?
    var coat: String?
    var weightGrams: Int?
    /// "2021-04-30".
    var birthDate: String?
    var isBirthDateApproximate = false
    var status: PetStatus = .active
    var preferences: String?
    var preferencesLanguage: AppLanguage?
    var preferencesTranslation: String?
    var preferredGroomerId: String?
    var intervalWeeks: Int?
    var version: Int
}

/// An alert on a pet's own page, where it can be removed.
struct PetAlertRecord: Equatable, Identifiable, Sendable {
    let id: String
    var alert: PetAlert
}

/// This pet's own price or time for a service, instead of the catalog's.
struct PetPrice: Hashable, Sendable {
    var serviceId: String
    var priceCents: Int?
    var minutes: Int?
}

struct PetDocument: Equatable, Identifiable, Sendable {
    let id: String
    var kind: DocumentKind
    var label: String?
    var state: DocumentState
    /// "2027-04-30".
    var expiresOn: String?
    var rejectionReason: String?
    var addedAt: Date
}

/// One kind of document the salon requires, and where it stands.
struct RequiredPaper: Equatable, Sendable {
    var kind: DocumentKind
    var state: DocumentState
}

struct PetDetail: Equatable, Sendable {
    var pet: PetFacts
    var alerts: [PetAlertRecord] = []
    var prices: [PetPrice] = []
    var documents: [PetDocument] = []
    var required: [RequiredPaper] = []
}

struct PetNote: Equatable, Identifiable, Sendable {
    let id: String
    var kind: NoteKind
    var text: String
    var language: AppLanguage
    var translation: String?
    var authorId: String
    var at: Date
}

struct PetPhoto: Equatable, Identifiable, Sendable {
    let id: String
    var kind: PhotoKind
    var at: Date
}

/// A visit that ended.
struct PastVisit: Equatable, Sendable {
    var visitId: String
    /// "2026-12-24".
    var serviceDate: String
    var outcome: ServiceOutcome?
    var services: [TwoNames]
}

/// What a groomer reads before grooming: how the last visits went.
struct GroomCard: Equatable, Sendable {
    var latest: PastVisit?
    /// Newest first.
    var earlier: [PastVisit] = []
}

/// An agreement in the salon's own words, as it reads now.
struct AgreementToSign: Equatable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var isRequired: Bool
    /// Nobody is asked to sign it any more.
    var isRetired = false
    /// Names the text the client reads. A signature is for this text.
    var versionId: String
    var text: TwoNames
}

/// Somebody's signature under one text of an agreement.
struct AgreementSignature: Equatable, Identifiable, Sendable {
    let id: String
    var agreementId: String
    var versionId: String
    /// Set when it covers one pet and not the whole household.
    var petId: String?
    var name: String
    var at: Date
}

struct PricedService: Equatable, Identifiable, Sendable {
    struct Price: Equatable, Sendable {
        var size: PetSize
        var fromCents: Int
        var toCents: Int
    }

    let id: String
    var name: TwoNames
    var prices: [Price]
}

// MARK: What staff write

struct ContactFields: Hashable, Sendable {
    var name: String
    var phone: String?
    var email: String?
    var channel: ContactChannel?
    var language: AppLanguage
    var isPrimary: Bool
    var mayPickUp: Bool
    var isEmergency: Bool
}

struct NewPet: Hashable, Sendable {
    let id: String
    var name: String
    var species: Species
    var size: PetSize
}

struct NewClient: Hashable, Sendable {
    struct Contact: Hashable, Sendable {
        let id: String
        var phone: String
        var language: AppLanguage
        var channel: ContactChannel?
    }

    let id: String
    var name: String
    var contact: Contact
    var pet: NewPet
}

struct CreatedClient: Equatable, Sendable {
    var client: ClientDetail
    /// Other clients with the same phone or email.
    var duplicates: [ClientRow]
}

struct PetFields: Hashable, Sendable {
    var name: String
    var species: Species
    var size: PetSize
    var breed: String?
    var coat: String?
    var weightGrams: Int?
    var birthDate: String?
    var isBirthDateApproximate: Bool
    var preferences: String?
    var preferencesLanguage: AppLanguage?
    var preferredGroomerId: String?
    var intervalWeeks: Int?
}

/// One change to a client, a pet or their records.
enum ClientsChange: Hashable, Sendable {
    case renameClient(clientId: String, version: Int, name: String)
    case archiveClient(clientId: String, version: Int, archived: Bool)
    /// Everything `clientId` has moves to `intoId`, and `clientId` is gone.
    case mergeClient(clientId: String, intoId: String)
    case addContact(clientId: String, contact: ContactFields)
    case editContact(clientId: String, contactId: String, version: Int, contact: ContactFields)
    case removeContact(clientId: String, contactId: String, version: Int)
    case recordConsent(clientId: String, consent: ConsentKind, granted: Bool, source: ConsentSource, contactId: String?)
    case sign(
        clientId: String, versionId: String, contactId: String?, name: String,
        language: AppLanguage, method: SignatureMethod, uploadId: String
    )
    case editPet(petId: String, version: Int, pet: PetFields)
    case setPetStatus(petId: String, version: Int, status: PetStatus)
    case addAlert(petId: String, code: PetAlert.Code, detail: String?, language: AppLanguage)
    case removeAlert(petId: String, alertId: String)
    case setPrices(petId: String, prices: [PetPrice])
    case addNote(petId: String, note: NoteKind, text: String, language: AppLanguage)
    case addPhoto(petId: String, photo: PhotoKind, uploadId: String, visitId: String?)
    case addDocument(petId: String, document: DocumentKind, uploadId: String, label: String?, expiresOn: String?)
    case acceptDocument(documentId: String, expiresOn: String?)
    case refuseDocument(documentId: String, reason: String)
}

/// Where one file goes, and the headers that have to go with it exactly as they are.
struct UploadTicket: Equatable, Sendable {
    var url: URL
    var headers: [String: String]
    var expiresAt: Date
}

enum FileRef: Hashable, Sendable {
    case document(String)
    case photo(String)
}

/// Whose visits to read.
enum VisitsOf: Hashable, Sendable {
    case client(String)
    case pet(String)
}

/// What the app asks the server about clients, their pets and their files.
protocol ClientsAPI: Sendable {
    func clients(matching search: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<ClientRow>
    func client(_ id: String, of businessId: String) async throws(APIFailure) -> ClientDetail
    /// Every visit of a client or a pet, in drop-off order.
    func visits(_ of: VisitsOf, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<DayVisit>
    /// Every agreement, with the ones that are no longer signed.
    func agreements(of businessId: String) async throws(APIFailure) -> [AgreementToSign]
    /// What a household signed, the newest first. Only the office reads it.
    func signatures(_ clientId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<AgreementSignature>
    func services(of businessId: String) async throws(APIFailure) -> [PricedService]
    func pet(_ id: String, of businessId: String) async throws(APIFailure) -> PetDetail
    func groomCard(_ petId: String, of businessId: String) async throws(APIFailure) -> GroomCard
    func notes(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetNote>
    /// A pet's photos, the newest first.
    func photos(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetPhoto>
    /// A private address that opens one file for a few minutes.
    func fileAddress(_ file: FileRef, of businessId: String) async throws(APIFailure) -> URL
    func createClient(_ client: NewClient, of businessId: String, attempt: Attempt) async throws(APIFailure) -> CreatedClient
    func addPet(_ pet: NewPet, to clientId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> PetRow
    func apply(_ change: ClientsChange, of businessId: String, attempt: Attempt) async throws(APIFailure)
    func openUpload(_ id: String, for purpose: FilePurpose, type: FileType, size: Int, of businessId: String) async throws(APIFailure) -> UploadTicket
    /// Sends the file's bytes to the salon's private storage. `onProgress` gets a share from 0 to 1.
    func sendFile(_ data: Data, to ticket: UploadTicket, onProgress: @escaping @Sendable (Double) -> Void) async throws(APIFailure)
}

/// Stands in where none of it is needed.
struct NoClients: ClientsAPI {
    func clients(matching search: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<ClientRow> { throw .notFound }
    func client(_ id: String, of businessId: String) async throws(APIFailure) -> ClientDetail { throw .notFound }
    func visits(_ of: VisitsOf, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<DayVisit> { throw .notFound }
    func agreements(of businessId: String) async throws(APIFailure) -> [AgreementToSign] { throw .notFound }
    func signatures(_ clientId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<AgreementSignature> { throw .notFound }
    func services(of businessId: String) async throws(APIFailure) -> [PricedService] { throw .notFound }
    func pet(_ id: String, of businessId: String) async throws(APIFailure) -> PetDetail { throw .notFound }
    func groomCard(_ petId: String, of businessId: String) async throws(APIFailure) -> GroomCard { throw .notFound }
    func notes(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetNote> { throw .notFound }
    func photos(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetPhoto> { throw .notFound }
    func fileAddress(_ file: FileRef, of businessId: String) async throws(APIFailure) -> URL { throw .notFound }
    func createClient(_ client: NewClient, of businessId: String, attempt: Attempt) async throws(APIFailure) -> CreatedClient { throw .notFound }
    func addPet(_ pet: NewPet, to clientId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> PetRow { throw .notFound }
    func apply(_ change: ClientsChange, of businessId: String, attempt: Attempt) async throws(APIFailure) { throw .notFound }
    func openUpload(_ id: String, for purpose: FilePurpose, type: FileType, size: Int, of businessId: String) async throws(APIFailure) -> UploadTicket { throw .notFound }
    func sendFile(_ data: Data, to ticket: UploadTicket, onProgress: @escaping @Sendable (Double) -> Void) async throws(APIFailure) { throw .notFound }
}
