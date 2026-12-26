import Foundation

/// One location, as far as booking needs to know it. Times of day are the salon's, such as "08:00".
struct BookingLocation: Equatable, Identifiable, Sendable {
    struct Window: Equatable, Sendable {
        let id: String
        var opensAt: String
        var closesAt: String
    }

    struct Hours: Equatable, Sendable {
        /// 0 is Sunday.
        var weekday: Int
        var opensAt: String
        var closesAt: String
    }

    let id: String
    var name: String
    var timeZoneId: String
    var holdingPlaces: Int
    var dropOffWindows: [Window]
    /// A weekday that is missing is a day the salon is closed.
    var hours: [Hours]

    var timeZone: TimeZone { TimeZone(identifier: timeZoneId) ?? .gmt }
}

struct PriceRange: Equatable, Sendable {
    var fromCents: Int
    var toCents: Int
}

struct BookableService: Equatable, Identifiable, Sendable {
    let id: String
    var name: TwoNames
    var isAddOn: Bool
    /// What the salon charges for each size. A size that is missing has no price.
    var prices: [HouseholdPet.Size: PriceRange]

    /// What it costs for this pet, as the salon wrote it. Nil when the salon has no price for it.
    func price(for size: HouseholdPet.Size, file: PetFile?) -> PriceRange? {
        if let agreed = file?.agreedCents[id] { return PriceRange(fromCents: agreed, toCents: agreed) }
        return prices[size]
    }
}

struct BookingGroomer: Equatable, Identifiable, Sendable {
    struct Shift: Equatable, Sendable {
        var locationId: String
        var weekday: Int
        var startsAt: String
        var endsAt: String
    }

    let id: String
    var name: String
    var serviceIds: [String]
    var shifts: [Shift]
}

/// How this salon takes bookings, as its owner set it up.
struct BookingRules: Equatable, Sendable {
    var offersWindows: Bool
    var offersExactTimes: Bool
    var locations: [BookingLocation]
    /// The services the salon offers now, in its own order.
    var services: [BookableService]
    var groomers: [BookingGroomer]

    /// Something an owner has to set up before the salon can take a booking.
    enum Gap: Equatable, Sendable {
        case hours, dropOffTimes, services, prices, groomers, groomerServices, shifts
    }

    func gaps(at location: BookingLocation) -> [Gap] {
        var gaps: [Gap] = []
        if location.hours.isEmpty { gaps.append(.hours) }
        if !offersExactTimes && (!offersWindows || location.dropOffWindows.isEmpty) { gaps.append(.dropOffTimes) }
        if services.isEmpty {
            gaps.append(.services)
        } else if services.allSatisfy(\.prices.isEmpty) {
            gaps.append(.prices)
        }
        if groomers.isEmpty {
            gaps.append(.groomers)
        } else {
            if !services.isEmpty && groomers.allSatisfy(\.serviceIds.isEmpty) { gaps.append(.groomerServices) }
            if groomers.allSatisfy({ $0.shifts.allSatisfy { $0.locationId != location.id } }) { gaps.append(.shifts) }
        }
        return gaps
    }
}

/// A visit on the calendar.
struct CalendarVisit: Equatable, Sendable {
    var serviceDate: String
    var visit: DayVisit
}

/// How full a day gets, by the server's count.
struct DayPlaces: Equatable, Sendable {
    var holdingPlaces: Int
    /// The most places booked at any one moment of the day.
    var plannedPlaces: Int
}

struct HouseholdPet: Equatable, Identifiable, Sendable {
    typealias Size = PetSize

    let id: String
    var name: String
    var size: Size
    /// False for a pet that was archived or died.
    var isActive: Bool
}

struct Household: Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var phone: String?
    var pets: [HouseholdPet]
    /// What it still owes from earlier visits. A search does not say, and neither does the server to a groomer.
    var unpaid: [UnpaidVisit]?
}

extension HouseholdPet {
    init(_ pet: PetRow) {
        self.init(id: pet.id, name: pet.name, size: pet.size, isActive: pet.status == .active)
    }
}

extension Household {
    init(_ client: ClientRow) {
        self.init(id: client.id, name: client.name, phone: client.phone, pets: client.pets.map(HouseholdPet.init))
    }

    /// A client the server just saved, with its first pet.
    init(_ client: ClientDetail, _ pet: PetRow) {
        self.init(id: client.id, name: client.name, phone: client.contacts.first(where: \.isPrimary)?.phone, pets: [HouseholdPet(pet)])
    }
}

struct HouseholdPage: Equatable, Sendable {
    var households: [Household]
    /// The salon has more that match than the server sent.
    var hasMore: Bool
}

/// What booking needs from a pet's record.
struct PetFile: Equatable, Sendable {
    var usualGroomerId: String?
    /// How often the pet comes, in weeks.
    var usualWeeks: Int?
    /// Prices agreed for this pet, by service. They stand in for the price of its size.
    var agreedCents: [String: Int] = [:]
}

enum DropOff: Codable, Equatable, Hashable, Sendable {
    case window(id: String, from: Date, to: Date)
    case exact(Date)

    var start: Date {
        switch self {
        case .window(_, let from, _): from
        case .exact(let at): at
        }
    }

    var end: Date {
        switch self {
        case .window(_, _, let to): to
        case .exact(let at): at
        }
    }

    var isWindow: Bool {
        if case .window = self { true } else { false }
    }

    func isSameTime(as other: DropOff) -> Bool {
        isWindow == other.isWindow && start == other.start && end == other.end
    }
}

