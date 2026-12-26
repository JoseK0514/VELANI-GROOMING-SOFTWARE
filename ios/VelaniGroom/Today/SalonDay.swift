import Foundation

/// One place where the salon works. A day is read for one location.
struct SalonLocation: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    /// The IANA name, such as "America/Puerto_Rico". The salon's day follows it, wherever the phone is.
    var timeZoneId: String

    var timeZone: TimeZone { TimeZone(identifier: timeZoneId) ?? .current }
}

/// A person who works at the salon, as far as Today needs to know them.
struct StaffMember: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var isGroomer: Bool
    /// Owners accept what costs less than was agreed, so the app can say who to ask.
    var isOwner = false
}

struct PersonRef: Equatable, Sendable {
    let id: String
    var name: String
}

/// A name the salon wrote in both languages, such as a service.
struct TwoNames: Equatable, Codable, Sendable {
    var en: String
    var es: String

    func text(in language: AppLanguage) -> String {
        language == .es ? es : en
    }
}

/// Where a visit stands. The server moves it; the app only reads it here.
enum VisitStatus: String, Equatable, Codable, Sendable, CaseIterable {
    case scheduled
    case checkedIn
    case inProgress
    case ready
    case completed
    case cancelled
    case noShow
}

/// Something staff must know before they handle the pet.
struct PetAlert: Equatable, Sendable {
    enum Code: String, Equatable, Sendable, CaseIterable {
        case bites, nervous, aggressiveWithDogs, escapeRisk, sensitiveHandling, senior
        case heartCondition, seizures, allergies, skinCondition, jointPain, other
    }

    var code: Code
    /// What the salon wrote, in the language they wrote it.
    var detail: String?
    var detailLanguage: AppLanguage?
    /// The automatic translation of `detail` into the other language.
    var translation: String?

    /// The note for a reader of this language: the translation first when
    /// the salon wrote it in the other language, with the original under it.
    func note(for language: AppLanguage) -> (main: String, original: String?)? {
        guard let detail, !detail.isEmpty else { return nil }
        return Self.note(detail, written: detailLanguage, translation: translation, for: language)
    }

    /// Any text of the salon, by the same rule.
    static func note(
        _ text: String, written: AppLanguage?, translation: String?, for language: AppLanguage
    ) -> (main: String, original: String?) {
        guard let written, written != language, let translation, !translation.isEmpty else { return (text, nil) }
        return (translation, text)
    }
}

extension PetAlert.Code {
    /// What can hurt the pet, another pet or a person, in the order it matters.
    /// A row carries these before anyone touches the pet.
    static let critical: [PetAlert.Code] = [.bites, .aggressiveWithDogs, .escapeRisk, .heartCondition, .seizures, .allergies]
}

extension [PetAlert] {
    /// Every alert, the critical ones first. The rest keep the order the salon wrote them in.
    var inUrgency: [PetAlert] {
        critical + filter { !PetAlert.Code.critical.contains($0.code) }
    }

    var critical: [PetAlert] {
        PetAlert.Code.critical.flatMap { code in filter { $0.code == code } }
    }
}

/// One pet's visit on one day: a row on Today.
struct DayVisit: Equatable, Identifiable, Sendable {
    let id: String
    var status: VisitStatus
    /// When the latest status change happened. For a visit nobody has moved yet, when it was booked.
    var statusSince: Date
    var dropOffFrom: Date
    /// The same as `dropOffFrom` for an exact time; later for a window.
    var dropOffTo: Date
    var expectedPickupAt: Date
    var petId: String
    var petName: String
    var petSize: PetSize
    var breed: String?
    /// A photo to know the pet by, when it has one. Its file is fetched through a short-lived address.
    var photoId: String?
    var alerts: [PetAlert] = []
    var customerId: String
    var customerName: String
    var groomer: PersonRef?
    var bather: PersonRef?
    var services: [TwoNames]
    var quotedFromCents: Int
    var quotedToCents: Int
    var isConfirmed: Bool
    var isPriceAccepted: Bool
    var dueCents: Int
    /// What the server lets this person do to the visit now. The app offers nothing else.
    var steps: Set<VisitStep> = []
}

/// A step of a visit, as the server names the ones a person may take.
enum VisitStep: String, Equatable, Sendable, CaseIterable {
    case checkIn
    case acceptPrice
    case start
    case markReady
    case pickUp
    case cancel
    case markNoShow
    case reschedule
    case changeServices
    case returnToGrooming
    case lowerPrice
}

/// How full the location is.
struct Occupancy: Equatable, Sendable {
    /// How many pets the location can hold.
    var holdingPlaces: Int
    /// Places taken right now by pets that are checked in and not yet picked up.
    var occupiedPlaces: Int

    enum Level: Equatable, Sendable { case room, full, over }

    var level: Level {
        if occupiedPlaces > holdingPlaces { .over } else if occupiedPlaces == holdingPlaces { .full } else { .room }
    }
}

/// One thing on the day that needs a person.
struct AttentionItem: Equatable, Sendable {
    enum Kind: String, Equatable, Sendable, CaseIterable {
        // Most urgent first. Today lists them in this order.
        case stillHereAfterClosing
        case messageNotSent
        case groomerLeft
        case changeToReview
        case notConfirmed
    }

    var kind: Kind
    /// The visit it is about, when there is one.
    var visitId: String?
    /// The visit itself, for one that can be on a later day.
    var visit: DayVisit?
}

