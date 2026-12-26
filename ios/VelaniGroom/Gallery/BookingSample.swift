#if DEBUG
import Foundation

/// A made-up calendar for the debug scenes, on the web's fixed days, so the
/// pictures of both apps can be compared. Nobody here is real.
enum BookingSample {
    /// A Thursday. The salon is open from Tuesday to Saturday.
    static let today = "2026-12-24"
    static let friday = "2026-12-25"

    static func at(_ day: String, _ hour: Int, _ minute: Int = 0) -> Date {
        BookingDates.moment(day).addingTimeInterval(TimeInterval((hour + 4 - 12) * 3600 + minute * 60))
    }

    static let now = at(today, 10, 50)

    static let kiara = PersonRef(id: SampleDay.kiara.id, name: SampleDay.kiara.name)
    static let sonia = PersonRef(id: SampleDay.sonia.id, name: SampleDay.sonia.name)

    private static func prices(_ small: (Int, Int), _ large: (Int, Int)) -> [HouseholdPet.Size: PriceRange] {
        let little = PriceRange(fromCents: small.0, toCents: small.1)
        let big = PriceRange(fromCents: large.0, toCents: large.1)
        return [.small: little, .medium: little, .large: big, .extraLarge: big]
    }

    private static let groom = BookableService(
        id: "scene-groom", name: TwoNames(en: "Full groom", es: "Grooming completo"), isAddOn: false, prices: prices((4500, 6000), (7000, 9000))
    )
    private static let bath = BookableService(
        id: "scene-bath", name: TwoNames(en: "Bath and brush", es: "Baño y cepillado"), isAddOn: false, prices: prices((3000, 3500), (4500, 5500))
    )
    private static let nails = BookableService(
        id: "scene-nails", name: TwoNames(en: "Nail trim", es: "Corte de uñas"), isAddOn: true, prices: prices((1000, 1000), (1000, 1000))
    )

    private static let openDays = 2...6
    private static func works(_ person: PersonRef) -> BookingGroomer {
        BookingGroomer(
            id: person.id,
            name: person.name,
            serviceIds: [groom.id, bath.id, nails.id],
            shifts: openDays.map { .init(locationId: SampleDay.location.id, weekday: $0, startsAt: "08:00", endsAt: "17:00") }
        )
    }

    private static func place(
        _ name: String = SampleDay.location.name, windows: [BookingLocation.Window], hours: [BookingLocation.Hours]
    ) -> BookingLocation {
        BookingLocation(
            id: SampleDay.location.id, name: name, timeZoneId: SampleDay.location.timeZoneId, holdingPlaces: 8, dropOffWindows: windows, hours: hours
        )
    }

    private static let windows: [BookingLocation.Window] = [
        .init(id: "scene-morning", opensAt: "08:00", closesAt: "10:00"),
        .init(id: "scene-midday", opensAt: "11:00", closesAt: "13:00"),
    ]
    private static let hours = openDays.map { BookingLocation.Hours(weekday: $0, opensAt: "08:00", closesAt: "17:00") }

    static let rules = BookingRules(
        offersWindows: true,
        offersExactTimes: true,
        locations: [place(windows: windows, hours: hours)],
        services: [groom, bath, nails],
        groomers: [works(kiara), works(sonia)]
    )

    /// The same services as a visit offers them to a small dog.
    static let offers: [BookedService] = rules.services.compactMap { service in
        service.price(for: .small, file: nil).map {
            BookedService(
                id: service.id, name: service.name, fromCents: $0.fromCents, toCents: $0.toCents, isAddOn: service.isAddOn
            )
        }
    }

    /// A salon somebody just created.
    static let emptyRules = BookingRules(
        offersWindows: true, offersExactTimes: false, locations: [place(windows: [], hours: [])], services: [], groomers: []
    )

    // MARK: The last visits, for the next ones to start from

    private static func finished(
        _ pet: String, _ household: Household, _ day: String, _ from: Date, _ service: BookableService, groomer: PersonRef = kiara, isLarge: Bool = false
    ) -> BookedVisit {
        var shown = visit(pet, household.name, .completed, from, id: "scene-last-\(pet.lowercased())", groomer: groomer, service: service.name)
        shown.customerId = household.id
        let price = service.prices[isLarge ? .large : .small] ?? PriceRange(fromCents: 0, toCents: 0)
        var entry = booked(shown, petId: shown.petId)
        entry.serviceDate = day
        entry.detail.services = [BookedService(id: service.id, name: service.name, fromCents: price.fromCents, toCents: price.toCents)]
        return entry
    }

