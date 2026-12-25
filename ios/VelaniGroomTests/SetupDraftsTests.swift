import Foundation
import Testing
@testable import VelaniGroom

private typealias Fx = SetupFixture

private func gaps(_ book: SetupBook) -> [SetupGap?] {
    let progress = SetupProgress(book)
    return SetupStep.allCases.map(progress.gap)
}

@Suite("The steps of a new salon")
struct SetupProgressTests {
    @Test("a salon that was just created lacks hours, a service and a groomer")
    func justCreated() {
        #expect(gaps(Fx.fresh) == [.noHours, .noServices, .noGroomer])
    }

    @Test("a salon with hours, a price and a groomer who works can take bookings")
    func bookable() {
        #expect(gaps(Fx.ready) == [nil, nil, nil])
        #expect(SetupProgress(Fx.ready).isDone)
    }

    @Test("hours are not done while windows are offered and none exist")
    func noWindows() {
        var book = Fx.changed(Fx.ready) { $0.locations[0].windows = [] }
        #expect(gaps(book)[0] == .noWindows)
        book.salon.offersWindows = false
        book.salon.offersExactTimes = true
        #expect(gaps(book)[0] == nil)
    }

    @Test("a service without a price, an add-on or a retired service is not enough")
    func notAService() {
        let changes: [(inout SalonService) -> Void] = [{ $0.prices = [] }, { $0.kind = .addOn }, { $0.isRetired = true }]
        for change in changes {
            #expect(gaps(Fx.changed(Fx.ready) { change(&$0.services[0]) })[1] == .noServices)
        }
    }

    @Test("a groomer counts only with a shift while the salon is open and a service to do")
    func groomer() {
        func gap(_ change: (inout TeamMember) -> Void) -> SetupGap? {
            gaps(Fx.changed(Fx.ready) { change(&$0.members[0]) })[2]
        }
        #expect(gap { $0.shifts = [] } == .noShifts)
        #expect(gap { $0.shifts = [Shift(id: "x", locationId: "l-1", weekday: 0, startsAt: "09:00", endsAt: "17:00")] } == .noShifts)
        #expect(gap { $0.shifts = [Shift(id: "x", locationId: "l-1", weekday: 1, startsAt: "17:00", endsAt: "20:00")] } == .noShifts)
        #expect(gap { $0.serviceIds = [] } == .noServicesDone)
        #expect(gap { $0.status = .removed } == .noGroomer)
        #expect(gap { $0.status = .invited } == nil)
    }

    @Test("the steps can be done in any order")
    func anyOrder() {
        let book = Fx.changed(Fx.fresh) {
            $0.members[0].roles.groomer = true
            $0.members[0].shifts = Fx.ready.members[0].shifts
        }
        #expect(gaps(book) == [.noHours, .noServices, .waitsForServices])
    }

    @Test("one location that is ready is enough, and an archived one does not count")
    func locations() {
        let second = SetupLocation(id: "l-2", name: "Patitas Bayamón", timeZoneId: "America/Puerto_Rico", places: 8, version: 1)
        #expect(SetupProgress(Fx.changed(Fx.ready) { $0.locations.insert(second, at: 0) }).isDone)
        #expect(gaps(Fx.changed(Fx.ready) { $0.locations[0].isArchived = true })[0] == .noHours)
    }
}

@Suite("Hours and arrivals")
struct HoursDraftTests {
    @Test("a new salon starts from Monday to Saturday, nine to five")
    func start() {
        let week = Week(hoursOf: Fx.place, newId: Fx.ids())
        #expect(week.days.map(\.weekday) == [1, 2, 3, 4, 5, 6, 0])
        #expect(week.days.filter(\.isOn).map(\.weekday) == [1, 2, 3, 4, 5, 6])
        #expect(week.days[0].spans == [Span(id: "id-1", from: "09:00", to: "17:00")])
    }