/// Everything Today shows for one location on one date.
struct SalonDay: Equatable, Sendable {
    /// The date as the server names it, such as "2026-12-24".
    var serviceDate: String
    /// In drop-off order.
    var visits: [DayVisit]
    var occupancy: Occupancy
    var attention: [AttentionItem]
}

/// One visit in full: what the visit screen shows.
struct VisitDetail: Equatable, Sendable {
    var visit: DayVisit
    var contacts: [VisitContact]
    /// Every status change, oldest first.
    var events: [VisitEvent]
    /// The total the customer accepted, once they have.
    var acceptedTotalCents: Int?
    /// What that total is made of, so a price agreed again starts from it.
    var acceptedLines: [AcceptedPrice.Line] = []
    /// Who accepted the price in force, how and when.
    var acceptance: Acceptance?
    /// What the pet's groom card says to do, and when it was written.
    var groomPreference: GroomPreference?
    var missingAgreements: [TwoNames]
    var missingDocuments: [DocumentKind]
    var cancellationReason: String?
    /// What was booked, each with the range quoted for this pet.
    var services: [BookedService] = []
    /// What was paid so far, and who took the pet.
    var money: VisitMoney?
}

/// The price a client said yes to, as the server keeps it.
struct Acceptance: Equatable, Sendable {
    /// The key of the try that recorded it.
    let id: String
    var by: String
    var method: AcceptanceMethod
    var at: Date
}

/// How this pet is groomed, whatever the visit.
struct GroomPreference: Equatable, Sendable {
    var text: String
    var language: AppLanguage
    /// The automatic translation of `text` into the other language.
    var translation: String?
    var writtenAt: Date
}

/// One service on a visit and the range it was quoted at when it was booked.
struct BookedService: Equatable, Codable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var fromCents: Int
    var toCents: Int
    var isAddOn = false
}

/// An extra charge from the salon's price list, such as matting.
struct Surcharge: Equatable, Codable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var amountCents: Int
}

/// How the grooming ended.
enum ServiceOutcome: String, Equatable, Codable, Sendable, CaseIterable {
    case complete
    case partial
    case notPerformed
}

/// How the client said yes to the price.
enum AcceptanceMethod: String, Equatable, Codable, Sendable, CaseIterable {
    case inPerson
    case phone
    case message
}

/// A step that moves a visit forward, or takes one back.
enum VisitChange: Equatable, Codable, Sendable {
    case checkIn
    /// The reason stays in the visit's history.
    case undoCheckIn(reason: String)
    /// An owner gives a reason to start while something required is missing.
    case start(exceptionReason: String?)
    case markReady(outcome: ServiceOutcome, reason: String?)
    /// A ready pet needs more work. The reason stays in the visit's history.
    case returnToGrooming(reason: String)
}

/// The price a client accepted, line by line.
struct AcceptedPrice: Equatable, Codable, Sendable {
    enum Line: Equatable, Codable, Sendable {
        case service(id: String, cents: Int)
        /// The server keeps a reason with every extra charge. The app sends the charge's name.
        case surcharge(id: String, cents: Int, reason: String)
        /// What an owner takes off, as cents below zero.
        case discount(cents: Int, reason: String)

        var cents: Int {
            switch self {
            case .service(_, let cents), .surcharge(_, let cents, _), .discount(let cents, _): cents
            }
        }
    }

    var lines: [Line]
    /// The listed contact who accepted, when it was one.
    var contactId: String?
    var acceptedBy: String
    var method: AcceptanceMethod
}

/// One try at a change. The server applies a try once, however often it arrives,
/// so a try that got no answer can be sent again as it is.
struct Attempt: Equatable, Codable, Sendable {
    /// A UUID. It names the try to the server.
    let key: String
    /// When the person did it, which can be before the server hears of it.
    let at: Date

    init(key: String = UUID().uuidString.lowercased(), at: Date) {
        self.key = key
        self.at = at
    }
}

/// Where a visit stands when someone else changed it first.
struct StatusConflict: Equatable, Sendable {
    var status: VisitStatus
    /// Who changed it last, when the server said.
    var byName: String?
    var at: Date?
}

struct VisitContact: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var phone: String?
    var isPrimary: Bool
    var mayPickUp: Bool
}

struct VisitEvent: Equatable, Identifiable, Sendable {
    let id: String
    var status: VisitStatus
    /// Where the visit stood before. Nil for the first entry.
    var from: VisitStatus?
    /// When it happened, which can be earlier than when it was recorded.
    var at: Date
    var actorId: String
    /// Set when this entry corrects an earlier one.
    var correctionReason: String?
    /// When the server heard of it.
    var recordedAt: Date?
}

enum DocumentKind: String, Equatable, Sendable, CaseIterable {
    case vaccinationRecord
    case other
}

/// The groups Today sorts the day into, in the order it shows them.
enum DayGroup: Int, Equatable, Sendable, CaseIterable {
    case arriving
    case inSalon
    case ready
    case done
    case noShows
    case cancelled

    init(_ status: VisitStatus) {
        switch status {
        case .scheduled: self = .arriving
        case .checkedIn, .inProgress: self = .inSalon
        case .ready: self = .ready
        case .completed: self = .done
        case .noShow: self = .noShows
        case .cancelled: self = .cancelled
        }
    }
}