    /// Max was here this morning. Coco and Canela came together two weeks ago.
    static let maxToday = finished("Max", santiago, today, at(today, 9), groom)
    static let lastVisits = [
        "scene-pet-max": maxToday,
        "scene-pet-coco": finished("Coco", rivera, "2026-12-10", at("2026-12-10", 9), groom, groomer: sonia),
        "scene-pet-canela": finished("Canela", rivera, "2026-12-10", at("2026-12-10", 9, 30), bath, isLarge: true),
    ]

    /// Since Max's last visit the groom went up, nails are gone, and Kiara left.
    static let changedRules: BookingRules = {
        var changed = rules
        var dearer = groom
        dearer.prices = prices((5000, 6500), (7500, 9500))
        changed.services = [dearer, bath]
        changed.groomers = [works(sonia)]
        return changed
    }()

    static let withNails: BookedVisit = {
        var entry = maxToday
        entry.detail.services.append(BookedService(id: nails.id, name: nails.name, fromCents: 1000, toCents: 1000, isAddOn: true))
        return entry
    }()

    /// A booking whose answer was lost, that the server had saved.
    static let savedUnseen: BookedVisit = {
        var entry = booked(visit("Max", santiago.name, .scheduled, at(friday, 9, 30), id: "scene-unseen", confirmed: false), petId: "scene-pet-max")
        entry.serviceDate = friday
        return entry
    }()

    static let cocosPet = HouseholdPet(id: "scene-pet-coco", name: "Coco", size: .small, isActive: true)
    static let canela = HouseholdPet(id: "scene-pet-canela", name: "Canela", size: .large, isActive: true)
    static let rivera = Household(id: "scene-rivera", name: "Ana Rivera", phone: "+17875550163", pets: [cocosPet, canela])
    static let santiago = Household(
        id: "scene-santiago", name: "María Santiago", phone: "+17875550142",
        pets: [HouseholdPet(id: "scene-pet-max", name: "Max", size: .small, isActive: true)]
    )
    /// The same household with two visits still to pay.
    static let santiagoOwes: Household = {
        var household = santiago
        household.unpaid = [
            UnpaidVisit(id: "scene-v3", serviceDate: "2026-08-26", petName: "Lola", dueCents: 1500),
            UnpaidVisit(id: "scene-v6", serviceDate: "2026-10-29", petName: "Max", dueCents: 3000),
        ]
        return household
    }()
    static let households = [
        rivera,
        Household(
            id: "scene-ortiz", name: "Luis Ortiz", phone: "+17875550127",
            pets: [HouseholdPet(id: "scene-pet-nala", name: "Nala", size: .medium, isActive: true)]
        ),
        santiago,
        Household(
            id: "scene-morales", name: "Pedro Morales", phone: "+17875550118",
            pets: [HouseholdPet(id: "scene-pet-bella", name: "Bella", size: .large, isActive: true)]
        ),
    ]

    static let files = ["scene-pet-coco": PetFile(usualGroomerId: sonia.id), "scene-pet-max": PetFile(usualGroomerId: kiara.id)]

    static func window(_ day: String) -> DropOff { .window(id: "scene-midday", from: at(day, 11), to: at(day, 13)) }
    static func exact(_ day: String, _ hour: Int, _ minute: Int = 0) -> DropOff { .exact(at(day, hour, minute)) }

    static func dropOffs(_ day: String) -> [DropOff] {
        let morning = DropOff.window(id: "scene-morning", from: at(day, 8), to: at(day, 10))
        let later = [exact(day, 11), exact(day, 11, 30), exact(day, 13), exact(day, 14, 30)]
        return day == today ? [window(day)] + later : [morning, window(day), exact(day, 9), exact(day, 9, 30)] + later
    }

    private static func visit(
        _ pet: String,
        _ client: String,
        _ status: VisitStatus,
        _ from: Date,
        id: String? = nil,
        lasts: Double = 0,
        groomer: PersonRef = kiara,
        service: TwoNames = groom.name,
        confirmed: Bool = true
    ) -> DayVisit {
        func after(_ minutes: Double) -> Date { from.addingTimeInterval(minutes * 60) }
        return DayVisit(
            id: id ?? "scene-booked-\(pet.lowercased())",
            status: status,
            statusSince: status == .scheduled ? after(-60) : after(status == .ready ? 150 : 20),
            dropOffFrom: from,
            dropOffTo: after(lasts),
            expectedPickupAt: after(180),
            petId: "scene-pet-\(pet.lowercased())",
            petName: pet,
            petSize: .small,
            customerId: "scene-client-\(pet.lowercased())",
            customerName: client,
            groomer: groomer,
            services: [service],
            quotedFromCents: 4500,
            quotedToCents: 6000,
            isConfirmed: confirmed,
            isPriceAccepted: status != .scheduled,
            dueCents: 0,
            steps: ScriptedSalon.steps(status, isToday: from >= at(today, 0) && from < at(today, 24))
        )
    }