    @Test("suggested windows fit every open day and leave an hour before closing")
    func suggested() {
        func times(_ hours: [DayHours]) -> [String] {
            ArrivalDraft.suggestedWindows(hours, newId: Fx.ids()).map { "\($0.opensAt) \($0.closesAt)" }
        }
        #expect(times([DayHours(weekday: 1, opensAt: "09:00", closesAt: "17:00")]) == ["09:00 11:00", "11:00 13:00", "13:00 15:00"])
        #expect(times([
            DayHours(weekday: 1, opensAt: "08:00", closesAt: "17:00"),
            DayHours(weekday: 6, opensAt: "09:00", closesAt: "13:00"),
        ]) == ["09:00 11:00"])
        #expect(times([DayHours(weekday: 6, opensAt: "10:00", closesAt: "12:00")]) == ["10:00 12:00"])
        #expect(times([]) == [])
    }

    @Test("suggested windows follow the hours until the owner changes one")
    func follows() {
        var draft = OpeningDraft(Fx.fresh, at: Fx.place, newId: Fx.ids())
        #expect(draft.arrival.way == .both)
        #expect(draft.arrival.isSuggestion)
        let first = draft.arrival.windows[0].id
        var week = draft.hours.week
        week.set("id-1", to: "13:00")
        week.toggle(6)
        draft.setWeek(week, newId: Fx.ids("new"))
        #expect(draft.arrival.windows.map(\.closesAt) == ["11:00"])
        #expect(draft.arrival.windows.map(\.id) == [first])
        draft.arrival.addWindow(newId: Fx.ids("own"))
        #expect(draft.arrival.windows.map(\.opensAt) == ["09:00", "11:00"])
        let own = draft.arrival.windows
        week.toggle(1)
        draft.setWeek(week, newId: Fx.ids())
        #expect(draft.arrival.windows == own)
    }

    @Test("the first save sets the hours and the windows, and the salon keeps taking exact times")
    func firstSave() {
        var draft = OpeningDraft(Fx.fresh, at: Fx.place, newId: Fx.ids())
        #expect(draft.plan(Fx.fresh).map(\.kind) == [.hours, .windows])
        draft.arrival.way = .windows
        let alone = draft.plan(Fx.fresh)
        #expect(alone.map(\.kind) == [.hours, .windows, .salon])
        var salon = Fx.fresh.salon
        salon.offersExactTimes = false
        #expect(alone.last == .salon(salon))
    }

    @Test("a salon that takes windows alone keeps them, with or without a window")
    func windowsAlone() {
        var windowsOnly = Fx.fresh
        windowsOnly.salon.offersExactTimes = false
        #expect(ArrivalDraft(windowsOnly, at: Fx.place, newId: Fx.ids()).way == .windows)
        #expect(ArrivalDraft(Fx.ready, at: Fx.ready.locations[0], newId: Fx.ids()).way == .windows)
    }

    @Test("nothing is sent for what the server already has")
    func nothingNew() {
        let at = Fx.ready.locations[0]
        #expect(HoursDraft(Fx.ready, at: at, newId: Fx.ids()).plan(Fx.ready) == [])
        #expect(ArrivalDraft(Fx.ready, at: at, newId: Fx.ids()).plan(Fx.ready) == [])
    }

    @Test("shifts that are the salon's hours can move with them")
    func movesShifts() {
        var draft = HoursDraft(Fx.ready, at: Fx.ready.locations[0], newId: Fx.ids())
        #expect(draft.followers.map(\.name) == ["Sonia Rosario"])
        for span in draft.week.days.flatMap(\.spans) { draft.week.set(span.id, to: "18:00") }
        let plan = draft.plan(Fx.ready)
        #expect(plan.map(\.kind) == [.hours, .shifts])
        let shifts = (1...5).map { Shift(id: "sh-\($0)", locationId: "l-1", weekday: $0, startsAt: "09:00", endsAt: "18:00") }
        #expect(plan.last == .shifts(memberId: "m-1", version: 1, shifts))
        draft.movesShifts = false
        #expect(draft.plan(Fx.ready).map(\.kind) == [.hours])
    }

    @Test("a day whose end is not after its start cannot be saved")
    func endsBefore() {
        var week = Week(hoursOf: Fx.place, newId: Fx.ids())
        week.set("id-2", to: "09:00")
        #expect(week.faults == [2])
        #expect(!week.isReady)
        week.toggle(2)
        #expect(week.isReady)
    }

    @Test("the first day's times can be given to every open day")
    func copies() {
        var week = Week(hoursOf: Fx.place, newId: Fx.ids())
        week.set("id-1", to: "15:00")
        #expect(week.varies)
        week.copyFirstDay(newId: Fx.ids("copy"))
        #expect(!week.varies)
        #expect(week.days[6].spans[0].to == "17:00")
    }

    @Test("a window is offered on the days that are open for all of it")
    func offered() {
        let hours = [
            DayHours(weekday: 1, opensAt: "09:00", closesAt: "17:00"),
            DayHours(weekday: 6, opensAt: "10:00", closesAt: "17:00"),
        ]
        let early = DropOffWindow(id: "w", opensAt: "09:00", closesAt: "11:00")
        let windows = [
            DropOffWindow(id: "w", opensAt: "10:00", closesAt: "12:00"),
            early,
            DropOffWindow(id: "w", opensAt: "16:00", closesAt: "18:00"),
        ]
        #expect(windows.map { $0.days(hours) } == [[1, 6], [1], []])
        #expect(windows.map { SetupWords.windowNote($0, hours) } == [
            nil,
            String(localized: "Not on \(SetupWords.days([6]))"),
            String(localized: "Outside your opening hours"),
        ])
        let friday = DayHours(weekday: 5, opensAt: "10:00", closesAt: "12:00")
        #expect(SetupWords.windowNote(early, hours + [friday]) == String(localized: "Only on \(SetupWords.days([1]))"))
    }

    @Test("a window outside the hours cannot be saved, and hours can shrink around one")
    func outside() {
        let at = Fx.ready.locations[0]
        var draft = ArrivalDraft(Fx.ready, at: at, newId: Fx.ids())
        draft.set("w-1", opensAt: "16:00", closesAt: "18:00")
        #expect(!draft.isReady(at.hours))
        draft.way = .exact
        #expect(draft.isReady(at.hours))
        let shrunk = Fx.changed(Fx.ready) { book in
            for index in book.locations[0].hours.indices { book.locations[0].hours[index].opensAt = "10:00" }
        }
        #expect(SetupProgress(shrunk).hours == .noWindows)
    }
}

