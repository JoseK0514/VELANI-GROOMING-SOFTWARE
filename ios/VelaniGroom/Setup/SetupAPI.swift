import Foundation

/// The salon's own settings.
struct SalonSettings: Equatable, Sendable {
    var name: String
    /// For a client whose own language is not known yet.
    var language: AppLanguage
    var offersWindows: Bool
    var offersExactTimes: Bool
    var largeDogsCountDouble: Bool
    var commissionAfterDiscounts: Bool
    var requiresVaccinationRecord: Bool
    /// Nil means no limit.
    var noShowLimit: Int?
    var version: Int
}

/// One day the salon opens. 0 is Sunday. Times are "HH:MM" on the salon's clock.
struct DayHours: Equatable, Sendable {
    var weekday: Int
    var opensAt: String
    var closesAt: String
}

/// A window clients can choose to arrive in. The same windows hold every day the salon opens.
struct DropOffWindow: Equatable, Identifiable, Sendable {
    let id: String
    var opensAt: String
    var closesAt: String
}

struct SetupLocation: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var timeZoneId: String
    /// How many pets it can hold at once.
    var places: Int
    var address: String?
    var phone: String?
    var isArchived = false
    var version: Int
    var hours: [DayHours] = []
    var windows: [DropOffWindow] = []

    var timeZone: TimeZone { TimeZone(identifier: timeZoneId) ?? .current }
}

/// The sizes the server prices a service by, smallest first.
enum PetSize: String, Equatable, Sendable, CaseIterable {
    case small, medium, large, extraLarge
}

/// What a service costs for one size of pet. Equal ends are one fixed price.
struct SizePrice: Equatable, Sendable {
    var size: PetSize
    var fromCents: Int
    var toCents: Int
}

enum ServiceKind: String, Equatable, Sendable, CaseIterable {
    case main, addOn
}

struct SalonService: Equatable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var kind: ServiceKind
    var bathMinutes: Int
    var finishMinutes: Int
    /// A size without a price is a size the service is not offered for.
    var prices: [SizePrice]
    var isRetired = false
    var version: Int
}

struct ExtraCharge: Equatable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var amountCents: Int
    var isRetired = false
    var version: Int
}

enum AgreementKind: String, Equatable, Sendable, CaseIterable {
    case mattedPetRelease, emergencyVetAuthorization, photoConsent, cancellationPolicy, other
}

struct SalonAgreement: Equatable, Identifiable, Sendable {
    let id: String
    var kind: AgreementKind
    var name: TwoNames
    /// Grooming cannot start until it is signed.
    var isRequired: Bool
    var isRetired = false
    var version: Int
    /// The text in force: its id, its number, and the words in both languages.
    var textId: String
    var number: Int
    var text: TwoNames
}

struct Shift: Equatable, Identifiable, Sendable {
    let id: String
    var locationId: String
    var weekday: Int
    var startsAt: String
    var endsAt: String
}

enum MemberStatus: String, Equatable, Sendable {
    case invited, active, removed
}

struct TeamMember: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var email: String
    var status: MemberStatus
    /// When the email that says they were invited last went out.
    var invitationSentAt: Date?
    var roles: Roles
    /// Nil means no limit.
    var maxPetsPerDay: Int?
    var maxPetsAtOnce: Int?
    /// Hundredths of a percent: 4000 is 40%.
    var commissionBps: Int?
    var version: Int
    var shifts: [Shift] = []
    var serviceIds: [String] = []
}

/// Whole days a person is away. Days are "YYYY-MM-DD" on the salon's calendar.
struct TimeOff: Equatable, Identifiable, Sendable {
    let id: String
    var memberId: String
    var firstDay: String
    var lastDay: String
    var note: String?
}

/// Everything the salon has set up, as the server last described it.
struct SetupBook: Equatable, Sendable {
    var salon: SalonSettings
    var locations: [SetupLocation]
    var services: [SalonService] = []
    var charges: [ExtraCharge] = []
    var agreements: [SalonAgreement] = []
    /// The people whose details this person may see: everyone for an owner and front desk, only themselves for a groomer.
    var members: [TeamMember]
    var timeOff: [TimeOff] = []
}

