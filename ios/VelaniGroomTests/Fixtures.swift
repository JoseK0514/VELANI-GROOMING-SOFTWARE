import Foundation
@testable import VelaniGroom

enum Fixture {
    static let salon = Membership(
        businessId: "b-1",
        businessName: "Salón Patitas",
        memberId: "m-1",
        roles: Roles(owner: true)
    )

    static let secondSalon = Membership(
        businessId: "b-2",
        businessName: "Peluquería Canina Luna",
        memberId: "m-2",
        roles: Roles(groomer: true)
    )

    static let invitation = Invitation(
        businessId: "b-9",
        businessName: "Salón Patitas",
        roles: Roles(groomer: true),
        inviterName: "Sonia Rosario",
        inviterEmail: "sonia@patitas.example",
        invitedAt: Date(timeIntervalSince1970: 1_800_000_000)
    )

    static func person(
        name: String = "Kiara Vega",
        salons: [Membership] = [],
        invitations: [Invitation] = []
    ) -> Person {
        Person(
            id: "p-1",
            email: "kiara@patitas.example",
            name: name,
            language: .es,
            version: 1,
            salons: salons,
            invitations: invitations
        )
    }

    /// Settings that belong to one test and nothing else.
    static func defaults() -> UserDefaults {
        UserDefaults(suiteName: "test-\(UUID().uuidString)")!
    }

    @MainActor
    static func session(
        _ account: ScriptedAccount,
        salon: any SalonAPI = NoSalon(),
        desk: Desk = Desk(),
        token: String? = "stored-token",
        signedIn: Bool = true
    ) -> (Session, MemoryTokenStore) {
        let tokens = MemoryTokenStore(token: token)
        let session = Session(
            account: account,
            salon: salon,
            desk: desk,
            tokens: tokens,
            defaults: defaults(),
            phase: signedIn ? .signedIn(account.person) : .signedOut
        )
        return (session, tokens)
    }

    // MARK: A salon's day

    static let sanJuan = SalonLocation(id: "l-1", name: "Salón Patitas", timeZoneId: "America/Puerto_Rico")
    static let bayamon = SalonLocation(id: "l-2", name: "Patitas Bayamón", timeZoneId: "America/Puerto_Rico")

    static let kiara = StaffMember(id: "m-1", name: "Kiara Vega", isGroomer: true)
    static let sonia = StaffMember(id: "m-2", name: "Sonia Rosario", isGroomer: true)
    static let deskOnly = StaffMember(id: "m-3", name: "Andrés Colón", isGroomer: false)

    /// 9:00 in the morning in San Juan on December 24, 2026.
    static let morning = Date(timeIntervalSince1970: 1_798_117_200)

    static func visit(
        _ id: String,
        _ status: VisitStatus = .scheduled,
        pet: String = "Max",
        minutes: Int = 0,
        groomer: StaffMember? = kiara,
        dueCents: Int = 0
    ) -> DayVisit {
        DayVisit(
            id: id,
            status: status,
            statusSince: morning.addingTimeInterval(Double(minutes + 12) * 60),
            dropOffFrom: morning.addingTimeInterval(Double(minutes) * 60),
            dropOffTo: morning.addingTimeInterval(Double(minutes + 30) * 60),
            expectedPickupAt: morning.addingTimeInterval(Double(minutes + 240) * 60),
            petId: "p-max",
            petName: pet,
            petSize: .small,
            customerId: "c-1",
            customerName: "Ana Rivera",
            groomer: groomer.map { PersonRef(id: $0.id, name: $0.name) },
            services: [TwoNames(en: "Full groom", es: "Grooming completo")],
            quotedFromCents: 4500,
            quotedToCents: 6000,
            isConfirmed: true,
            isPriceAccepted: status != .scheduled,
            dueCents: dueCents
        )
    }

    static func day(_ visits: [DayVisit], taken: Int = 0, attention: [AttentionItem] = []) -> SalonDay {
        SalonDay(
            serviceDate: "2026-12-24",
            visits: visits,
            occupancy: Occupancy(holdingPlaces: 8, occupiedPlaces: taken),
            attention: attention
        )
    }
}