@Suite("Numbers as people write them")
struct WrittenTests {
    @Test("reads and writes amounts, percents and phone numbers")
    func numbers() {
        #expect(["45", "45.5", "$1,234.56", " 45.50 ", "45,50", "1,200"].map(Written.cents) == [4500, 4550, 123_456, 4550, 4550, 120_000])
        let notAmounts = ["", "abc", "45.505", "-3", "4 5x"].compactMap(Written.cents)
        #expect(notAmounts.isEmpty)
        #expect([4500, 4550, 5].map(Written.amount) == ["45", "45.50", "0.05"])
        #expect(["40", "37.5%", "101"].map(Written.share) == [4000, 3750, nil])
        #expect(["(787) 555-0142", "1 787 555 0142", "+34 612 555 014", "555-0142"].map(Written.phone)
            == ["+17875550142", "+17875550142", "+34612555014", nil])
    }
}

@Suite("Services and extra charges")
struct ServiceDraftTests {
    @Test("a common service brings names and minutes to start from, and never a price")
    func idea() {
        var draft = ServiceDraft(Fx.ready, idea: ServiceIdea.all[1], newId: Fx.ids())
        #expect(draft.name == TwoNames(en: "Bath and brush", es: "Baño y cepillado"))
        #expect(draft.bath == "45")
        #expect(draft.minutesAreAStart)
        #expect(draft.doers == ["m-1"])
        #expect(!draft.prices.contains { !$0.isEmpty })
        #expect(draft.gap == .price)
        draft.bath = "30"
        #expect(!draft.minutesAreAStart)
    }

    @Test("a common service the salon has is not suggested again")
    func ideasLeft() {
        #expect(ServiceIdea.left(Fx.fresh).count == ServiceIdea.all.count)
        #expect(!ServiceIdea.left(Fx.ready).contains { $0.name.en == "Full groom" })
        #expect(!ServiceIdea.left(Fx.changed(Fx.ready) { $0.services[0].isRetired = true }).contains { $0.name.en == "Full groom" })
    }

    @Test("a service needs both names, a price and minutes")
    func needs() {
        func gap(_ change: (inout ServiceDraft) -> Void) -> ServiceDraft.Gap? {
            var draft = ServiceDraft(Fx.groom, Fx.ready)
            change(&draft)
            return draft.gap
        }
        #expect(gap { _ in } == nil)
        #expect(gap { $0.nameEs = " " } == .names)
        #expect(gap { $0.prices = PetSize.allCases.map { PriceLine(size: $0) } } == .price)
        #expect(gap { $0.prices = PetSize.allCases.map { PriceLine(size: $0, from: "45", to: "40") } } == .price)
        #expect(gap { $0.bath = "0"; $0.finish = "" } == .minutes)
    }

