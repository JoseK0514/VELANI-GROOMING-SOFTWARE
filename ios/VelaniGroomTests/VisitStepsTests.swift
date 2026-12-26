import Foundation
import Testing
@testable import VelaniGroom

/// A visit moved step by step, against a salon that follows the server's rules.
@Suite("Steps of a visit")
@MainActor
struct VisitStepsTests {
    private static let ana = VisitContact(id: "k-1", name: "Ana Rivera", phone: "+17875550123", isPrimary: true, mayPickUp: true)
    private static let luis = VisitContact(id: "k-2", name: "Luis Rivera", phone: nil, isPrimary: false, mayPickUp: true)
    private static let groom = BookedService(id: "s-1", name: TwoNames(en: "Full groom", es: "Grooming completo"), fromCents: 4500, toCents: 6000)
    private static let nails = BookedService(id: "s-2", name: TwoNames(en: "Nail trim", es: "Corte de uñas"), fromCents: 1000, toCents: 1000, isAddOn: true)
    private static let teeth = BookedService(id: "s-3", name: TwoNames(en: "Teeth brushing", es: "Cepillado de dientes"), fromCents: 1500, toCents: 1500, isAddOn: true)
    private static let bath = BookedService(id: "s-4", name: TwoNames(en: "Bath", es: "Baño"), fromCents: 3000, toCents: 3000)
    private static let offers = [groom, bath, teeth]
    private static let matting = Surcharge(id: "x-1", name: TwoNames(en: "Matting", es: "Nudos"), amountCents: 1500)
    private static let shedding = Surcharge(id: "x-2", name: TwoNames(en: "De-shedding", es: "Deslanado"), amountCents: 1000)

    private func detail(
        _ status: VisitStatus,
        accepted: Bool = false,
        missing: [DocumentKind] = [],
        contacts: [VisitContact] = [ana, luis]
    ) -> VisitDetail {
        var visit = Fixture.visit("a-1", status)
        visit.isPriceAccepted = accepted
        visit.steps = ScriptedSalon.steps(status)
        return VisitDetail(
            visit: visit,
            contacts: contacts,
            events: [],
            acceptedTotalCents: accepted ? 5500 : nil,
            missingAgreements: [],
            missingDocuments: missing,
            services: [Self.groom, Self.nails]
        )
    }

    private struct Setup {
        let model: VisitModel
        let salon: ScriptedSalon
        let clock: TestClock
        let seen: Seen
    }

    /// What Today was told.
    private final class Seen: @unchecked Sendable {
        var visits: [DayVisit] = []
    }

    private func setup(_ detail: VisitDetail, as membership: Membership = Fixture.salon) -> Setup {
        let salon = ScriptedSalon(
            locations: [Fixture.sanJuan], visits: [detail], surcharges: [Self.matting, Self.shedding], services: [Self.bath, Self.teeth]
        )
        let (session, _) = Fixture.session(
            ScriptedAccount(person: Fixture.person(salons: [membership])), salon: salon, desk: Desk(booking: Self.booking())
        )
        let clock = TestClock(Fixture.morning)
        let seen = Seen()
        let model = VisitModel(
            session: session,
            salon: membership,
            visitId: "a-1",
            detail: detail,
            now: { clock.now },
            onChange: { seen.visits.append($0) }
        )
        return Setup(model: model, salon: salon, clock: clock, seen: seen)
    }

    /// The salon also has a service without a price for a small pet, and it stopped offering nail trims.
    private static func booking() -> ScriptedBooking {
        func small(_ service: BookedService, isAddOn: Bool = false) -> BookableService {
            BookableService(
                id: service.id, name: service.name, isAddOn: isAddOn,
                prices: [.small: PriceRange(fromCents: service.fromCents, toCents: service.toCents)]
            )
        }
        return ScriptedBooking(BookingFixture.script {
            $0.rules.services = [
                small(groom), small(bath), small(teeth, isAddOn: true),
                BookableService(id: "s-9", name: groom.name, isAddOn: false, prices: [:]),
            ]
            $0.files = ["p-max": PetFile(usualGroomerId: nil, agreedCents: ["s-4": 2500])]
        })
    }

