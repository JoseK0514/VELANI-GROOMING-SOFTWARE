import Foundation
import Testing
@testable import VelaniGroom

@Suite("Today")
@MainActor
struct TodayModelTests {
    private func make(
        _ salon: ScriptedSalon,
        as membership: Membership = Fixture.salon,
        now: @escaping () -> Date = { Fixture.morning },
        defaults: UserDefaults = Fixture.defaults()
    ) -> (TodayModel, Session, MemoryTokenStore) {
        let account = ScriptedAccount(person: Fixture.person(salons: [membership]))
        let (session, tokens) = Fixture.session(account, salon: salon)
        return (TodayModel(session: session, salon: membership, defaults: defaults, now: now), session, tokens)
    }

    @Test("The first load reads the location, the staff and the day")
    func firstLoad() async {
        let salon = ScriptedSalon(
            locations: [Fixture.sanJuan],
            staff: [Fixture.kiara],
            day: Fixture.day([Fixture.visit("a-1")], taken: 3)
        )
        let (model, _, _) = make(salon)
        #expect(model.day == nil)

        await model.load()

        #expect(model.day?.visits.map(\.id) == ["a-1"])
        #expect(model.day?.occupancy == Occupancy(holdingPlaces: 8, occupiedPlaces: 3))
        #expect(model.location == Fixture.sanJuan)
        #expect(model.loadedAt == Fixture.morning)
        #expect(model.failure == nil)
        #expect(salon.calls == [.locations, .staff, .day])
    }