    @Test("a new service is given to the groomers who were ticked")
    func doers() {
        var draft = ServiceDraft(Fx.ready, idea: ServiceIdea.all[1], newId: Fx.ids())
        draft.prices[0].from = "30"
        let plan = draft.plan(Fx.ready)
        guard case .newService(let service) = plan.first else {
            Issue.record("the service is not first")
            return
        }
        #expect(service.id == "id-1")
        #expect(service.prices == [SizePrice(size: .small, fromCents: 3000, toCents: 3000)])
        #expect(plan.last == .performs(memberId: "m-1", version: 1, serviceIds: ["s-1", "id-1"]))
        draft.doers = []
        #expect(draft.plan(Fx.ready).count == 1)
    }

    @Test("an extra charge needs both names and an amount")
    func charge() {
        var draft = ChargeDraft(idea: ChargeDraft.ideas[0], newId: Fx.ids())
        #expect(!draft.isReady)
        draft.amount = "0"
        #expect(!draft.isReady)
        draft.amount = "15"
        #expect(draft.plan(Fx.fresh) == [.newCharge(ExtraCharge(id: "id-1", name: TwoNames(en: "Matting", es: "Nudos"), amountCents: 1500, version: 1))])
    }
}

@Suite("Agreements")
struct AgreementDraftTests {
    private var written: AgreementDraft {
        var draft = AgreementDraft(newId: Fx.ids())
        draft.textEn = "Our words."
        draft.textEs = "Nuestras palabras."
        return draft
    }

    @Test("the app writes no words of an agreement, only its name")
    func noWords() {
        var draft = AgreementDraft(newId: Fx.ids())
        #expect([draft.textEn, draft.textEs] == ["", ""])
        #expect(!draft.isReady)
        #expect(written.isReady)
        draft.choose(.photoConsent)
        #expect(draft.nameEn == "Photo permission")
        draft.nameEn = "Ours"
        draft.choose(.other)
        #expect(draft.nameEn == "Ours")
    }

    @Test("only new words publish a new version")
    func newWords() {
        guard case .newAgreement(let agreement) = written.plan(Fx.fresh).first else {
            Issue.record("no agreement is made")
            return
        }
        let book = Fx.changed(Fx.fresh) { $0.agreements = [agreement] }
        var draft = AgreementDraft(agreement, newId: Fx.ids("next"))
        #expect(draft.plan(book) == [])
        draft.isRequired = true
        #expect(draft.plan(book).map(\.kind) == [.agreement])
        draft.isRequired = false
        draft.textEn = "New words."
        #expect(draft.publishesText(book))
        #expect(draft.plan(book) == [
            .agreementText(agreementId: "id-1", textId: "next-1", TwoNames(en: "New words.", es: "Nuestras palabras.")),
        ])
    }
}

