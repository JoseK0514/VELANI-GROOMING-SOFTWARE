import Foundation
import Testing
@testable import VelaniGroom

private typealias Fx = SetupFixture

private let retired = SetupChange.service({
    var service = SetupFixture.groom
    service.isRetired = true
    return service
}())

@Suite("Saving the setup")
@MainActor
struct SetupSavingTests {
    @Test("an owner who works alone finishes the steps and the salon can take bookings")
    func alone() async throws {
        let (model, _, _) = Fx.setup(Fx.fresh)
        var book: SetupBook { model.book! }
        #expect(await model.save(OpeningDraft(book, at: model.locations[0], newId: Fx.ids("o")).plan(book), as: .hours) == .saved)
        #expect(model.saved?.opensBookings == false)
        var service = ServiceDraft(book, idea: ServiceIdea.all[0], newId: Fx.ids("s"))
        service.prices[0].from = "45"
        #expect(await model.save(service.plan(book), as: .service, about: "Full groom") == .saved)
        #expect(model.progress?.isDone == false)
        let me = try #require(model.me)
        #expect(await model.save(GroomerDraft(me, book, at: model.locations[0], newId: Fx.ids("g")).plan(book), as: .groomer, about: "Sonia") == .saved)
        #expect(model.progress?.isDone == true)
        #expect(model.saved?.work == .groomer)
        #expect(model.saved?.opensBookings == true)
        #expect(model.saved?.notice.detail == String(localized: "The salon can take bookings now."))
    }

    @Test("saved is said only after the server confirms, and once for each save")
    func confirmed() async {
        let (model, _, _) = Fx.setup(Fx.ready)
        #expect(model.saved == nil)
        await model.save([retired], as: .serviceRetired, about: "Full groom")
        #expect(model.working == nil)
        #expect(model.saved == SetupModel.Saved(work: .serviceRetired, about: "Full groom"))
        #expect(model.book?.services[0].isRetired == true)
        #expect(model.book?.services[0].version == 2)
        model.settle()
        #expect(model.saved == nil)
    }

    @Test("a second press while the first is on its way does nothing")
    func twice() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        async let first = model.save([retired], as: .serviceRetired)
        async let second = model.save([retired], as: .serviceRetired)
        let outcomes = await [first, second]
        #expect(outcomes.filter { $0 == .saved }.count == 1)
        #expect(api.received.count == 1)
    }

    @Test("a lost answer is sent again as the same try")
    func lost() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        api.loseAnswer(.change(.service))
        #expect(await model.save([retired], as: .serviceRetired) == .notSaved)
        #expect(model.trouble == SetupModel.Trouble(work: .serviceRetired, failure: .noAnswer))
        #expect(await model.save([retired], as: .serviceRetired) == .saved)
        #expect(api.received.count == 2)
        #expect(Set(api.received.map(\.key)).count == 1)
        #expect(model.book?.services[0].version == 2)
    }

    @Test("a save that stops halfway says so and sends only the rest")
    func halfway() async throws {
        let (model, api, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members = Fx.fresh.members })
        let draft = GroomerDraft(try #require(model.me), model.book!, at: model.locations[0], newId: Fx.ids())
        api.fail(.change(.shifts), with: .offline)
        #expect(await model.save(draft.plan(model.book!), as: .groomer) == .notSaved)
        #expect(model.trouble?.isPartly == true)
        #expect(model.trouble?.failure == .offline)
        #expect(model.trouble?.notice.head == String(localized: "Partly saved."))
        api.succeed(.change(.shifts))
        #expect(draft.plan(model.book!).map(\.kind) == [.shifts, .performs])
        #expect(await model.save(draft.plan(model.book!), as: .groomer) == .saved)
        #expect(api.received.map(\.change.kind) == [.member, .shifts, .performs])
    }

    @Test("a change someone else made first is shown, not overwritten")
    func overtaken() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        api.set(Fx.changed(Fx.ready) {
            $0.services[0].bathMinutes = 30
            $0.services[0].version = 2
        })
        #expect(await model.save([retired], as: .serviceRetired) == .overtaken)
        #expect(model.book?.services[0].bathMinutes == 30)
        #expect(model.book?.services[0].isRetired == false)
        #expect(model.trouble?.notice.head == String(localized: "Already changed."))
    }

    @Test("a session that ended goes back to sign-in")
    func ended() async {
        let (model, api, session) = Fx.setup(Fx.ready)
        api.fail(.change(.service), with: .signedOut)
        await model.save([retired], as: .serviceRetired)
        #expect(session.phase == .signedOut)
    }

    @Test("a new salon name reaches the rest of the app")
    func renamed() async {
        let (model, _, session) = Fx.setup(Fx.ready)
        var salon = Fx.ready.salon
        salon.name = "Patitas Felices"
        await model.save([.salon(salon)], as: .salon)
        #expect(session.person?.salons.first?.businessName == "Patitas Felices")
    }

    @Test("an owner who gives up the role can no longer change things")
    func gaveUp() async throws {
        let (model, _, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members.append(Fx.member("m-2") { $0.roles = Roles(owner: true) }) })
        #expect(model.canEdit)
        var draft = RolesDraft(try #require(model.me))
        draft.roles = Roles(groomer: true)
        await model.save(draft.plan(model.book!), as: .roles)
        #expect(!model.canEdit)
        #expect(model.progress == nil)
    }

    @Test("a second person who signs in starts from nothing")
    func secondPerson() {
        let (_, _, session) = Fx.setup(Fx.ready)
        let first = SetupModel.shared(session, Fixture.salon)
        #expect(SetupModel.shared(session, Fixture.salon) === first)
        var other = Fixture.person(salons: [Fixture.salon])
        other.id = "p-2"
        session.update(other)
        #expect(SetupModel.shared(session, Fixture.salon) !== first)
    }
}