struct OpenTime: Equatable, Sendable {
    var dropOff: DropOff
    var placesLeft: Int
}

/// One groomer and the times that still have a place. None, when the groomer is full or the day is over.
struct GroomerTimes: Equatable, Sendable {
    var groomer: PersonRef
    var times: [OpenTime]
}

/// What the server offers for one pet, its services and one day.
struct OpenTimes: Equatable, Sendable {
    var price: PriceRange
    var minutes: Int
    var groomers: [GroomerTimes]
}

struct TimesQuestion: Equatable, Sendable {
    var locationId: String
    var serviceDate: String
    var petId: String
    var serviceIds: [String]
    var batherId: String?
    /// The visit being moved. Its own place counts as free.
    var movingVisitId: String?
}

/// Which days have room for these pets at once, each with its own services.
struct DaysQuestion: Equatable, Sendable {
    /// The salon's clock time of the last drop-off, to stay near it.
    struct Near: Equatable, Sendable {
        /// Such as "09:00".
        var time: String
        var isWindow: Bool
    }

    struct Pet: Equatable, Sendable {
        var petId: String
        var serviceIds: [String]
        /// Left out, any groomer who does the services will do.
        var groomerId: String?
        var near: Near?
    }

    var locationId: String
    var from: String
    var pets: [Pet]
}

/// A day with room, and the place of each pet on it.
struct SuitableDay: Equatable, Sendable {
    struct Place: Equatable, Sendable {
        var petId: String
        var groomer: PersonRef
        var dropOff: DropOff
    }

    var serviceDate: String
    var places: [Place]
}

struct SuitableDays: Equatable, Sendable {
    struct Quote: Equatable, Sendable {
        var petId: String
        var price: PriceRange
        var minutes: Int
    }

    var from: String
    /// The last day the server looked at.
    var until: String
    var quotes: [Quote]
    var days: [SuitableDay]
}

struct NewVisit: Equatable, Sendable {
    /// Chosen by the app, so the same visit can never be booked twice.
    var id: String
    var locationId: String
    var petId: String
    var serviceIds: [String]
    var groomerId: String
    var serviceDate: String
    var dropOff: DropOff
    var depositCents: Int?
    /// Joins the visits of pets that come together.
    var groupId: String?
}

/// A visit and what the server needs to be asked about moving it.
struct BookedVisit: Equatable, Sendable {
    var detail: VisitDetail
    var locationId: String
    var serviceDate: String
    var petId: String
}

enum BookingChange: Equatable, Sendable {
    case move(serviceDate: String, dropOff: DropOff, groomerId: String)
    case reassign(groomerId: String)
    case services([String])
    case confirm
    case cancel(reason: String)
    case noShow
}

/// What the app asks the server about the calendar and booking.
protocol BookingAPI: Sendable {
    func rules(of businessId: String) async throws(APIFailure) -> BookingRules
    /// Every visit from one date to another, both included, whatever became of it.
    func visits(from: String, to: String, at locationId: String, of businessId: String) async throws(APIFailure) -> [CalendarVisit]
    func places(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayPlaces
    func households(matching search: String, of businessId: String) async throws(APIFailure) -> HouseholdPage
    func household(_ customerId: String, of businessId: String) async throws(APIFailure) -> Household
    func petFile(_ petId: String, of businessId: String) async throws(APIFailure) -> PetFile
    /// The pet's most recent completed visit. Nil for a pet that has none.
    func lastVisit(_ petId: String, of businessId: String) async throws(APIFailure) -> BookedVisit?
    func openTimes(_ question: TimesQuestion, of businessId: String) async throws(APIFailure) -> OpenTimes
    /// The next three days with room, by the server's own rules. Nothing is held.
    func suitableDays(_ question: DaysQuestion, of businessId: String) async throws(APIFailure) -> SuitableDays
    func book(_ visit: NewVisit, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail
    func booked(_ visitId: String, of businessId: String) async throws(APIFailure) -> BookedVisit
    func change(_ change: BookingChange, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail
}

/// Stands in where none of it is needed.
struct NoBooking: BookingAPI {
    func rules(of businessId: String) async throws(APIFailure) -> BookingRules { throw .noAnswer }
    func visits(from: String, to: String, at locationId: String, of businessId: String) async throws(APIFailure) -> [CalendarVisit] { throw .noAnswer }
    func places(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayPlaces { throw .noAnswer }
    func households(matching search: String, of businessId: String) async throws(APIFailure) -> HouseholdPage { throw .noAnswer }
    func household(_ customerId: String, of businessId: String) async throws(APIFailure) -> Household { throw .noAnswer }
    func petFile(_ petId: String, of businessId: String) async throws(APIFailure) -> PetFile { throw .noAnswer }
    func lastVisit(_ petId: String, of businessId: String) async throws(APIFailure) -> BookedVisit? { throw .noAnswer }
    func openTimes(_ question: TimesQuestion, of businessId: String) async throws(APIFailure) -> OpenTimes { throw .noAnswer }
    func suitableDays(_ question: DaysQuestion, of businessId: String) async throws(APIFailure) -> SuitableDays { throw .noAnswer }
    func book(_ visit: NewVisit, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail { throw .noAnswer }
    func booked(_ visitId: String, of businessId: String) async throws(APIFailure) -> BookedVisit { throw .noAnswer }
    func change(_ change: BookingChange, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        throw .noAnswer
    }
}
