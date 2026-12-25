import Foundation
@testable import VelaniGroom

/// A salon's setup for the tests, the same on the phone and the web.
enum SetupFixture {
    /// Ids that say in which order they were made.
    static func ids(_ start: String = "id") -> NewId {
        var made = 0
        return {
            made += 1
            return "\(start)-\(made)"
        }
    }

    static let place = SetupLocation(id: "l-1", name: "Salón Patitas", timeZoneId: "America/Puerto_Rico", places: 8, version: 1)

    static func member(_ id: String, _ change: (inout TeamMember) -> Void = { _ in }) -> TeamMember {
        var member = TeamMember(
            id: id,
            name: id == "m-1" ? "Sonia Rosario" : "Kiara Vega",
            email: "\(id)@patitas.example",
            status: .active,
            roles: Roles(groomer: true),
            version: 1
        )
        change(&member)
        return member
    }

    static let groom = SalonService(
        id: "s-1",
        name: TwoNames(en: "Full groom", es: "Grooming completo"),
        kind: .main,
        bathMinutes: 45,
        finishMinutes: 75,
        prices: [SizePrice(size: .small, fromCents: 4500, toCents: 6000)],
        version: 1
    )

    /// The way the server leaves a salon that was just created.
    static let fresh = SetupBook(
        salon: SalonSettings(
            name: "Salón Patitas",
            language: .es,
            offersWindows: true,
            offersExactTimes: true,
            largeDogsCountDouble: false,
            commissionAfterDiscounts: true,
            tipsGoToGroomer: true,
            requiresVaccinationRecord: false,
            version: 1
        ),
        locations: [place],
        members: [member("m-1") { $0.roles = Roles(owner: true) }]
    )

    /// Open Monday to Friday with windows, one service, and the owner grooming all of it.
    static let ready: SetupBook = {
        var book = fresh
        book.salon.offersExactTimes = false
        book.locations[0].hours = (1...5).map { DayHours(weekday: $0, opensAt: "09:00", closesAt: "17:00") }
        book.locations[0].windows = [DropOffWindow(id: "w-1", opensAt: "09:00", closesAt: "11:00")]
        book.services = [groom]
        book.members = [member("m-1") {
            $0.roles = Roles(owner: true, groomer: true)
            $0.shifts = (1...5).map { Shift(id: "sh-\($0)", locationId: "l-1", weekday: $0, startsAt: "09:00", endsAt: "17:00") }
            $0.serviceIds = ["s-1"]
        }]
        return book
    }()

    static func changed(_ book: SetupBook, _ change: (inout SetupBook) -> Void) -> SetupBook {
        var book = book
        change(&book)
        return book
    }

    /// A signed-in person looking at a salon's setup that has been read.
    @MainActor
    static func setup(
        _ book: SetupBook,
        as salon: Membership = Fixture.salon
    ) -> (model: SetupModel, api: ScriptedSetup, session: Session) {
        let account = ScriptedAccount(person: Fixture.person(salons: [salon]))
        let api = ScriptedSetup(book, account: account)
        let session = Session(
            account: account,
            desk: Desk(setup: api),
            tokens: MemoryTokenStore(token: "stored-token"),
            defaults: Fixture.defaults(),
            phase: .signedIn(account.person)
        )
        return (SetupModel(session: session, salon: salon, book: book, now: { Fixture.morning }), api, session)
    }
}