/// One change to what the salon has set up. A change to something that exists
/// carries all of it, with the version it was read at, so the server refuses
/// it when someone else changed the same thing first.
enum SetupChange: Equatable, Sendable {
    case salon(SalonSettings)
    case location(SetupLocation)
    /// The full week. A day that is left out is a day the salon is closed.
    case hours(locationId: String, version: Int, [DayHours])
    case windows(locationId: String, version: Int, [DropOffWindow])
    case newService(SalonService)
    case service(SalonService)
    case newCharge(ExtraCharge)
    case charge(ExtraCharge)
    case newAgreement(SalonAgreement)
    case agreement(SalonAgreement)
    /// A new text. Copies signed before keep the text they were signed with.
    case agreementText(agreementId: String, textId: String, TwoNames)
    case invite(TeamMember)
    /// Emails an invited person that their invitation is waiting.
    case invitation(memberId: String)
    case member(TeamMember)
    /// The person's full week, at every location.
    case shifts(memberId: String, version: Int, [Shift])
    case performs(memberId: String, version: Int, serviceIds: [String])
    case timeOff(TimeOff)
    case endTimeOff(id: String)

    /// Which change it is, without what it carries.
    enum Kind: Hashable, Sendable {
        case salon, location, hours, windows, newService, service, newCharge, charge
        case newAgreement, agreement, agreementText, invite, invitation, member, shifts, performs, timeOff, endTimeOff
    }

    var kind: Kind {
        switch self {
        case .salon: .salon
        case .location: .location
        case .hours: .hours
        case .windows: .windows
        case .newService: .newService
        case .service: .service
        case .newCharge: .newCharge
        case .charge: .charge
        case .newAgreement: .newAgreement
        case .agreement: .agreement
        case .agreementText: .agreementText
        case .invite: .invite
        case .invitation: .invitation
        case .member: .member
        case .shifts: .shifts
        case .performs: .performs
        case .timeOff: .timeOff
        case .endTimeOff: .endTimeOff
        }
    }

    /// The location or person whose version this change raises.
    var holder: String? {
        switch self {
        case .hours(let locationId, _, _), .windows(let locationId, _, _): locationId
        case .invite(let member), .member(let member): member.id
        case .shifts(let memberId, _, _), .performs(let memberId, _, _): memberId
        default: nil
        }
    }

    /// The same change to hours, windows, shifts or services, made from another version.
    func from(version: Int) -> SetupChange {
        switch self {
        case .hours(let locationId, _, let hours): .hours(locationId: locationId, version: version, hours)
        case .windows(let locationId, _, let windows): .windows(locationId: locationId, version: version, windows)
        case .shifts(let memberId, _, let shifts): .shifts(memberId: memberId, version: version, shifts)
        case .performs(let memberId, _, let serviceIds): .performs(memberId: memberId, version: version, serviceIds: serviceIds)
        default: self
        }
    }
}

/// Visits that still name a person, which keep them from being removed.
struct ComingVisits: Equatable, Sendable {
    var count: Int
    /// The day of the first one.
    var nextDay: String
}

/// What the app asks the server about the salon's settings, services and staff.
protocol SetupAPI: Sendable {
    /// - Parameter today: The day from which days off are read, given a location's zone.
    func book(of businessId: String, today: @escaping @Sendable (TimeZone) -> String) async throws(APIFailure) -> SetupBook
    /// Answers with the version of what the change left behind, for the next change to the same thing.
    func apply(_ change: SetupChange, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int?
    /// Takes a person off the team. Answers with the visits that stand in the way, or nil when they are removed.
    func remove(_ memberId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> ComingVisits?
}

/// Stands in where none of it is needed. Every call fails.
struct NoSetup: SetupAPI {
    func book(of businessId: String, today: @escaping @Sendable (TimeZone) -> String) async throws(APIFailure) -> SetupBook {
        throw .noAnswer
    }
    func apply(_ change: SetupChange, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int? {
        throw .noAnswer
    }
    func remove(_ memberId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> ComingVisits? {
        throw .noAnswer
    }
}

/// A year on from a day written "YYYY-MM-DD".
func yearAfter(_ day: String) -> String {
    let next = "\((Int(day.prefix(4)) ?? 0) + 1)\(day.dropFirst(4))"
    return next.hasSuffix("-02-29") ? "\(next.prefix(5))02-28" : next
}