@Suite("The team")
struct TeamDraftTests {
    @Test("a person who works alone becomes bookable with one form")
    func alone() {
        let book = Fx.changed(Fx.ready) { $0.members = Fx.fresh.members }
        let plan = GroomerDraft(book.members[0], book, at: book.locations[0], newId: Fx.ids()).plan(book)
        #expect(plan.map(\.kind) == [.member, .shifts, .performs])
        guard case .member(let member) = plan[0], case .shifts(_, _, let shifts) = plan[1] else {
            Issue.record("the role and the shifts are not sent")
            return
        }
        #expect(member.roles == Roles(owner: true, groomer: true))
        #expect(shifts.map { [String($0.weekday), $0.startsAt, $0.endsAt] }
            == Fx.ready.members[0].shifts.map { [String($0.weekday), $0.startsAt, $0.endsAt] })
    }

    @Test("shifts at another location stay as they are")
    func elsewhere() {
        let book = Fx.changed(Fx.ready) {
            $0.members[0].shifts.append(Shift(id: "far", locationId: "l-2", weekday: 6, startsAt: "10:00", endsAt: "14:00"))
        }
        var draft = GroomerDraft(book.members[0], book, at: book.locations[0], newId: Fx.ids())
        #expect(draft.shiftsPlan(book) == [])
        draft.week.toggle(1)
        guard case .shifts(_, _, let shifts) = draft.shiftsPlan(book).first else {
            Issue.record("the shifts are not sent")
            return
        }
        #expect(shifts.map(\.id) == ["sh-2", "sh-3", "sh-4", "sh-5", "far"])
    }

    @Test("an invited groomer can be booked at once")
    func invited() {
        var draft = InviteDraft(at: Fx.ready.locations[0], newId: Fx.ids())
        draft.name = " Kiara Vega "
        draft.email = "Kiara@Patitas.example"
        #expect(draft.isReady(Fx.ready))
        let plan = draft.plan(Fx.ready)
        #expect(plan.map(\.kind) == [.invite, .shifts, .performs, .invitation])
        guard case .invite(let member) = plan[0] else {
            Issue.record("the invitation is not first")
            return
        }
        #expect([member.name, member.email] == ["Kiara Vega", "kiara@patitas.example"])
        #expect(member.status == .invited)
        draft.roles = Roles(frontDesk: true)
        #expect(draft.plan(Fx.ready).map(\.kind) == [.invite, .invitation])
        let invited = Fx.member("id-1") {
            $0.status = .invited
            $0.invitationSentAt = Fixture.morning
        }
        #expect(draft.plan(Fx.changed(Fx.ready) { $0.members.append(invited) }) == [])
    }

    @Test("an email already on the team cannot be invited, and a removed one can")
    func taken() {
        var draft = InviteDraft(at: Fx.place, newId: Fx.ids())
        draft.name = "Kiara"
        draft.email = "m-2@patitas.example"
        #expect(!draft.isReady(Fx.changed(Fx.ready) { $0.members.append(Fx.member("m-2")) }))
        #expect(draft.isReady(Fx.changed(Fx.ready) { $0.members.append(Fx.member("m-2") { $0.status = .removed }) }))
        draft.roles = Roles()
        #expect(!draft.isReady(Fx.ready))
        draft.roles = Roles(groomer: true)
        draft.email = "kiara"
        #expect(!draft.isReady(Fx.ready))
    }

    @Test("the only owner who can sign in is kept")
    func lastOwner() {
        let owner = Fx.ready.members[0]
        let second = Fx.member("m-2") { $0.roles = Roles(owner: true) }
        #expect(SetupPlans.isLastOwner(owner, Fx.ready))
        #expect(SetupPlans.isLastOwner(owner, Fx.changed(Fx.ready) {
            $0.members.append(second)
            $0.members[1].status = .invited
        }))
        #expect(!SetupPlans.isLastOwner(owner, Fx.changed(Fx.ready) { $0.members.append(second) }))
    }

    @Test("an empty commission or limit clears it")
    func pay() {
        let kiara = Fx.member("m-2") {
            $0.commissionBps = 4000
            $0.maxPetsPerDay = 6
        }
        let book = Fx.changed(Fx.ready) { $0.members = [kiara] }
        var draft = PayDraft(kiara)
        #expect([draft.commission, draft.perDay, draft.atOnce] == ["40", "6", ""])
        draft.commission = ""
        draft.perDay = ""
        draft.atOnce = "2"
        #expect(draft.plan(book) == [.member(Fx.member("m-2") { $0.maxPetsAtOnce = 2 })])
        draft.commission = "120"
        #expect(!draft.isReady)
    }

    @Test("the last day off is never before the first")
    func daysOff() {
        var draft = TimeOffDraft("m-1", today: "2026-12-24", newId: Fx.ids())
        draft.start(on: "2026-12-28")
        #expect([draft.firstDay, draft.lastDay] == ["2026-12-28", "2026-12-28"])
        draft.lastDay = "2026-12-27"
        #expect(!draft.isReady)
    }
}

@Suite("The salon's details")
struct SalonFormTests {
    @Test("one location with the salon's name follows it")
    func follows() {
        var form = SalonForm(Fx.fresh, at: Fx.place)
        #expect(form.namesFollow)
        form.salonName = "Patitas Felices"
        form.phone = "787 555 0142"
        guard case .salon(let salon) = form.plan(Fx.fresh).first, case .location(let location) = form.plan(Fx.fresh).last else {
            Issue.record("the name is not sent to both")
            return
        }
        #expect([salon.name, location.name] == ["Patitas Felices", "Patitas Felices"])
        #expect(location.phone == "+17875550142")
        let kept = Fx.changed(Fx.fresh) { $0.locations[0].phone = "+17875550142" }
        let shown = SalonForm(kept, at: kept.locations[0])
        #expect(shown.phone == "(787) 555-0142")
        #expect(shown.plan(kept).isEmpty)
        let second = SetupLocation(id: "l-2", name: "Salón Patitas", timeZoneId: "America/Puerto_Rico", places: 8, version: 1)
        #expect(!SalonForm(Fx.changed(Fx.fresh) { $0.locations.append(second) }, at: Fx.place).namesFollow)
    }

    @Test("a salon keeps one way for clients to arrive")
    func oneWay() {
        var salon = Fx.fresh.salon
        salon.offersWindows = false
        #expect(salon.keepsAWayToArrive)
        salon.offersExactTimes = false
        #expect(!salon.keepsAWayToArrive)
    }
}
