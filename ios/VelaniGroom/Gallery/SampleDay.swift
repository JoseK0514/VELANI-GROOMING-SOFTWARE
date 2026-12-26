#if DEBUG
import Foundation

/// A made-up day at a made-up salon, for the debug scenes. Nobody here is real.
enum SampleDay {
    static let location = SalonLocation(id: "scene-location", name: "Salón Patitas", timeZoneId: "America/Puerto_Rico")

    static let kiara = StaffMember(id: "scene-kiara", name: "Kiara Vega", isGroomer: true)
    static let sonia = StaffMember(id: "scene-sonia", name: "Sonia Rosario", isGroomer: true)
    static let andres = StaffMember(id: "scene-andres", name: "Andrés Colón", isGroomer: false)
    static let staff = [kiara, sonia, andres]

    private static let fullGroom = TwoNames(en: "Full groom", es: "Grooming completo")
    private static let bath = TwoNames(en: "Bath and brush", es: "Baño y cepillado")
    private static let nails = TwoNames(en: "Nail trim", es: "Corte de uñas")

    /// A time today on the salon's clock.
    static func at(_ hour: Int, _ minute: Int = 0, daysAgo: Int = 0) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = location.timeZone
        let start = calendar.startOfDay(for: .now)
        let day = calendar.date(byAdding: .day, value: -daysAgo, to: start) ?? start
        return calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day) ?? day
    }

    private static func visit(
        _ pet: String,
        _ client: String,
        _ status: VisitStatus,
        from: Date,
        window: Int = 30,
        groomer: StaffMember? = kiara,
        services: [TwoNames] = [fullGroom],
        confirmed: Bool = true,
        priceAccepted: Bool? = nil,
        dueCents: Int = 0,
        since: Date? = nil,
        alerts: [PetAlert] = []
    ) -> DayVisit {
        DayVisit(
            id: "scene-\(pet.lowercased())",
            status: status,
            statusSince: since ?? from.addingTimeInterval(12 * 60),
            dropOffFrom: from,
            dropOffTo: from.addingTimeInterval(Double(window) * 60),
            expectedPickupAt: from.addingTimeInterval(4 * 3600),
            petId: "scene-pet-\(pet.lowercased())",
            petName: pet,
            petSize: .small,
            alerts: alerts,
            customerId: "scene-client-\(pet.lowercased())",
            customerName: client,
            groomer: groomer.map { PersonRef(id: $0.id, name: $0.name) },
            services: services,
            quotedFromCents: 4500,
            quotedToCents: 6000,
            isConfirmed: confirmed,
            isPriceAccepted: priceAccepted ?? (status != .scheduled && status != .checkedIn),
            dueCents: dueCents,
            steps: ScriptedSalon.steps(status)
        )
    }

    static let max = visit(
        "Max", "María Santiago", .checkedIn, from: at(9), since: at(9, 12),
        alerts: [
            PetAlert(code: .bites, detail: "Muerde al cortar las uñas", detailLanguage: .es, translation: "Bites during nail trims"),
            PetAlert(code: .senior),
        ]
    )

    static let coco = visit("Coco", "Ana Rivera", .scheduled, from: at(10), confirmed: false)
    private static let nala = visit(
        "Nala", "Luis Ortiz", .scheduled, from: at(10, 30), window: 0, groomer: sonia, services: [bath, nails]
    )
    private static let rocky = visit("Rocky", "Carmen Díaz", .scheduled, from: at(11), confirmed: false)
    static let luna = visit(
        "Luna", "Javier Rivera", .checkedIn, from: at(8, 30), groomer: sonia, priceAccepted: true, dueCents: 4800
    )
    static let toby = visit("Toby", "Elena Cruz", .inProgress, from: at(8), dueCents: 5500, since: at(8, 35))
    static let bella = visit(
        "Bella", "Pedro Morales", .ready, from: at(8), groomer: sonia, dueCents: 5500, since: at(10, 42)
    )
    private static let simba = visit(
        "Simba", "Rosa Vélez", .completed, from: at(8), services: [bath], since: at(10, 5)
    )
    private static let kira = visit("Kira", "Ángel Torres", .noShow, from: at(8, 30), groomer: sonia)

    /// What owners and front desk see on a normal morning.
    static let busyDay = SalonDay(
        serviceDate: "",
        visits: [toby, bella, simba, luna, kira, max, coco, nala, rocky],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 4),
        attention: [
            AttentionItem(kind: .notConfirmed, visitId: coco.id),
            AttentionItem(kind: .notConfirmed, visitId: rocky.id),
            AttentionItem(kind: .messageNotSent, visitId: bella.id),
        ]
    )

    /// A groomer left: two of the pets they had are here today and one comes next week.
    static let groomerLeft: SalonDay = {
        let later = visit("Canela", "Iris Colón", .scheduled, from: at(9, daysAgo: -7), groomer: sonia)
        var day = busyDay
        day.attention = [luna, nala, later].map { AttentionItem(kind: .groomerLeft, visitId: $0.id, visit: $0) }
        return day
    }()

    /// What a groomer sees: their own pets.
    static let ownDay = SalonDay(
        serviceDate: "",
        visits: [toby, simba, max, coco, rocky],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 4),
        attention: []
    )

    /// Every place taken, one pet with no groomer, one cancelled.
    static let fullDay = SalonDay(
        serviceDate: "",
        visits: [
            toby, bella, luna, max,
            visit("Milo", "Sara Nieves", .scheduled, from: at(11, 30), groomer: nil, services: [bath]),
            visit("Chispa", "Iván Meléndez", .cancelled, from: at(12), groomer: sonia),
        ],
        occupancy: Occupancy(holdingPlaces: 4, occupiedPlaces: 4),
        attention: [AttentionItem(kind: .stillHereAfterClosing, visitId: bella.id)]
    )

    /// Closing time: one pet waits for its owner, the rest have left, one of them unpaid.
    static let lateDay = SalonDay(
        serviceDate: "",
        visits: [
            bella, simba,
            visit(
                "Nube", "Laura Pagán", .completed, from: at(9), groomer: sonia,
                priceAccepted: true, dueCents: 2500, since: at(13, 5)
            ),
        ],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 1),
        attention: []
    )

    /// A quiet moment, short enough to see a row go from one group to the other above the tab bar.
    static let quietDay = SalonDay(
        serviceDate: "",
        visits: [toby, bella, luna, simba],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 3),
        attention: []
    )
    static let quietDayTobyIsReady: SalonDay = {
        var day = quietDay
        day.visits = day.visits.map { $0.id == toby.id ? readyToby : $0 }
        return day
    }()

    static let readyToby: DayVisit = {
        var visit = toby
        visit.status = .ready
        visit.statusSince = at(10, 50)
        visit.steps = ScriptedSalon.steps(.ready)
        return visit
    }()

    /// Bella is the last one here, and then she has gone too.
    static let lastPet = SalonDay(
        serviceDate: "",
        visits: [bella, simba, kira],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 1),
        attention: []
    )

    static let allGone: SalonDay = {
        var gone = bella
        gone.status = .completed
        gone.statusSince = at(10, 50)
        gone.dueCents = 0
        gone.steps = []
        return SalonDay(
            serviceDate: "",
            visits: [gone, simba, kira],
            occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 0),
            attention: []
        )
    }()

    static let emptyDay = SalonDay(
        serviceDate: "",
        visits: [],
        occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: 0),
        attention: []
    )

    static let maxInFull = VisitDetail(
        visit: max,
        contacts: [
            VisitContact(id: "scene-contact-1", name: "María Santiago", phone: "(787) 555-0142", isPrimary: true, mayPickUp: true),
            VisitContact(id: "scene-contact-2", name: "Carlos Santiago", phone: "(787) 555-0177", isPrimary: false, mayPickUp: true),
        ],
        events: [
            VisitEvent(id: "scene-event-1", status: .scheduled, from: nil, at: at(14, 15, daysAgo: 4), actorId: andres.id),
            VisitEvent(id: "scene-event-2", status: .checkedIn, from: .scheduled, at: at(9, 12), actorId: kiara.id),
        ],
        acceptedTotalCents: nil,
        missingAgreements: [],
        missingDocuments: [.vaccinationRecord],
        services: [groomService]
    )

    private static let groomService = BookedService(id: "scene-groom", name: fullGroom, fromCents: 4500, toCents: 6000)

    static let surcharges = [
        Surcharge(id: "scene-extra-1", name: TwoNames(en: "Matting", es: "Nudos"), amountCents: 1500),
        Surcharge(id: "scene-extra-2", name: TwoNames(en: "De-shedding", es: "Deslanado"), amountCents: 1000),
    ]

    /// Max with the price accepted and the vaccination record still missing: only an owner can start.
    static let maxAccepted: VisitDetail = {
        var detail = maxInFull
        detail.visit.isPriceAccepted = true
        detail.visit.dueCents = 6000
        detail.acceptedTotalCents = 6000
        return detail
    }()

    static let cocoInFull = VisitDetail(
        visit: coco,
        contacts: [
            VisitContact(id: "scene-contact-4", name: "Ana Rivera", phone: "(787) 555-0163", isPrimary: true, mayPickUp: true),
        ],
        events: [
            VisitEvent(id: "scene-event-7", status: .scheduled, from: nil, at: at(11, 20, daysAgo: 3), actorId: andres.id),
        ],
        acceptedTotalCents: nil,
        missingAgreements: [],
        missingDocuments: [],
        services: [groomService]
    )

    /// Names as long as people really have them.
    static let longInFull = VisitDetail(
        visit: visit(
            "Maximiliano Fernando de la Vega", "María de los Ángeles Rodríguez Maldonado", .checkedIn,
            from: at(10), dueCents: 5500, since: at(10, 48)
        ),
        contacts: [],
        events: [],
        acceptedTotalCents: nil,
        missingAgreements: [],
        missingDocuments: [],
        services: [groomService]
    )

    static let lunaInFull = VisitDetail(
        visit: luna,
        contacts: [
            VisitContact(id: "scene-contact-5", name: "Javier Rivera", phone: "(787) 555-0129", isPrimary: true, mayPickUp: true),
            VisitContact(id: "scene-contact-6", name: "Marta Rivera", phone: "(787) 555-0151", isPrimary: false, mayPickUp: true),
        ],
        events: [
            VisitEvent(id: "scene-event-8", status: .scheduled, from: nil, at: at(9, 5, daysAgo: 8), actorId: andres.id),
            VisitEvent(id: "scene-event-9", status: .checkedIn, from: .scheduled, at: at(8, 42), actorId: andres.id),
        ],
        acceptedTotalCents: 4800,
        missingAgreements: [],
        missingDocuments: [],
        services: [groomService]
    )

    static let tobyInFull = VisitDetail(
        visit: toby,
        contacts: [
            VisitContact(id: "scene-contact-7", name: "Elena Cruz", phone: "(787) 555-0184", isPrimary: true, mayPickUp: true),
        ],
        events: [
            VisitEvent(id: "scene-event-10", status: .scheduled, from: nil, at: at(15, 30, daysAgo: 5), actorId: andres.id),
            VisitEvent(id: "scene-event-11", status: .checkedIn, from: .scheduled, at: at(8, 6), actorId: andres.id),
            VisitEvent(id: "scene-event-12", status: .inProgress, from: .checkedIn, at: at(8, 35), actorId: kiara.id),
        ],
        acceptedTotalCents: 5500,
        missingAgreements: [],
        missingDocuments: [],
        services: [groomService]
    )

    static let bellaInFull = VisitDetail(
        visit: bella,
        contacts: [
            VisitContact(id: "scene-contact-3", name: "Pedro Morales", phone: "(787) 555-0118", isPrimary: true, mayPickUp: true),
        ],
        events: [
            VisitEvent(id: "scene-event-3", status: .scheduled, from: nil, at: at(16, 40, daysAgo: 6), actorId: andres.id),
            VisitEvent(id: "scene-event-4", status: .checkedIn, from: .scheduled, at: at(8, 4), actorId: andres.id),
            VisitEvent(id: "scene-event-5", status: .inProgress, from: .checkedIn, at: at(8, 20), actorId: sonia.id),
            VisitEvent(id: "scene-event-6", status: .ready, from: .inProgress, at: at(10, 42), actorId: sonia.id),
        ],
        acceptedTotalCents: 5500,
        missingAgreements: [],
        missingDocuments: [],
        services: [groomService]
    )

    /// A salon that answers with this day.
    static func salon(day: SalonDay = busyDay, failing: ScriptedSalon.Call? = nil, max: VisitDetail = maxInFull) -> ScriptedSalon {
        let salon = ScriptedSalon(
            locations: [location],
            staff: staff,
            day: day,
            visits: [max, bellaInFull, cocoInFull, lunaInFull, tobyInFull],
            surcharges: surcharges,
            services: BookingSample.offers
        )
        if let failing {
            salon.fail(failing, with: .offline)
        }
        return salon
    }
}

/// A salon that never answers, for the picture of Today while it reads.
struct SlowSalon: SalonAPI {
    private func wait<Answer>() async throws(APIFailure) -> Answer {
        try? await Task.sleep(for: .seconds(3600))
        throw .noAnswer
    }

    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation] { try await wait() }
    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember] { try await wait() }
    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay {
        try await wait()
    }
    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail { try await wait() }
    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge] { try await wait() }
    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        try await wait()
    }
    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int {
        try await wait()
    }
}
#endif