    @Test("A reload asks for the day and nothing else")
    func reload() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([]))
        let (model, _, _) = make(salon)
        await model.load()
        await model.load()
        #expect(salon.calls == [.locations, .staff, .day, .day])
    }

    @Test("The date is the salon's, wherever the phone is", arguments: [
        // 03:30 UTC on December 25 is still the evening of the 24th in San Juan.
        ("America/Puerto_Rico", 1_798_169_400.0, "2026-12-24"),
        ("America/Puerto_Rico", 1_798_171_200.0, "2026-12-25"),
        ("America/Los_Angeles", 1_798_171_200.0, "2026-12-24"),
        ("Europe/Madrid", 1_798_150_000.0, "2026-12-24"),
        ("Europe/Madrid", 1_798_160_400.0, "2026-12-25"),
    ])
    func salonDate(zone: String, seconds: Double, expected: String) {
        let date = TodayModel.serviceDate(at: Date(timeIntervalSince1970: seconds), in: TimeZone(identifier: zone)!)
        #expect(date == expected)
    }

    @Test("After midnight in the salon, a reload asks for the new date")
    func newDay() async {
        let clock = TestClock(Date(timeIntervalSince1970: 1_798_169_400))
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([]))
        let (model, _, _) = make(salon, now: { clock.now })
        await model.load()
        clock.now = Date(timeIntervalSince1970: 1_798_171_200)
        await model.load()
        #expect(salon.askedDays == ["l-1/2026-12-24", "l-1/2026-12-25"])
        #expect(model.day?.serviceDate == "2026-12-25")
    }

    @Test("The day is sorted into groups, in the order of the day, and empty groups are left out")
    func sections() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([
            Fixture.visit("a-1", .completed),
            Fixture.visit("a-2", .inProgress, minutes: 10),
            Fixture.visit("a-3", .scheduled, minutes: 20),
            Fixture.visit("a-4", .checkedIn, minutes: 30),
            Fixture.visit("a-5", .cancelled, minutes: 40),
            Fixture.visit("a-6", .scheduled, minutes: 50),
            Fixture.visit("a-7", .noShow, minutes: 60),
        ]))
        let (model, _, _) = make(salon)
        await model.load()

        #expect(model.sections.map(\.group) == [.arriving, .inSalon, .done, .noShows, .cancelled])
        #expect(model.sections[0].visits.map(\.id) == ["a-3", "a-6"])
        #expect(model.sections[1].visits.map(\.id) == ["a-2", "a-4"])
    }

    @Test("What needs attention is grouped by kind, most urgent first, each visit once")
    func attention() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day(
            [Fixture.visit("a-1"), Fixture.visit("a-2", pet: "Luna"), Fixture.visit("a-3", .ready, pet: "Coco")],
            attention: [
                AttentionItem(kind: .notConfirmed, visitId: "a-2"),
                AttentionItem(kind: .notConfirmed, visitId: "a-1"),
                AttentionItem(kind: .messageNotSent, visitId: "a-3"),
                AttentionItem(kind: .messageNotSent, visitId: "a-3"),
                AttentionItem(kind: .changeToReview, visitId: nil),
            ]
        ))
        let (model, _, _) = make(salon)
        await model.load()

        #expect(model.attention.map(\.kind) == [.messageNotSent, .changeToReview, .notConfirmed])
        #expect(model.attention[0].count == 2)
        #expect(model.attention[0].visits.map(\.id) == ["a-3"])
        #expect(model.attention[1].visits.isEmpty)
        #expect(model.attention[2].visits.map(\.id) == ["a-1", "a-2"])
    }

    @Test("Rows name the groomer only for owners and front desk in a salon with several groomers", arguments: [
        (Roles(owner: true), [Fixture.kiara, Fixture.sonia], true),
        (Roles(frontDesk: true), [Fixture.kiara, Fixture.sonia, Fixture.deskOnly], true),
        (Roles(owner: true), [Fixture.kiara, Fixture.deskOnly], false),
        (Roles(owner: true, groomer: true), [Fixture.kiara], false),
        (Roles(groomer: true), [Fixture.kiara, Fixture.sonia], false),
    ])
    func groomerNames(roles: Roles, staff: [StaffMember], expected: Bool) async {
        let membership = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-1", roles: roles)
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], staff: staff, day: Fixture.day([]))
        let (model, _, _) = make(salon, as: membership)
        await model.load()
        #expect(model.showsGroomers == expected)
    }

    @Test("A failed first load shows the reason and no list")
    func firstLoadFails() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([]))
        salon.fail(.day, with: .offline)
        let (model, _, _) = make(salon)
        await model.load()
        #expect(model.day == nil)
        #expect(model.failure == .offline)

        salon.succeed(.day)
        await model.load()
        #expect(model.day != nil)
        #expect(model.failure == nil)
    }

    @Test("A failed reload keeps the list and the time it was read")
    func reloadFails() async {
        let clock = TestClock(Fixture.morning)
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([Fixture.visit("a-1")]))
        let (model, _, _) = make(salon, now: { clock.now })
        await model.load()

        clock.now = Fixture.morning.addingTimeInterval(30)
        salon.fail(.day, with: .noAnswer)
        await model.load()

        #expect(model.day?.visits.map(\.id) == ["a-1"])
        #expect(model.failure == .noAnswer)
        #expect(model.loadedAt == Fixture.morning)
    }

    @Test("A token the server no longer accepts signs the phone out")
    func signedOut() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([]))
        salon.fail(.day, with: .signedOut)
        let (model, session, tokens) = make(salon)
        await model.load()
        #expect(session.phase == .signedOut)
        #expect(tokens.read() == nil)
        #expect(model.failure == nil)
    }

    @Test("A salon with no location in use says so instead of waiting forever")
    func noLocation() async {
        let salon = ScriptedSalon(locations: [])
        let (model, _, _) = make(salon)
        await model.load()
        #expect(model.failure == .notFound)
        #expect(salon.calls == [.locations])
    }

    @Test("Choosing another location reads its day, and the phone remembers the choice")
    func chooseLocation() async {
        let defaults = Fixture.defaults()
        let salon = ScriptedSalon(locations: [Fixture.sanJuan, Fixture.bayamon])
        salon.set(Fixture.day([Fixture.visit("a-1")]), at: "l-1")
        salon.set(Fixture.day([Fixture.visit("b-1"), Fixture.visit("b-2")]), at: "l-2")
        let (model, _, _) = make(salon, defaults: defaults)
        await model.load()
        #expect(model.location == Fixture.sanJuan)
        #expect(model.hasSeveralLocations)

        await model.choose(Fixture.bayamon)
        #expect(model.location == Fixture.bayamon)
        #expect(model.day?.visits.map(\.id) == ["b-1", "b-2"])

        let (again, _, _) = make(salon, defaults: defaults)
        await again.load()
        #expect(again.location == Fixture.bayamon)
    }

    @Test("A visit that moved is in the list at once, and the day is read again for the count and the list of what needs attention")
    func took() async {
        let late = AttentionItem(kind: .notConfirmed, visitId: "a-2")
        let salon = ScriptedSalon(
            locations: [Fixture.sanJuan],
            day: Fixture.day([Fixture.visit("a-1"), Fixture.visit("a-2")], taken: 0, attention: [late])
        )
        let (model, _, _) = make(salon)
        await model.load()
        #expect(model.day?.attention == [late])

        // The salon's own answer after the check-in: one place taken, nothing left to confirm.
        salon.set(Fixture.day([Fixture.visit("a-1"), Fixture.visit("a-2", .checkedIn)], taken: 1))
        model.took(Fixture.visit("a-2", .checkedIn))
        #expect(model.sections.map(\.group) == [.arriving, .inSalon])
        #expect(model.day?.occupancy.occupiedPlaces == 0)

        await model.reading?.value
        #expect(model.day?.occupancy.occupiedPlaces == 1)
        #expect(model.day?.attention == [])
        #expect(salon.calls.filter { $0 == .day }.count == 2)

        // A visit that is not in the list may have been booked just now, so the day is read again.
        model.took(Fixture.visit("z-9"))
        #expect(model.day?.visits.count == 2)
        await model.reading?.value
        #expect(salon.calls.filter { $0 == .day }.count == 3)
    }

    @Test("How full the salon is has three levels")
    func occupancy() {
        #expect(Occupancy(holdingPlaces: 8, occupiedPlaces: 7).level == .room)
        #expect(Occupancy(holdingPlaces: 8, occupiedPlaces: 8).level == .full)
        #expect(Occupancy(holdingPlaces: 8, occupiedPlaces: 9).level == .over)
    }
}

