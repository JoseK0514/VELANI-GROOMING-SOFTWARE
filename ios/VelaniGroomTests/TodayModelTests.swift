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

    // MARK: Finding a pet

    @Test("Two pets named Luna are told apart by breed or size, and by their client")
    func twoLunas() async {
        var poodle = Fixture.visit("a-1", pet: "Luna")
        poodle.breed = "Poodle"
        poodle.customerName = "Javier Rivera"
        poodle.photoId = "f-1"
        var large = Fixture.visit("a-2", pet: "Luna")
        large.petSize = .large
        large.customerName = "Marta Peña"
        #expect([poodle, large].map(\.kindName) == ["Poodle", "Large"])
        #expect(["Luna", "Max de la Vega", "Maximiliano Fernando"].map { Fixture.visit("a-3", pet: $0).hasLongWord } == [false, false, true])
        let (model, _, _) = make(ScriptedSalon(locations: [Fixture.sanJuan], staff: [Fixture.kiara], day: Fixture.day([poodle, large])))
        await model.load()
        model.search = "luna"
        #expect(model.sections.first?.visits.count == 2)
        model.search = "luna pena"
        #expect(model.sections.first?.visits.map(\.id) == ["a-2"])
        model.search = "  POO "
        #expect(model.sections.first?.visits.map(\.id) == ["a-1"])
    }

    @Test("Looking for a pet that is not on the day finds nobody, asks the server nothing and leaves the day alone")
    func notToday() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], staff: [Fixture.kiara], day: Fixture.day([Fixture.visit("a-1")]))
        let (model, _, _) = make(salon)
        await model.load()
        let calls = salon.calls.count
        model.search = "Rocky"
        #expect(model.isSearching)
        #expect(model.sections.isEmpty)
        #expect(model.day?.visits.count == 1)
        // A word in the middle of a name is not a match.
        model.search = "ax"
        #expect(model.sections.isEmpty)
        model.search = "  "
        #expect(!model.isSearching)
        #expect(model.sections.count == 1)
        #expect(salon.calls.count == calls)
    }

    @Test("A reload asks for the day and nothing else")
    func reload() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([]))
        let (model, _, _) = make(salon)
        await model.load()
        await model.load()
        #expect(salon.calls == [.locations, .staff, .day, .day])
    }

    @Test("Coming back to Today reads the staff and the locations again, so a new groomer can be chosen for a tip")
    func refresh() async {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], staff: [Fixture.kiara], day: Fixture.day([Fixture.visit("a-1")]))
        let (model, _, _) = make(salon)
        await model.refresh()
        #expect(salon.calls == [.locations, .staff, .day])
        let marta = StaffMember(id: "m-9", name: "Marta Cruz", isGroomer: true)
        var renamed = Fixture.sanJuan
        renamed.name = "San Juan Centro"
        salon.set(locations: [renamed], staff: [Fixture.kiara, marta])
        await model.load()
        #expect(model.staff == [Fixture.kiara])
        await model.refresh()
        #expect(model.staff == [Fixture.kiara, marta])
        #expect(model.location?.name == "San Juan Centro")
        #expect(model.day?.visits.map(\.id) == ["a-1"])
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

    @Test("A visit whose groomer left is listed even when it is on a later day")
    func groomerLeft() async {
        let later = Fixture.visit("z-1", pet: "Nala")
        let today = Fixture.visit("a-1")
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], day: Fixture.day([today], attention: [
            AttentionItem(kind: .groomerLeft, visitId: today.id, visit: today),
            AttentionItem(kind: .groomerLeft, visitId: later.id, visit: later),
        ]))
        let (model, _, _) = make(salon)
        await model.load()
        #expect(model.attention.map(\.count) == [2])
        #expect(model.attention[0].visits.map(\.id) == ["a-1", "z-1"])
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
        // The two numbers stay on one line, in either language.
        #expect(DayWords.places(Occupancy(holdingPlaces: 8, occupiedPlaces: 7)).contains(#/7\u{00A0}\p{L}+\u{00A0}8/#))
    }
}

@Suite("The moments on Today")
@MainActor
struct TodayMomentsTests {
    /// Counts the times a row was asked to travel.
    @MainActor
    private final class Moves {
        var count = 0
    }

    private struct Setup {
        let model: TodayModel
        let salon: ScriptedSalon
        let clock: TestClock
        let moves: Moves

