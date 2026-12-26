import Foundation
@testable import VelaniGroom

/// A salon that takes bookings, and what a booking test starts from.
enum BookingFixture {
    static let frontDesk = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-3", roles: Roles(frontDesk: true))
    static let groomer = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-1", roles: Roles(groomer: true))

    /// Tuesday to Saturday, 8:00 to 17:00. December 24, 2026 is a Thursday.
    static let place = BookingLocation(
        id: "l-1",
        name: "Salón Patitas",
        timeZoneId: "America/Puerto_Rico",
        holdingPlaces: 8,
        dropOffWindows: [.init(id: "w-1", opensAt: "09:00", closesAt: "11:00")],
        hours: (2...6).map { .init(weekday: $0, opensAt: "08:00", closesAt: "17:00") }
    )

    private static func everySize(_ from: Int, _ to: Int) -> [HouseholdPet.Size: PriceRange] {
        Dictionary(uniqueKeysWithValues: HouseholdPet.Size.allCases.map { ($0, PriceRange(fromCents: from, toCents: to)) })
    }

    static let groom = BookableService(
        id: "s-1", name: TwoNames(en: "Full groom", es: "Grooming completo"), isAddOn: false, prices: everySize(4500, 6000)
    )
    static let bath = BookableService(
        id: "s-2", name: TwoNames(en: "Bath and brush", es: "Baño y cepillado"), isAddOn: false, prices: everySize(3000, 3500)
    )
    static let nails = BookableService(
        id: "s-3", name: TwoNames(en: "Nail trim", es: "Corte de uñas"), isAddOn: true, prices: [.small: PriceRange(fromCents: 1000, toCents: 1000)]
    )

    private static let everyDay = (2...6).map { BookingGroomer.Shift(locationId: "l-1", weekday: $0, startsAt: "08:00", endsAt: "17:00") }
    static let kiaraBooks = BookingGroomer(id: "m-1", name: "Kiara Vega", serviceIds: ["s-1", "s-2", "s-3"], shifts: everyDay)
    static let soniaBooks = BookingGroomer(id: "m-2", name: "Sonia Rosario", serviceIds: ["s-1", "s-2", "s-3"], shifts: everyDay)
    static let kiara = PersonRef(id: "m-1", name: "Kiara Vega")
    static let sonia = PersonRef(id: "m-2", name: "Sonia Rosario")

    static let rules = BookingRules(
        offersWindows: true,
        offersExactTimes: true,
        locations: [place],
        services: [groom, bath, nails],
        groomers: [kiaraBooks, soniaBooks]
    )

    static let max = HouseholdPet(id: "p-max", name: "Max", size: .small, isActive: true)
    static let coco = HouseholdPet(id: "p-coco", name: "Coco", size: .large, isActive: true)
    static let toby = HouseholdPet(id: "p-toby", name: "Toby", size: .small, isActive: true)
    static let rivera = Household(
        id: "c-1",
        name: "Rivera",
        phone: "+17875550123",
        pets: [max, coco, HouseholdPet(id: "p-old", name: "Lola", size: .small, isActive: false)]
    )
    static let ortiz = Household(
        id: "c-2", name: "Ortiz", phone: nil, pets: [HouseholdPet(id: "p-nala", name: "Nala", size: .small, isActive: true)]
    )

    static let thursday = "2026-12-24"
    static let friday = "2026-12-25"
    static let saturday = "2026-12-26"

    /// A time on the salon's clock. Puerto Rico is four hours behind UTC all year.
    static func at(_ day: String, _ hour: Int, _ minute: Int = 0) -> Date {
        BookingDates.moment(day).addingTimeInterval(TimeInterval((hour + 4 - 12) * 3600 + minute * 60))
    }

    static func window(_ day: String) -> DropOff { .window(id: "w-1", from: at(day, 9), to: at(day, 11)) }
    static func exact(_ day: String, _ hour: Int, _ minute: Int = 0) -> DropOff { .exact(at(day, hour, minute)) }

    @MainActor
    struct Made {
        let session: Session
        let booking: ScriptedBooking
        let salon: ScriptedSalon
        let defaults: UserDefaults
        let clock: TestClock
    }

    static func script(_ edit: (inout ScriptedBooking.Script) -> Void = { _ in }) -> ScriptedBooking.Script {
        var script = ScriptedBooking.Script(
            rules: rules,
            households: [rivera, ortiz],
            files: ["p-max": PetFile(usualGroomerId: "m-2", agreedCents: ["s-2": 2500])],
            dropOffs: { [window($0), exact($0, 9, 30), exact($0, 13)] }
        )
        edit(&script)
        return script
    }

    @MainActor
    static func calendar(_ script: ScriptedBooking.Script = script(), as membership: Membership = Fixture.salon) -> Made {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan])
        var script = script
        script.salon = salon
        let booking = ScriptedBooking(script)
        let (session, _) = Fixture.session(
            ScriptedAccount(person: Fixture.person(salons: [membership])),
            salon: salon,
            desk: Desk(booking: booking)
        )
        return Made(session: session, booking: booking, salon: salon, defaults: Fixture.defaults(), clock: TestClock(Fixture.morning))
    }

    /// A visit that is over: Max's on Thursday, December 3 at 9:00 with Kiara, for a groom and nails, unless told otherwise.
    static func finished(
        id: String = "a-last", pet: HouseholdPet = max, day: String = "2026-12-03", groomer: PersonRef = kiara, services: [BookedService]? = nil
    ) -> BookedVisit {
        var entry = booked {
            $0 = Fixture.visit(id)
            $0.petId = pet.id
            $0.petName = pet.name
            $0.customerId = "c-1"
            $0.status = .completed
            $0.groomer = groomer
            $0.dropOffFrom = at(day, 9)
            $0.dropOffTo = at(day, 9)
            $0.steps = []
        }
        entry.detail.services = services ?? [
            BookedService(id: "s-1", name: groom.name, fromCents: 4500, toCents: 6000),
            BookedService(id: "s-3", name: nails.name, fromCents: 1000, toCents: 1000, isAddOn: true),
        ]
        entry.detail.acceptedTotalCents = 9900
        entry.serviceDate = day
        entry.petId = pet.id
        return entry
    }

    /// Max's visit on Thursday at 9:00 with Kiara, booked and waiting.
    static func booked(_ edit: (inout DayVisit) -> Void = { _ in }) -> BookedVisit {
        var visit = Fixture.visit("a-1")
        visit.dropOffTo = at(thursday, 11)
        visit.steps = [.checkIn, .cancel, .markNoShow, .reschedule, .changeServices]
        edit(&visit)
        let detail = VisitDetail(
            visit: visit,
            contacts: [],
            events: [],
            acceptedTotalCents: nil,
            missingAgreements: [],
            missingDocuments: [],
            services: [BookedService(id: "s-1", name: groom.name, fromCents: 4500, toCents: 6000)]
        )
        return BookedVisit(detail: detail, locationId: "l-1", serviceDate: thursday, petId: "p-max")
    }
}

/// The visits the screens behind were told about.
@MainActor
final class SeenVisits {
    var visits: [DayVisit] = []
}