    private static let frontDesk = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-3", roles: Roles(frontDesk: true))
    private static let groomer = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-1", roles: Roles(groomer: true))

    // MARK: The whole way

    @Test("A visit goes from arriving to ready, and each step shows only after the salon confirms it")
    func wholeWay() async {
        let s = setup(detail(.scheduled))
        #expect(s.model.mainStep == .checkIn)

        #expect(await s.model.checkIn() == .saved)
        #expect(s.model.visit?.status == .checkedIn)
        #expect(s.model.visit?.statusSince == Fixture.morning)
        #expect(s.model.mainStep == .confirmPrice)

        var draft = PriceDraft(s.model.detail!)
        draft.list([Self.matting, Self.shedding])
        draft.raise("s-1")
        draft.toggle(Self.matting)
        #expect(await s.model.accept(draft.accepted(in: .es)) == .saved)
        #expect(s.model.visit?.isPriceAccepted == true)
        #expect(s.model.detail?.acceptedTotalCents == 7500)
        #expect(s.model.mainStep == .start)

        #expect(await s.model.start() == .saved)
        #expect(s.model.visit?.status == .inProgress)
        #expect(s.model.mainStep == .markReady)

        #expect(await s.model.markReady(.complete, reason: nil) == .saved)
        #expect(s.model.visit?.status == .ready)
        #expect(s.model.mainStep == nil)
        #expect(s.model.trouble == nil)

        // Today heard about every move, in order. The price reaches it twice: when it is saved, then with the balance.
        #expect(s.seen.visits.map(\.status) == [.checkedIn, .checkedIn, .checkedIn, .inProgress, .ready])
        #expect(s.seen.visits.map(\.dueCents) == [0, 0, 7500, 7500, 7500])
        #expect(s.salon.received.count == 4)
    }

    @Test("What was saved is said once, after the salon confirms it, and never for a step that failed")
    func done() async {
        let s = setup(detail(.scheduled))
        s.salon.loseAnswers(1)
        #expect(await s.model.checkIn() == .notSaved)
        #expect(s.model.done == nil)

        // The same try again. The salon confirms it now, so now it is said.
        #expect(await s.model.checkIn() == .saved)
        #expect(s.model.done == .checkingIn)
        s.model.settle()
        await s.model.load()
        #expect(s.model.done == nil)

        // Somebody else was first: the screen says so and confirms nothing.
        s.salon.set(detail(.inProgress))
        #expect(await s.model.undoCheckIn(reason: "Wrong pet") == .overtaken)
        #expect(s.model.done == nil)
    }

    // MARK: When the connection fails

    @Test("With no connection nothing changes on screen, and the step can be sent again")
    func offline() async {
        let s = setup(detail(.scheduled))
        s.salon.fail(.apply, with: .offline)

        #expect(await s.model.checkIn() == .notSaved)
        #expect(s.model.visit?.status == .scheduled)
        #expect(s.model.trouble == VisitModel.Trouble(work: .checkingIn, failure: .offline))
        #expect(s.model.trouble?.isOvertaken == false)
        #expect(s.model.mainStep == .checkIn)
        #expect(s.seen.visits.isEmpty)
        #expect(s.salon.received.isEmpty)

        s.salon.succeed(.apply)
        #expect(await s.model.checkIn() == .saved)
        #expect(s.model.visit?.status == .checkedIn)
        #expect(s.model.trouble == nil)
    }