        /// The list is on the screen, as a screen has it.
        @MainActor
        func uncover() {
            model.uncover { [moves] change in
                moves.count += 1
                change()
            }
        }

        @MainActor var groups: [DayGroup] { model.sections.map(\.group) }
    }

    /// Today with the list open.
    private func open(_ visits: [DayVisit]) async -> Setup {
        let inSalon: [VisitStatus] = [.checkedIn, .inProgress, .ready]
        let taken = visits.filter { inSalon.contains($0.status) }.count
        let salon = ScriptedSalon(locations: [Fixture.sanJuan, Fixture.bayamon], day: Fixture.day(visits, taken: taken))
        let (session, _) = Fixture.session(ScriptedAccount(person: Fixture.person(salons: [Fixture.salon])), salon: salon)
        let clock = TestClock(Fixture.morning)
        let model = TodayModel(session: session, salon: Fixture.salon, defaults: Fixture.defaults(), now: { clock.now })
        let setup = Setup(model: model, salon: salon, clock: clock, moves: Moves())
        setup.uncover()
        await model.load()
        return setup
    }

    @Test("A first look moves nothing and combs nothing, even with a pet that is ready")
    func firstLook() async {
        let s = await open([Fixture.visit("a-1", .ready), Fixture.visit("a-2", .completed)])
        #expect(s.moves.count == 0)
        #expect(s.model.justReady.isEmpty)
        #expect(!s.model.sawLastLeave)
    }

    @Test("A pet that becomes ready moves its row once and gets its line combed once")
    func becomesReady() async {
        let s = await open([Fixture.visit("a-1", .inProgress), Fixture.visit("a-2", .ready)])
        s.salon.set(Fixture.day([Fixture.visit("a-1", .ready), Fixture.visit("a-2", .ready)], taken: 2))
        s.model.took(Fixture.visit("a-1", .ready))
        #expect(s.groups == [.ready])
        #expect(s.moves.count == 1)
        #expect(s.model.justReady == ["a-1"])
        await s.model.reading?.value
        s.model.took(Fixture.visit("a-1", .ready))
        await s.model.reading?.value
        #expect(s.moves.count == 1)
        s.model.endCombing()
        await s.model.load()
        #expect(s.model.justReady.isEmpty)
    }

    @Test("A pet that someone else marked ready gets the same when the list reads itself again")
    func markedByAnother() async {
        let s = await open([Fixture.visit("a-1", .inProgress)])
        s.salon.set(Fixture.day([Fixture.visit("a-1", .ready)], taken: 1))
        await s.model.load()
        #expect(s.moves.count == 1)
        #expect(s.model.justReady == ["a-1"])
    }

    @Test("A list that reads itself again and finds every pet where it was moves nothing")
    func nothingMoved() async {
        let s = await open([Fixture.visit("a-1", .inProgress), Fixture.visit("a-2", .ready)])
        s.salon.set(Fixture.day(
            [Fixture.visit("a-1", .inProgress), Fixture.visit("a-2", .ready, dueCents: 5500), Fixture.visit("a-3")],
            taken: 2
        ))
        await s.model.load()
        #expect(s.model.shown?.visits.count == 3)
        #expect(s.moves.count == 0)
        #expect(s.model.justReady.isEmpty)
    }

    @Test("A pet that moves anywhere else travels, and no line is combed")
    func movesElsewhere() async {
        let s = await open([Fixture.visit("a-1"), Fixture.visit("a-2", .ready)])
        s.model.took(Fixture.visit("a-1", .checkedIn))
        #expect(s.moves.count == 1)
        #expect(s.model.justReady.isEmpty)
    }

    @Test("An answer that left before a visit moved does not send its row back")
    func staleAnswer() async {
        let s = await open([Fixture.visit("a-1", .inProgress)])
        s.salon.holdDay()
        let late = Task { await s.model.load() }
        while s.salon.calls.filter({ $0 == .day }).count < 2 { await Task.yield() }
        s.salon.set(Fixture.day([Fixture.visit("a-1", .ready)], taken: 1))
        s.model.took(Fixture.visit("a-1", .ready))
        s.salon.releaseDay()
        await late.value
        #expect(s.groups == [.ready])
        await s.model.reading?.value
        #expect(s.groups == [.ready])
        #expect(s.moves.count == 1)
    }

