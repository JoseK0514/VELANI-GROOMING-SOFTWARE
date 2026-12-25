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
}

struct PersonRef: Equatable, Sendable {
    let id: String
    var name: String
}

/// A name the salon wrote in both languages, such as a service.
struct TwoNames: Equatable, Sendable {
    var en: String
    var es: String

    func text(in language: AppLanguage) -> String {
        language == .es ? es : en
    }
}

/// Where a visit stands. The server moves it; the app only reads it here.
enum VisitStatus: String, Equatable, Sendable, CaseIterable {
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
        guard let detailLanguage, detailLanguage != language, let translation, !translation.isEmpty else {
            return (detail, nil)
        }
        return (translation, detail)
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
    var petName: String
    var alerts: [PetAlert] = []
    var customerName: String
    var groomer: PersonRef?
    var bather: PersonRef?
    var services: [TwoNames]
    var quotedFromCents: Int
    var quotedToCents: Int
    var isConfirmed: Bool
    var isPriceAccepted: Bool
    var dueCents: Int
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
        case changeToReview
        case notConfirmed
    }

    var kind: Kind
    /// The visit it is about, when there is one.
    var visitId: String?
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
    var missingAgreements: [TwoNames]
    var missingDocuments: [DocumentKind]
    var cancellationReason: String?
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