    @Test("A pet whose appointment was moved to another day is not checked in, and the screen says which day it is for")
    func otherDay() async throws {
        let s = setup(detail(.scheduled))
        let friday = Fixture.morning.addingTimeInterval(24 * 3600)
        var moved = detail(.scheduled)
        moved.visit.dropOffFrom = friday
        moved.visit.dropOffTo = friday
        moved.visit.steps = ScriptedSalon.steps(.scheduled, isToday: false)
        s.salon.set(moved)

        #expect(await s.model.checkIn() == .overtaken)
        #expect(s.model.visit?.status == .scheduled)
        #expect(s.model.visit?.dropOffFrom == friday)
        #expect(s.model.mainStep == nil)
        let trouble = try #require(s.model.trouble)
        #expect(trouble.isOvertaken)
        let zone = Fixture.sanJuan.timeZone
        #expect(trouble.day == friday)
        #expect(trouble.notice(in: zone) == Notice(
            head: String(localized: "Not checked in."),
            detail: String(localized: "This appointment is for \(DayWords.dayInSentence(friday, in: zone)). Move it to today first.")
        ))
        s.model.take(detail(.scheduled))
        #expect(s.model.trouble == nil)
        #expect(s.model.mainStep == .checkIn)
    }

    @Test("A check-in that found no connection keeps its time, and goes through after midnight")
    func late() async {
        let s = setup(detail(.scheduled))
        let late = Fixture.morning.addingTimeInterval((14 * 60 + 50) * 60)
        s.clock.now = late
        s.salon.fail(.apply, with: .offline)
        #expect(await s.model.checkIn() == .notSaved)

        s.clock.now = Fixture.morning.addingTimeInterval((15 * 60 + 10) * 60)
        var waiting = detail(.scheduled)
        waiting.visit.steps = ScriptedSalon.steps(.scheduled, isToday: false)
        s.salon.set(waiting)
        await s.model.load()
        #expect(s.model.mainStep == .checkIn)

        s.salon.succeed(.apply)
        #expect(await s.model.checkIn() == .saved)
        #expect(s.model.visit?.status == .checkedIn)
        #expect(s.model.visit?.statusSince == late)
    }

    @Test("A step whose answer is lost is sent again as the same try, so the salon applies it once")
    func lostAnswer() async {
        let s = setup(detail(.scheduled))
        s.salon.loseAnswers(1)

        #expect(await s.model.checkIn() == .notSaved)
        // The salon has it. The phone does not know, so the screen still shows the visit as arriving.
        #expect(s.model.visit?.status == .scheduled)
        #expect(s.model.trouble?.failure == .noAnswer)

        s.clock.now = Fixture.morning.addingTimeInterval(90)
        #expect(await s.model.checkIn() == .saved)
        #expect(s.model.visit?.status == .checkedIn)

        let received = s.salon.received
        #expect(received.count == 2)
        #expect(received[0].attempt == received[1].attempt)
        // The check-in keeps the time of the first tap, not of the second.
        #expect(s.model.visit?.statusSince == Fixture.morning)
        #expect(s.model.detail?.events.count == 1)
    }

    @Test("A step that was saved without an answer stops being called unsaved once the visit is read again")
    func lostAnswerThenRead() async {
        let s = setup(detail(.scheduled))
        s.salon.loseAnswers(1)
        #expect(await s.model.checkIn() == .notSaved)
        #expect(s.model.trouble != nil)

        await s.model.load()
        #expect(s.model.visit?.status == .checkedIn)
        #expect(s.model.trouble == nil)
    }

    @Test("A different step after a failure is a new try")
    func newTry() async {
        let s = setup(detail(.inProgress, accepted: true))
        s.salon.fail(.apply, with: .offline)
        #expect(await s.model.markReady(.complete, reason: nil) == .notSaved)
        s.salon.succeed(.apply)
        s.salon.loseAnswers(1)
        #expect(await s.model.markReady(.partial, reason: "Se puso nerviosa") == .notSaved)
        #expect(await s.model.markReady(.partial, reason: "Se puso nerviosa") == .saved)

        let received = s.salon.received
        #expect(received.count == 2)
        #expect(received[0].attempt == received[1].attempt)
        #expect(received[0].what == .change(.markReady(outcome: .partial, reason: "Se puso nerviosa")))
    }

    @Test("A second tap while the first is on its way sends nothing")
    func repeatedTaps() async {
        let s = setup(detail(.scheduled))
        // The answer takes a moment, so the second tap falls while the first is on its way.
        s.salon.takes(.milliseconds(100))
        async let first = s.model.checkIn()
        async let second = s.model.checkIn()
        let outcomes = await [first, second]
        #expect(outcomes.contains(.saved))
        #expect(s.salon.received.count == 1)
        #expect(s.model.visit?.status == .checkedIn)
    }

    // MARK: When someone else got there first

    @Test("A step someone else already took is not sent twice: the screen shows where the visit stands")
    func overtaken() async {
        let s = setup(detail(.scheduled))
        // Another phone checked the pet in and started.
        s.salon.set(detail(.inProgress, accepted: true))

        #expect(await s.model.checkIn() == .overtaken)
        #expect(s.model.visit?.status == .inProgress)
        #expect(s.model.trouble?.isOvertaken == true)
        #expect(s.model.mainStep == .markReady)
    }

    @Test("A visit that is gone says so")
    func gone() async {
        let s = setup(detail(.scheduled))
        s.salon.fail(.apply, with: .notFound)
        #expect(await s.model.checkIn() == .overtaken)
        #expect(s.model.trouble?.failure == .notFound)
    }

    @Test("A session that ended signs the person out instead of reporting a failed step")
    func signedOut() async {
        let detail = detail(.scheduled)
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], visits: [detail])
        salon.fail(.apply, with: .signedOut)
        let (session, _) = Fixture.session(ScriptedAccount(person: Fixture.person(salons: [Fixture.salon])), salon: salon)
        let model = VisitModel(session: session, salon: Fixture.salon, visitId: "a-1", detail: detail)
        #expect(await model.checkIn() == .notSaved)
        #expect(model.trouble == nil)
        #expect(session.phase == .signedOut)
    }

    // MARK: What the screen offers

    @Test("Grooming cannot start while something required is missing, except by an owner who says why")
    func missing() async {
        let blocked = detail(.checkedIn, accepted: true, missing: [.vaccinationRecord])
        #expect(setup(blocked, as: Self.frontDesk).model.mainStep == nil)
        #expect(setup(blocked, as: Self.groomer).model.mainStep == nil)

        let s = setup(blocked)
        #expect(s.model.mainStep == .startAnyway)
        #expect(await s.model.start(exceptionReason: "La dueña trae el certificado mañana") == .saved)
        #expect(s.salon.received.last?.what == .change(.start(exceptionReason: "La dueña trae el certificado mañana")))
    }

    @Test("The phone offers only the steps the server lists")
    func onlyListedSteps() {
        var visit = detail(.scheduled)
        visit.visit.steps = []
        #expect(setup(visit).model.mainStep == nil)

        var grooming = detail(.inProgress, accepted: true)
        grooming.visit.steps = [.markReady]
        let model = setup(grooming).model
        #expect(model.mainStep == .markReady)
        #expect(model.canChangePrice == false)
    }

    @Test("Owners and front desk can undo a check-in, a groomer cannot")
    func undo() async {
        let checkedIn = detail(.checkedIn)
        #expect(setup(checkedIn).model.canUndoCheckIn)
        #expect(setup(checkedIn, as: Self.frontDesk).model.canUndoCheckIn)
        #expect(setup(checkedIn, as: Self.groomer).model.canUndoCheckIn == false)
        #expect(setup(detail(.inProgress, accepted: true)).model.canUndoCheckIn == false)

        let s = setup(checkedIn)
        #expect(await s.model.undoCheckIn(reason: UndoReason.wrongPet.text) == .saved)
        #expect(s.model.visit?.status == .scheduled)
        #expect(s.model.detail?.events.last?.correctionReason == UndoReason.wrongPet.text)
        #expect(s.model.mainStep == .checkIn)
    }

    @Test("The price can be agreed again while the pet is in the salon")
    func changePrice() async {
        let s = setup(detail(.inProgress, accepted: true))
        #expect(s.model.canChangePrice)
        var draft = PriceDraft(s.model.detail!)
        draft.list([Self.matting])
        draft.toggle(Self.matting)
        #expect(await s.model.accept(draft.accepted(in: .en)) == .saved)
        #expect(s.model.detail?.acceptedTotalCents == 7000)
        #expect(s.model.visit?.status == .inProgress)
    }

    @Test("A price that was not saved leaves the visit without an accepted price")
    func priceNotSaved() async {
        let s = setup(detail(.checkedIn))
        s.salon.fail(.accept, with: .offline)
        #expect(await s.model.accept(PriceDraft(s.model.detail!).accepted(in: .es)) == .notSaved)
        #expect(s.model.visit?.isPriceAccepted == false)
        #expect(s.model.detail?.acceptedTotalCents == nil)
        #expect(s.model.trouble?.work == .savingPrice)
        #expect(s.model.mainStep == .confirmPrice)
    }

    @Test("The extra charges are read once, and a failure leaves the price usable without them")
    func surcharges() async {
        let s = setup(detail(.checkedIn))
        s.salon.fail(.surcharges, with: .offline)
        await s.model.loadSurcharges()
        #expect(s.model.surcharges == nil)
        #expect(s.model.surchargesFailure == .offline)

        s.salon.succeed(.surcharges)
        await s.model.loadSurcharges()
        #expect(s.model.surcharges == [Self.matting, Self.shedding])
        #expect(s.model.surchargesFailure == nil)
        await s.model.loadSurcharges()
        #expect(s.salon.calls.filter { $0 == .surcharges }.count == 2)
    }

    // MARK: The price

    @Test("The price starts at what was booked and moves only inside the quoted range")
    func draft() {
        var draft = PriceDraft(detail(.checkedIn))
        #expect(draft.totalCents == 5500)
        #expect(draft.services.map(\.isRange) == [true, false])
        #expect(draft.canLower("s-1") == false)
        #expect(draft.canRaise("s-2") == false)

        draft.lower("s-1")
        #expect(draft.totalCents == 5500)
        for _ in 0..<5 { draft.raise("s-1") }
        #expect(draft.services[0].cents == 6000)
        #expect(draft.canRaise("s-1") == false)
        draft.raise("s-2")
        #expect(draft.services[1].cents == 1000)
        draft.lower("s-1")
        #expect(draft.totalCents == 6500)
    }

    @Test("A range that does not divide by five dollars still reaches both of its ends")
    func oddRange() {
        var detail = detail(.checkedIn)
        detail.services = [BookedService(id: "s-9", name: TwoNames(en: "Bath", es: "Baño"), fromCents: 4200, toCents: 5800)]
        var draft = PriceDraft(detail)
        var seen = [draft.totalCents]
        while draft.canRaise("s-9") {
            draft.raise("s-9")
            seen.append(draft.totalCents)
        }
        #expect(seen == [4200, 4700, 5200, 5700, 5800])
        while draft.canLower("s-9") { draft.lower("s-9") }
        #expect(draft.totalCents == 4200)
    }

    @Test("Extras cost what the price list says and go to the server after the services")
    func extras() {
        var draft = PriceDraft(detail(.checkedIn))
        draft.list([Self.matting, Self.shedding])
        draft.toggle(Self.shedding)
        draft.toggle(Self.matting)
        #expect(draft.totalCents == 8000)
        draft.toggle(Self.shedding)
        #expect(draft.includes(Self.shedding) == false)
        #expect(draft.totalCents == 7000)

        draft.acceptedBy = draft.people[1]
        draft.method = .phone
        #expect(draft.accepted(in: .es) == AcceptedPrice(
            lines: [.service(id: "s-1", cents: 4500), .service(id: "s-2", cents: 1000), .surcharge(id: "x-1", cents: 1500, reason: "Nudos")],
            contactId: "k-2",
            acceptedBy: "Luis Rivera",
            method: .phone
        ))
    }

    @Test("A price agreed again starts from the one the client accepted, extras included")
    func agreedAgain() async {
        let s = setup(detail(.checkedIn))
        var first = PriceDraft(s.model.detail!)
        first.list([Self.matting, Self.shedding])
        first.raise("s-1")
        first.raise("s-1")
        first.toggle(Self.matting)
        #expect(await s.model.accept(first.accepted(in: .es)) == .saved)

        // The extra charges are not read yet, so the ones accepted stand on their own.
        var again = PriceDraft(s.model.detail!)
        #expect(again.totalCents == 8000)
        again.list([Self.matting, Self.shedding])
        #expect(again.includes(Self.matting))
        #expect(again.totalCents == 8000)
        again.toggle(Self.shedding)
        #expect(await s.model.accept(again.accepted(in: .es)) == .saved)
        #expect(s.model.detail?.acceptedTotalCents == 9000)
        #expect(s.model.detail?.acceptedLines == [
            .service(id: "s-1", cents: 5500), .service(id: "s-2", cents: 1000),
            .surcharge(id: "x-1", cents: 1500, reason: "Nudos"), .surcharge(id: "x-2", cents: 1000, reason: "Deslanado"),
        ])
    }

    @Test("Services join and leave the price, and the visit follows once the client accepts")
    func services() async {
        let s = setup(detail(.checkedIn))
        await s.model.loadOffers()
        var draft = PriceDraft(s.model.detail!)
        draft.offer(s.model.offers ?? [])
        // The salon's order, with the nail trim it stopped offering first because it is on the visit.
        #expect(draft.offers?.map(\.id) == ["s-2", "s-1", "s-4", "s-3"])
        // A price agreed for this pet stands in for the price of its size.
        #expect(draft.offers?.first { $0.id == "s-4" }?.fromCents == 2500)
        draft.raise("s-1")
        draft.toggleService("s-3")
        #expect(draft.totalCents == 7500)
        // A service that comes back has the price it had.
        draft.toggleService("s-1")
        draft.toggleService("s-1")
        #expect(draft.services.first { $0.id == "s-1" }?.cents == 4500)
        draft.toggleService("s-2")
        #expect(await s.model.accept(draft.accepted(in: .en)) == .saved)
        #expect(s.model.detail?.services.map(\.id) == ["s-1", "s-3"])
        #expect(s.model.visit?.services.map(\.en) == ["Full groom", "Teeth brushing"])
    }

    @Test("The last service stays, and only an owner swaps a main service for a cheaper one")
    func needsOwner() {
        func offered(_ services: [BookedService]) -> PriceDraft {
            var detail = detail(.checkedIn)
            detail.services = services
            var draft = PriceDraft(detail)
            draft.offer(Self.offers)
            return draft
        }
        var draft = offered([Self.groom])
        draft.toggleService("s-1")
        #expect(draft.has("s-1"))
        draft.toggleService("s-4")
        draft.toggleService("s-1")
        #expect(draft.needsOwner)
        draft.toggleService("s-3")
        // Together they cost what was quoted. An add-on does not make up for a cheaper main service.
        #expect(draft.totalCents == 4500)
        #expect(draft.needsOwner)
        var addOn = offered([Self.groom, Self.teeth])
        addOn.toggleService("s-3")
        #expect(!addOn.needsOwner)
        // The nail trim is on the visit, and the salon stopped offering it since.
        var gone = offered([Self.groom, Self.nails])
        gone.toggleService("s-2")
        #expect(!gone.needsOwner)
    }

    @Test("Only an owner takes away from the price the client accepted")
    func takingAway() {
        func agreed() -> PriceDraft {
            var detail = detail(.inProgress)
            detail.services = [Self.groom]
            detail.acceptedTotalCents = 7000
            detail.acceptedLines = [
                .service(id: "s-1", cents: 5500),
                .surcharge(id: Self.matting.id, cents: 1500, reason: "Matting"),
            ]
            var draft = PriceDraft(detail)
            draft.offer(Self.offers)
            // The salon stopped using this charge. What was accepted stands.
            draft.list([])
            return draft
        }
        var draft = agreed()
        #expect(draft.surcharges.map(\.amountCents) == [1500])
        #expect(draft.totalCents == 7000)
        #expect(!draft.needsOwner)
        draft.raise("s-1")
        #expect(!draft.needsOwner)
        draft.lower("s-1")
        draft.lower("s-1")
        #expect(draft.needsOwner)
        // Another main service does not make up for one that costs less.
        draft.toggleService("s-4")
        #expect(draft.needsOwner)
        var without = agreed()
        without.toggle(without.surcharges[0])
        #expect(without.needsOwner)
    }

    @Test("A discount in dollars or percent shows the new total and needs a reason")
    func discounts() {
        var draft = PriceDraft(detail(.checkedIn))
        draft.list([Self.matting])
        draft.toggle(Self.matting)
        draft.discount = .init(way: .dollars, amount: "", reason: "Tenth visit")
        #expect(draft.discountProblem == .nothing)
        #expect(draft.totalCents == 7000)
        draft.discount?.amount = "7.50"
        #expect(draft.discountProblem == nil)
        #expect(draft.totalCents == 6250)
        draft.discount = .init(way: .percent, amount: "12.5", reason: " ")
        #expect(draft.discountCents == 875)
        #expect(draft.discountProblem == .noReason)
        draft.discount = .init(way: .percent, amount: "101", reason: "Too kind")
        #expect(draft.discountProblem == .tooMuch)
        #expect(draft.totalCents == 7000)
        #expect(draft.discountText?.contains(DayWords.money(7000)) == true)
        draft.discount?.amount = "ten"
        #expect(draft.discountProblem == .notANumber)
        draft.discount = .init(way: .percent, amount: "10", reason: " Tenth visit ")
        #expect(draft.accepted(in: .en).lines.last == .discount(cents: -700, reason: "Tenth visit"))
    }

    @Test("A discount stays when the price is agreed again")
    func keepsDiscount() async {
        let s = setup(detail(.checkedIn))
        var first = PriceDraft(s.model.detail!)
        first.discount = .init(way: .percent, amount: "10", reason: "Tenth visit")
        #expect(await s.model.accept(first.accepted(in: .en)) == .saved)
        var again = PriceDraft(s.model.detail!)
        again.list([Self.matting])
        #expect(again.discount == .init(way: .dollars, amount: "5.50", reason: "Tenth visit"))
        again.toggle(Self.matting)
        #expect(again.totalCents == 6450)
    }

    @Test("Once the pet is ready the price only goes down, on the lines the client accepted")
    func lowers() async {
        let s = setup(detail(.checkedIn))
        var first = PriceDraft(s.model.detail!)
        first.list([Self.matting])
        first.toggle(Self.matting)
        #expect(await s.model.accept(first.accepted(in: .en)) == .saved)
        #expect(await s.model.start() == .saved)
        #expect(await s.model.markReady(.complete, reason: nil) == .saved)
        #expect(s.model.canLowerPrice)
        #expect(!s.model.canChangePrice)
        // The salon's list costs more today. What was accepted stands.
        var draft = PriceDraft(s.model.detail!)
        draft.list([Surcharge(id: "x-1", name: Self.matting.name, amountCents: 9900)])
        #expect(draft.onlyLowers)
        #expect(draft.discountProblem == .nothing)
        draft.discount = .init(way: .dollars, amount: "10", reason: "Waited too long")
        #expect(draft.totalCents == 6000)
        #expect(await s.model.accept(draft.accepted(in: .en)) == .saved)
        #expect(s.model.done == .loweringPrice)
        #expect(s.model.detail?.acceptedTotalCents == 6000)
        var higher = PriceDraft(s.model.detail!)
        higher.discount?.amount = "5"
        #expect(higher.discountProblem == .notLower)
        #expect(higher.discountText?.contains(DayWords.money(6000)) == true)
    }

    @Test("A ready pet goes back to grooming with a reason")
    func returns() async {
        let s = setup(detail(.ready, accepted: true))
        #expect(s.model.canReturnToGrooming)
        #expect(await s.model.returnToGrooming(reason: "Needs more work") == .saved)
        #expect(s.model.visit?.status == .inProgress)
        #expect(s.model.detail?.events.last?.from == .ready)
        #expect(s.model.detail?.events.last?.correctionReason == "Needs more work")
        #expect(s.model.mainStep == .markReady)
        // Neither step is offered to someone the server does not offer it to.
        var quiet = detail(.ready)
        quiet.visit.steps = []
        let other = setup(quiet)
        #expect([other.model.canReturnToGrooming, other.model.canLowerPrice] == [false, false])
    }

    @Test("A read that left before a step does not take the step back on the screen")
    func lateRead() async {
        let s = setup(detail(.scheduled))
        s.salon.holdVisit()
        let opening = Task { await s.model.load() }
        while !s.salon.calls.contains(.visit) { await Task.yield() }
        #expect(await s.model.checkIn() == .saved)
        s.salon.releaseVisit()
        await opening.value
        #expect(s.model.visit?.status == .checkedIn)
        #expect(s.seen.visits.last?.status == .checkedIn)
    }

    @Test("A read that left before a price was accepted hides neither the price nor what it leaves to pay")
    func lateReadOfPrice() async {
        let s = setup(detail(.checkedIn))
        s.salon.holdVisit()
        let opening = Task { await s.model.load() }
        while !s.salon.calls.contains(.visit) { await Task.yield() }
        let price = PriceDraft(s.model.detail!).accepted(in: .es)
        let saving = Task { await s.model.accept(price) }
        while !s.salon.calls.contains(.accept) { await Task.yield() }
        s.salon.releaseVisit()
        await opening.value
        #expect(await saving.value == .saved)
        #expect(s.model.visit?.isPriceAccepted == true)
        #expect(s.model.visit?.dueCents == 5500)
    }

    @Test("The main contact is the one who accepts unless staff pick someone else, and a household with no contact uses the client's name")
    func whoAccepts() {
        #expect(PriceDraft(detail(.checkedIn, contacts: [Self.luis, Self.ana])).acceptedBy.name == "Ana Rivera")
        #expect(PriceDraft(detail(.checkedIn, contacts: [Self.luis])).acceptedBy.contactId == "k-2")
        let alone = PriceDraft(detail(.checkedIn, contacts: []))
        #expect(alone.people == [PriceDraft.Accepter(contactId: nil, name: "Ana Rivera")])
        #expect(alone.accepted(in: .en).contactId == nil)
    }

    // MARK: The words

    @Test("A failed step says what did not happen and why")
    func words() {
        let zone = Fixture.sanJuan.timeZone
        let offline = VisitModel.Trouble(work: .checkingIn, failure: .offline).notice(in: zone)
        #expect(offline.head == "Not checked in.")
        #expect(offline.detail == "The phone has no connection.")

        let refused = VisitModel.Trouble(work: .starting, failure: .refused(.documentMissing)).notice(in: zone)
        #expect(refused.head == "Not started.")
        #expect(refused.detail == "A required document is missing.")

        let moved = VisitModel.Trouble(
            work: .checkingIn,
            failure: .moved(StatusConflict(status: .checkedIn, byName: "Kiara Vega", at: Fixture.morning.addingTimeInterval(720)))
        )
        #expect(moved.isOvertaken)
        #expect(moved.notice(in: zone).head == "Already changed.")
        #expect(moved.notice(in: zone).detail.hasPrefix("Kiara Vega changed this visit at "))

        let unnamed = VisitModel.Trouble(work: .checkingIn, failure: .moved(StatusConflict(status: .checkedIn, byName: nil, at: nil)))
        #expect(unnamed.notice(in: zone).detail.hasPrefix("Someone else changed this visit first."))
    }
}
