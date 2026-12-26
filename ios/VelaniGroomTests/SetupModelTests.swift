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

    /// The setup with one step left, and the save that finishes it.
    private func oneStepLeft() throws -> (model: SetupModel, api: ScriptedSetup, plan: [SetupChange]) {
        let (model, api, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members = Fx.fresh.members })
        let book = try #require(model.book)
        let draft = GroomerDraft(try #require(model.me), book, at: model.locations[0], newId: Fx.ids())
        return (model, api, draft.plan(book))
    }

    /// What `mayOpenBookings` says while a save waits for its answer.
    private func mayOpenBookings(_ model: SetupModel, _ api: ScriptedSetup, _ plan: [SetupChange], _ work: SetupModel.Work) async -> Bool {
        api.hold()
        let save = Task { await model.save(plan, as: work) }
        while model.working == nil { await Task.yield() }
        defer { save.cancel() }
        return model.mayOpenBookings
    }

    @Test("the last step is shown done to someone who saw it unfinished, and then the steps go")
    func lastStep() async throws {
        let (model, _, plan) = try oneStepLeft()
        #expect(model.steps?.isDone == false)
        model.sawSteps()
        model.closeSteps()
        #expect(model.steps?.isDone == false)
        #expect(await model.save(plan, as: .groomer) == .saved)
        #expect(model.steps?.isDone == true)
        model.closeSteps()
        #expect(model.steps == nil)
    }

    @Test("a salon that is ready when Today opens never shows the steps")
    func readyFromTheStart() {
        let (model, _, _) = Fx.setup(Fx.ready)
        model.sawSteps()
        #expect(model.steps == nil)
    }

    @Test("only the save of the last step may open bookings")
    func opensBookings() async throws {
        let (model, api, plan) = try oneStepLeft()
        #expect(await mayOpenBookings(model, api, plan, .groomer))
        let other = try oneStepLeft()
        let salon = try #require(other.model.book?.salon)
        #expect(await !mayOpenBookings(other.model, other.api, [.salon(salon)], .salon))
        let (first, held, _) = Fx.setup(Fx.fresh)
        let book = try #require(first.book)
        let opening = OpeningDraft(book, at: first.locations[0], newId: Fx.ids("o")).plan(book)
        #expect(await !mayOpenBookings(first, held, opening, .hours))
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
        #expect(model.trouble?.notice == .notConfirmed)
        #expect(await model.save([retired], as: .serviceRetired) == .saved)
        #expect(api.received.count == 2)
        #expect(Set(api.received.map(\.key)).count == 1)
        #expect(model.book?.services[0].version == 2)
    }

    @Test("a form about something someone else took away does not open")
    func gone() {
        let (model, _, _) = Fx.setup(Fx.ready)
        #expect(model.has(.service(id: Fx.ready.services[0].id)))
        #expect(model.has(.newService(nil)))
        #expect(model.has(.roles(memberId: Fx.ready.members[0].id)))
        #expect(model.has(.hours(locationId: Fx.ready.locations[0].id)))
        #expect(!model.has(.service(id: "gone")))
        #expect(!model.has(.charge(id: "gone")))
        #expect(!model.has(.agreement(id: "gone")))
        #expect(!model.has(.pay(memberId: "gone")))
        #expect(!model.has(.arrival(locationId: "gone")))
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

    @Test("a week someone else saved first is shown, not overwritten")
    func overtakenWeek() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        let at = Fx.ready.locations[0]
        let theirs = Array(at.hours.prefix(3))
        api.set(Fx.changed(Fx.ready) {
            $0.locations[0].hours = theirs
            $0.locations[0].version = 2
        })
        var mine = HoursDraft(Fx.ready, at: at, newId: Fx.ids())
        mine.week.toggle(6)
        #expect(await model.save(mine.plan(model.book!), as: .hours) == .overtaken)
        #expect(model.book?.locations[0].hours == theirs)
        #expect(model.trouble?.notice.head == String(localized: "Already changed."))
    }

    @Test("each step of a save names the version the step before it left")
    func versions() async throws {
        let (model, api, _) = Fx.setup(Fx.changed(Fx.ready) { $0.members = Fx.fresh.members })
        let draft = GroomerDraft(try #require(model.me), model.book!, at: model.locations[0], newId: Fx.ids())
        #expect(await model.save(draft.plan(model.book!), as: .groomer) == .saved)
        let named = api.received.map { received -> Int? in
            switch received.change {
            case .shifts(_, let version, _), .performs(_, let version, _): version
            default: nil
            }
        }
        #expect(named == [nil, 2, 3])
        #expect(model.me?.version == 4)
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
    func secondPerson() async {
        let (_, _, session) = Fx.setup(Fx.ready)
        let first = SetupModel.shared(session, Fixture.salon)
        #expect(SetupModel.shared(session, Fixture.salon) === first)
        var other = Fixture.person(salons: [Fixture.salon])
        other.id = "p-2"
        // An answer about someone else does not put them in the place of whoever is here.
        session.update(other)
        #expect(session.person?.id == "p-1")
        await session.signOut()
        session.signedIn(SignedIn(token: "second-token", person: other))
        #expect(session.person?.id == "p-2")
        #expect(SetupModel.shared(session, Fixture.salon) !== first)
    }
}

@Suite("Inviting a person")
@MainActor
struct SetupInvitationTests {
    private var draft: InviteDraft {
        var draft = InviteDraft(at: Fx.ready.locations[0], newId: Fx.ids())
        draft.name = "Kiara Vega"
        draft.email = "kiara@patitas.example"
        return draft
    }

    private func waiting() -> (model: SetupModel, api: ScriptedSetup, session: Session) {
        Fx.setup(Fx.changed(Fx.ready) { $0.members.append(Fx.member("m-2") { $0.status = .invited }) })
    }

    @Test("the email goes out last, once everything else is saved")
    func last() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        #expect(await model.save(draft.plan(model.book!), as: .invite, about: "Kiara Vega") == .saved)
        #expect(api.received.map(\.change.kind) == [.invite, .shifts, .performs, .invitation])
        #expect(model.saved?.notice.head == String(localized: "Saved."))
        let who = "Kiara Vega"
        #expect(model.saved?.notice.detail == String(localized: "An email tells \(who) how to join."))
        let day = SetupWords.dayText("2026-12-24")
        #expect(SetupWords.invitation(model.team[1], in: model.zone) == String(localized: "Invited on \(day), has not joined yet"))
    }

    @Test("when the email fails the person stays invited, and only the email is sent again")
    func failed() async {
        let (model, api, _) = Fx.setup(Fx.ready)
        let draft = draft
        api.fail(.change(.invitation), with: .unexpected(status: 503))
        #expect(await model.save(draft.plan(model.book!), as: .invite, about: "Kiara Vega") == .notSaved)
        #expect(model.trouble?.work == .invitation)
        #expect(model.trouble?.notice.head == String(localized: "The email was not sent."))
        #expect(model.trouble?.notice.detail == String(localized: "The invitation is saved. Try again in a moment."))
        #expect(model.team[1].name == "Kiara Vega")
        #expect(model.team[1].status == .invited)
        #expect(model.team[1].invitationSentAt == nil)
        #expect(SetupWords.invitation(model.team[1], in: model.zone) == String(localized: "Invited, but no email was sent"))
        api.succeed(.change(.invitation))
        #expect(await model.save(draft.plan(model.book!), as: .invite, about: "Kiara Vega") == .saved)
        #expect(api.received.map(\.change.kind) == [.invite, .shifts, .performs, .invitation])
    }

    @Test("a lost answer never claims the email failed, and trying again is the same try")
    func lost() async {
        let (model, api, _) = waiting()
        api.loseAnswer(.change(.invitation))
        #expect(await model.save([.invitation(memberId: "m-2")], as: .invitation, about: "Kiara Vega") == .notSaved)
        #expect(model.trouble?.notice.head == String(localized: "Not confirmed."))
        #expect(await model.save([.invitation(memberId: "m-2")], as: .invitation, about: "Kiara Vega") == .saved)
        #expect(model.saved?.notice.head == String(localized: "Sent."))
        #expect(Set(api.received.map(\.key)).count == 1)
    }

    @Test("someone who joined meanwhile is shown as joined")
    func joined() async {
        let (model, api, _) = waiting()
        api.set(Fx.changed(Fx.ready) { $0.members.append(Fx.member("m-2")) })
        #expect(await model.save([.invitation(memberId: "m-2")], as: .invitation, about: "Kiara Vega") == .overtaken)
        #expect(model.team[1].status == .active)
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