@Suite("Removing a person")
@MainActor
struct SetupRemovalTests {
    private let kiara = Fx.member("m-2")

    @Test("coming visits keep a person on the team, with how many and when")
    func visits() async {
        let (model, api, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members.append(kiara) })
        api.keep("m-2", for: ComingVisits(count: 3, nextDay: "2026-12-28"))
        #expect(await model.remove(kiara) == .notSaved)
        #expect(model.trouble?.visits == ComingVisits(count: 3, nextDay: "2026-12-28"))
        #expect(model.trouble?.notice.head == String(localized: "Not removed."))
        #expect(model.team.count == 2)
    }

    @Test("a person without visits leaves the team")
    func leaves() async {
        let (model, _, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members.append(kiara) })
        #expect(await model.remove(kiara) == .saved)
        #expect(model.team.map(\.id) == ["m-1"])
    }
}

@Suite("Who sees what in setup")
@MainActor
struct SetupPlaceTests {
    @Test("only an owner has the steps, and front desk keeps days off")
    func roles() {
        #expect(Fx.setup(Fx.fresh).model.progress != nil)
        var desk = Fixture.salon
        desk.roles = Roles(frontDesk: true)
        let model = Fx.setup(Fx.fresh, as: desk).model
        #expect(model.progress == nil)
        #expect(!model.canEdit)
        #expect(model.isOffice)
        desk.roles = Roles(groomer: true)
        #expect(!Fx.setup(Fx.fresh, as: desk).model.isOffice)
    }

    @Test("a failed read keeps what was on screen")
    func failedRead() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        api.fail(.book, with: .offline)
        await model.load()
        #expect(model.failure == .offline)
        #expect(model.book == Fx.ready)
    }

    @Test("days in a row with the same times share a line")
    func lines() {
        let week = (1...5).map { (weekday: $0, from: "09:00", to: "17:00") } + [(weekday: 6, from: "09:00", to: "13:00")]
        let lines = SetupWords.week(week)
        #expect(lines.map(\.isOn) == [true, true, false])
        #expect(lines.map(\.times) == [
            SetupWords.times("09:00", "17:00"),
            SetupWords.times("09:00", "13:00"),
            String(localized: "Closed"),
        ])
        #expect(lines[1].days == SetupWords.dayTitle(6))
    }
}