    @Test("While a visit covers the list nothing moves, and the move shows once when the person comes back")
    func covered() async {
        let s = await open([Fixture.visit("a-1", .inProgress)])
        s.model.cover()
        s.salon.set(Fixture.day([Fixture.visit("a-1", .ready)], taken: 1))
        s.model.took(Fixture.visit("a-1", .ready))
        await s.model.reading?.value
        #expect(s.groups == [.inSalon])
        #expect(s.model.day?.visits.first?.status == .ready)
        #expect(s.moves.count == 0)

        s.uncover()
        #expect(s.groups == [.ready])
        #expect(s.moves.count == 1)
        #expect(s.model.justReady == ["a-1"])

        s.model.cover()
        s.uncover()
        #expect(s.moves.count == 1)
        #expect(s.model.justReady.isEmpty)
    }

    @Test("A pet that goes back to grooming and is ready again moves its row, and its line is not combed again")
    func readyAgain() async {
        let s = await open([Fixture.visit("a-1", .inProgress)])
        s.model.took(Fixture.visit("a-1", .ready))
        s.model.endCombing()
        s.model.took(Fixture.visit("a-1", .inProgress))
        s.model.took(Fixture.visit("a-1", .ready))
        #expect(s.moves.count == 3)
        #expect(s.model.justReady.isEmpty)
    }

    @Test("Another location, another day and a list read after a long break are in their place at once")
    func inPlaceAtOnce() async {
        let s = await open([Fixture.visit("a-1", .inProgress)])
        let ready = Fixture.day([Fixture.visit("a-1", .ready)], taken: 1)
        s.salon.set(ready)
        await s.model.choose(Fixture.bayamon)
        #expect(s.groups == [.ready])

        s.salon.set(Fixture.day([Fixture.visit("a-1", .inProgress)], taken: 1))
        s.clock.now = Fixture.morning.addingTimeInterval(16 * 3600)
        await s.model.load()
        s.salon.set(ready)
        s.clock.now = Fixture.morning.addingTimeInterval(16 * 3600 + 5 * 60)
        await s.model.load()
        #expect(s.groups == [.ready])
        #expect(s.moves.count == 0)
        #expect(s.model.justReady.isEmpty)
    }

    @Test("The pet that goes home is seen only by a person who had the list open when the last one left")
    func lastLeaves() async {
        let gone = Fixture.day([Fixture.visit("a-1", .completed), Fixture.visit("a-2", .completed)], taken: 0)
        let s = await open([Fixture.visit("a-1", .ready), Fixture.visit("a-2", .completed)])
        s.salon.set(gone)
        s.model.took(Fixture.visit("a-1", .completed))
        // The places are the server's to say, so the words wait for its answer.
        #expect(s.model.shown?.everyoneHasGone == false)
        await s.model.reading?.value
        #expect(s.model.shown?.everyoneHasGone == true)
        #expect(s.model.sawLastLeave)

        let later = await open([Fixture.visit("a-1", .completed), Fixture.visit("a-2", .completed)])
        #expect(later.model.shown?.everyoneHasGone == true)
        #expect(!later.model.sawLastLeave)
    }

    @Test("Everyone has gone home only when a pet came, none is still to come and no place is taken")
    func everyoneHasGone() {
        let left = Fixture.visit("a-1", .completed)
        #expect(Fixture.day([left, Fixture.visit("a-2", .cancelled), Fixture.visit("a-3", .noShow)], taken: 0).everyoneHasGone)
        #expect(!Fixture.day([], taken: 0).everyoneHasGone)
        #expect(!Fixture.day([Fixture.visit("a-2", .cancelled)], taken: 0).everyoneHasGone)
        for status in [VisitStatus.scheduled, .checkedIn, .inProgress, .ready] {
            #expect(!Fixture.day([left, Fixture.visit("a-2", status)], taken: 0).everyoneHasGone)
        }
        // A groomer sees their own pets. Another groomer's pet is still here.
        #expect(!Fixture.day([left], taken: 1).everyoneHasGone)
    }

    @Test("A last visit that is cancelled brings the words and sends no pet home")
    func lastIsCancelled() async {
        let s = await open([Fixture.visit("a-1", .completed), Fixture.visit("a-2")])
        s.model.took(Fixture.visit("a-2", .cancelled))
        #expect(s.model.shown?.everyoneHasGone == true)
        #expect(!s.model.sawLastLeave)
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