@Suite("A visit")
@MainActor
struct VisitModelTests {
    private func detail(_ visit: DayVisit) -> VisitDetail {
        VisitDetail(visit: visit, contacts: [], events: [], acceptedTotalCents: 5500, missingAgreements: [], missingDocuments: [])
    }

    @Test("The screen opens with what the row knew, then shows the full visit")
    func load() async {
        let row = Fixture.visit("a-1", .checkedIn)
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], visits: [detail(Fixture.visit("a-1", .inProgress))])
        let (session, _) = Fixture.session(ScriptedAccount(person: Fixture.person(salons: [Fixture.salon])), salon: salon)
        let model = VisitModel(session: session, salon: Fixture.salon, visitId: "a-1", known: row)
        #expect(model.visit?.status == .checkedIn)
        #expect(model.detail == nil)

        await model.load()
        #expect(model.visit?.status == .inProgress)
        #expect(model.detail?.acceptedTotalCents == 5500)
    }

    @Test("A visit that cannot be read keeps what the row knew and says why")
    func fails() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan])
        salon.fail(.visit, with: .offline)
        let (session, _) = Fixture.session(ScriptedAccount(person: Fixture.person(salons: [Fixture.salon])), salon: salon)
        let model = VisitModel(session: session, salon: Fixture.salon, visitId: "a-1", known: Fixture.visit("a-1"))
        await model.load()
        #expect(model.visit?.id == "a-1")
        #expect(model.detail == nil)
        #expect(model.failure == .offline)
    }
}

/// A clock a test can move.
final class TestClock: @unchecked Sendable {
    var now: Date
    init(_ now: Date) { self.now = now }
}