    static let coco = visit("Coco", "Ana Rivera", .scheduled, at(today, 11), lasts: 120, confirmed: false)

    /// Three weeks of visits, thicker on the days before the holiday.
    static let visits: [CalendarVisit] = {
        var visits = [
            CalendarVisit(serviceDate: today, visit: visit("Toby", "Elena Cruz", .inProgress, at(today, 8))),
            CalendarVisit(serviceDate: today, visit: visit("Bella", "Pedro Morales", .ready, at(today, 8), groomer: sonia)),
            CalendarVisit(serviceDate: today, visit: coco),
            CalendarVisit(serviceDate: today, visit: visit("Nala", "Luis Ortiz", .scheduled, at(today, 13), groomer: sonia, service: bath.name)),
            CalendarVisit(serviceDate: today, visit: visit("Kira", "Ángel Torres", .noShow, at(today, 8, 30), groomer: sonia)),
            CalendarVisit(serviceDate: friday, visit: visit("Rocky", "Carmen Díaz", .scheduled, at(friday, 9), confirmed: false)),
        ]
        for (index, days) in [-16, -15, -14, -13, -9, -8, -7, -6, -2, -1, 5, 6, 8].enumerated() {
            let day = BookingDates.adding(days: days, to: today)
            guard openDays.contains(BookingDates.weekday(of: day)) else { continue }
            for one in 0...(index % 5) {
                visits.append(CalendarVisit(serviceDate: day, visit: visit(
                    "Simba", "Rosa Vélez", days < 0 ? .completed : .scheduled, at(day, 9 + one),
                    id: "scene-booked-\(days)-\(one)", groomer: one % 2 == 1 ? sonia : kiara, service: bath.name
                )))
            }
        }
        return visits
    }()

    static func booked(_ shown: DayVisit, petId: String = cocosPet.id) -> BookedVisit {
        BookedVisit(
            detail: VisitDetail(
                visit: shown,
                contacts: [
                    VisitContact(id: "scene-contact-4", name: shown.customerName, phone: "(787) 555-0163", isPrimary: true, mayPickUp: true),
                ],
                events: [
                    VisitEvent(
                        id: "scene-event-7", status: .scheduled, from: nil,
                        at: at(BookingDates.adding(days: -3, to: today), 11, 20), actorId: SampleDay.andres.id
                    ),
                ],
                acceptedTotalCents: nil,
                missingAgreements: [],
                missingDocuments: [],
                services: [BookedService(id: groom.id, name: groom.name, fromCents: 4500, toCents: 6000)]
            ),
            locationId: SampleDay.location.id,
            serviceDate: today,
            petId: petId
        )
    }

    // MARK: Names that are as long as names get

    private static let longGroomer = PersonRef(id: SampleDay.kiara.id, name: "Kiara Alejandra Vega-Montalvo de Santiago")
    private static let longService = BookableService(
        id: groom.id,
        name: TwoNames(
            en: "Full groom with de-shedding, hand scissoring and conditioning",
            es: "Grooming completo con deslanado, tijera a mano y acondicionamiento"
        ),
        isAddOn: false,
        prices: prices((123_456, 234_567), (123_456, 234_567))
    )
    static let longPet = HouseholdPet(id: "scene-pet-long", name: "Princesa Canela de los Ángeles Maximiliana", size: .small, isActive: true)
    static let longPet2 = HouseholdPet(id: "scene-pet-long-2", name: "Maximiliano Bartolomé Segundo", size: .small, isActive: true)
    static let longHousehold = Household(
        id: "scene-long", name: "María de los Ángeles Santiago-Montalvo Rodríguez", phone: "+17875550199", pets: [longPet, longPet2]
    )
    static let longRules = BookingRules(
        offersWindows: true,
        offersExactTimes: true,
        locations: [place("Salón Patitas de Santa María de Bayamón", windows: windows, hours: hours)],
        services: [longService, bath],
        groomers: [works(longGroomer), works(sonia)]
    )
    static let longVisit: DayVisit = {
        var long = visit(
            longPet.name, longHousehold.name, .scheduled, at(today, 11),
            id: "scene-booked-long", lasts: 120, groomer: longGroomer, service: longService.name, confirmed: false
        )
        long.quotedFromCents = 123_456
        long.quotedToCents = 234_567
        return long
    }()
}
#endif
