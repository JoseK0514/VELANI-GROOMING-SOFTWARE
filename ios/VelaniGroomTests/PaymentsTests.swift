import Foundation
import Testing
@testable import VelaniGroom

/// Money on a visit and handing the pet over, against a salon that follows the server's rules.
@MainActor
private enum Pay {
    static let ana = VisitContact(id: "k-1", name: "Ana Rivera", phone: nil, isPrimary: true, mayPickUp: true)
    static let luis = VisitContact(id: "k-2", name: "Luis Rivera", phone: nil, isPrimary: false, mayPickUp: false)
    static let staff = [Fixture.kiara, Fixture.sonia, Fixture.deskOnly]
    static let frontDesk = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-3", roles: Roles(frontDesk: true))
    static let utc = TimeZone(identifier: "UTC")!
    static let sanJuan = TimeZone(identifier: "America/Puerto_Rico")!

    static func after(_ minutes: Int) -> Date { Fixture.morning.addingTimeInterval(Double(minutes) * 60) }

    static func line(_ id: String, _ kind: PaymentKind, _ cents: Int, tipForId: String? = nil, answersId: String? = nil) -> MoneyEntry {
        MoneyEntry(id: id, kind: kind, cents: cents, method: .cash, reference: nil, tipForId: tipForId, answersId: answersId, byId: "m-3", at: after(10))
    }

    static func money(_ entries: [MoneyEntry]) -> VisitMoney {
        VisitMoney(entries: entries, balance: Balance(charge: 5500, entries: entries))
    }

    static func detail(_ status: VisitStatus = .ready, _ entries: [MoneyEntry] = []) -> VisitDetail {
        let money = money(entries)
        var visit = Fixture.visit("a-1", status, dueCents: money.balance.dueCents)
        visit.isPriceAccepted = true
        visit.steps = ScriptedSalon.steps(status)
        return VisitDetail(
            visit: visit,
            contacts: [ana, luis],
            events: [],
            acceptedTotalCents: 5500,
            missingAgreements: [],
            missingDocuments: [],
            money: money
        )
    }

    /// What Today was told.
    final class Seen: @unchecked Sendable {
        var visits: [DayVisit] = []
    }

    struct Setup {
        let visit: VisitModel
        let model: PaymentsModel
        let api: ScriptedPayments
        let salon: ScriptedSalon
        let session: Session
        let seen: Seen

        /// Opens the pickup and fills it in: paid in full with cash, and Ana takes the pet.
        @MainActor
        func openPickup(_ fill: (inout PaymentDraft) -> Void = { _ in }) {
            model.open(.pickUp, staff: Pay.staff)
            model.change { draft in
                draft.choice = draft.dueCents > 0 ? .paid(.cash) : nil
                draft.taker = .contact("k-1")
                fill(&draft)
            }
        }

        /// The kinds that were sent, in order.
        var kinds: [String] {
            api.received.map { one in
                switch one.what {
                case .entry(let entry): "\(entry.kind)"
                case .release: "handOver"
                }
            }
        }

        @MainActor var entries: [String] { model.money.entries.map { "\($0.kind) \($0.cents)" } }
        @MainActor var states: [PaymentsModel.PlannedPart.State]? { model.stuck?.parts.map(\.state) }

        @MainActor
        func notice(in zone: TimeZone = Pay.utc) -> Notice? {
            model.trouble?.notice(dueCents: model.dueCents, pet: "Max", in: zone)
        }
    }

    static func setup(_ start: VisitDetail = detail(), as membership: Membership = Fixture.salon) -> Setup {
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], staff: staff, visits: [start])
        let api = ScriptedPayments(salon, me: membership.memberId, isOwner: membership.roles.owner)
        let person = Fixture.person(salons: [membership])
        let session = Session(
            account: ScriptedAccount(person: person),
            salon: salon,
            desk: Desk(payments: api),
            tokens: MemoryTokenStore(token: "stored-token"),
            defaults: Fixture.defaults(),
            phase: .signedIn(person)
        )
        let seen = Seen()
        let now = after(200)
        let visit = VisitModel(
            session: session,
            salon: membership,
            visitId: "a-1",
            detail: start,
            now: { now },
            onChange: { seen.visits.append($0) }
        )
        return Setup(visit: visit, model: visit.payments, api: api, salon: salon, session: session, seen: seen)
    }
}

@Suite("A price that went down after it was paid")
@MainActor
struct GiveBackTests {
    @Test("The owner is offered the difference, from the last payment that can return it")
    func givesBack() async {
        let paid = [Pay.line("e-1", .payment, 3000), Pay.line("e-2", .payment, 2500)]
        var lowered = Pay.detail(.ready, paid)
        lowered.acceptedTotalCents = 4000
        lowered.money = VisitMoney(entries: paid, balance: Balance(charge: 4000, entries: paid))
        let s = Pay.setup(lowered)
        #expect(s.model.giveBackCents == 1500)
        #expect(s.model.giveBackFrom?.id == "e-2")
        s.model.open(.refund("e-2"), staff: Pay.staff)
        #expect(s.model.refund?.amount == "15.00")
        #expect(await s.model.giveRefund() == .saved)
        #expect(s.model.giveBackCents == 0)
        // Everybody sees what is to give back. Only an owner returns it.
        let desk = Pay.setup(lowered, as: Pay.frontDesk)
        #expect(desk.model.giveBackCents == 1500)
        #expect(desk.model.giveBackFrom == nil)
        #expect(Pay.setup(Pay.detail(.ready, paid)).model.giveBackCents == 0)
    }
}

@Suite("Amounts and references")
@MainActor
struct PaymentAmountTests {
    @Test("An amount is read the way people write it")
    func amounts() {
        #expect(["55", "55.5", "$1,234.56", " 12,50 ", "1,250", ".75", ""].map { MoneyText.cents($0) } == [5500, 5550, 123_456, 1250, 125_000, 75, 0])
        for text in ["abc", "5.555", "-5", "1.2.3", ".", "12345678"] {
            #expect(MoneyText.cents(text) == nil, "\(text)")
        }
        #expect([5500, 5, 123_456].map { MoneyText.amount($0) } == ["55.00", "0.05", "1234.56"])
    }

    @Test("A reference that looks like a card number is refused")
    func cardNumber() {
        for text in ["4111111111111111", "4111 1111 1111 1111", "3782-822463-10005", "Visa 4222222222222", "4111.1111.1111.1111"] {
            #expect(MoneyText.looksLikeCard(text), "\(text)")
        }
        for text in ["", "1234", "Visa 1111", "787-555-0142", "ATH 20261224-0915", "123456789012"] {
            #expect(!MoneyText.looksLikeCard(text), "\(text)")
        }
        var draft = PaymentDraft(Pay.detail(), staff: Pay.staff, handsOver: false)
        draft.choice = .paid(.card)
        draft.reference = "4111 1111 1111 1111"
        #expect(draft.need == .reference)
        draft.reference = "1111"
        #expect(draft.need == nil)
        #expect(draft.payment == NewEntry(kind: .payment, cents: 5500, method: .card, reference: "1111"))
    }
}

@Suite("The pickup screen")
@MainActor
struct PickupScreenTests {
    @Test("It starts with all that is owed, the pet's groomer for the tip, and nobody chosen")
    func start() {
        let draft = PaymentDraft(Pay.detail(.ready, [Pay.line("p-1", .deposit, 2000)]), staff: Pay.staff, handsOver: true)
        #expect(draft.chargeCents == 5500)
        #expect(draft.dueCents == 3500)
        #expect(draft.counted.map(\.id) == ["p-1"])
        #expect(draft.amount == "35.00")
        #expect(draft.tipFor == "m-1")
        #expect(draft.takers.map(\.name) == ["Ana Rivera"])
        #expect(draft.taker == nil)
        #expect(draft.need == .method)
        #expect(draft.needText(.method) == "Choose how they paid.")
    }

    @Test("Each answer is asked for in turn")
    func needs() {
        var draft = PaymentDraft(Pay.detail(), staff: Pay.staff, handsOver: true)
        draft.choice = .paid(.cash)
        draft.amount = "60"
        #expect(draft.amountProblem == .moreThanOwed)
        #expect(
            draft.amountProblem?.note(most: draft.dueCents, pet: draft.petName)
                == "Max's visit owes $55.00. Add anything extra as a tip."
        )
        draft.amount = "0"
        #expect(draft.amountProblem == .nothing)
        draft.amount = "55"
        #expect(draft.need == .taker)
        draft.tip = "x"
        #expect(draft.need == .tip)
        draft.tip = "5"
        draft.tipFor = nil
        #expect(draft.need == .tipFor)
        draft.tipFor = "m-2"
        draft.taker = .someoneElse
        #expect(draft.need == .takerName)
        draft.takerName = "Marta Cruz"
        #expect(draft.need == .authorizedBy)
        draft.authorizedBy = "  "
        #expect(draft.need == .authorizedBy)
        draft.authorizedBy = "Ana Rivera"
        #expect(draft.need == nil)
        #expect(draft.release == NewRelease(name: "Marta Cruz", authorizedBy: "Ana Rivera"))
        #expect(draft.tipEntry == NewEntry(kind: .tip, cents: 500, method: .cash, tipForId: "m-2"))
    }

    @Test("What is missing is said only after the button was pressed, and nothing is sent")
    func missing() async {
        let s = Pay.setup()
        s.model.open(.pickUp, staff: Pay.staff)
        #expect(s.model.draft?.missing == nil)
        #expect(await s.model.finish() == .notSaved)
        #expect(s.api.received.isEmpty)
        #expect(s.model.trouble == nil)
        #expect(s.model.draft?.missing == .method)
        s.model.change { $0.choice = .paid(.cash) }
        #expect(s.model.draft?.missing == .taker)
        s.model.change { $0.taker = .contact("k-1") }
        #expect(s.model.draft?.missing == nil)
        #expect(await s.model.finish() == .saved)
    }

    @Test("A pet can leave with money owed, and the button says how much")
    func owed() {
        var draft = PaymentDraft(Pay.detail(), staff: Pay.staff, handsOver: true)
        draft.taker = .contact("k-1")
        draft.choice = .paid(.cash)
        #expect(draft.finishTitle == "Hand over Max")
        draft.amount = "30"
        #expect(draft.leftCents == 2500)
        #expect(draft.finishTitle == "Hand over with $25.00 owed")
        draft.choice = .later
        #expect(draft.payment == nil)
        #expect(draft.finishTitle == "Hand over with $55.00 owed")
        #expect(draft.need == nil)
    }

    @Test("A tip with no payment beside it asks how it was paid")
    func tipAlone() {
        var draft = PaymentDraft(Pay.detail(.ready, [Pay.line("p-1", .payment, 5500)]), staff: Pay.staff, handsOver: true)
        draft.taker = .contact("k-1")
        #expect(draft.need == nil)
        draft.tip = "8"
        #expect(draft.need == .tipMethod)
        draft.tipMethod = .athMovil
        #expect(draft.tipEntry?.method == .athMovil)
    }

    @Test("A tip is not offered to a groomer who left the salon")
    func groomerLeft() {
        #expect(PaymentDraft(Pay.detail(), staff: [Fixture.sonia], handsOver: true).tipFor == nil)
    }
}

@Suite("Finishing a pickup")
@MainActor
struct FinishingPickupTests {
    @Test("The payment, the tip and the pet go in that order, and Today hears of each")
    func inOrder() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        #expect(await s.model.finish() == .saved)
        #expect(s.kinds == ["payment", "tip", "handOver"])
        #expect(s.visit.visit?.status == .completed)
        #expect(s.visit.visit?.dueCents == 0)
        #expect(s.model.money.release == Release(name: "Ana Rivera", authorizedBy: nil))
        #expect(s.model.money.balance.tipCents == 800)
        #expect(s.seen.visits.map(\.status) == [.ready, .completed])
        #expect(s.seen.visits.map(\.dueCents) == [0, 0])
        #expect(s.model.sheet == nil)
        #expect(s.model.step == nil)
        #expect(s.model.done?.notice(pet: "Max") == Notice(
            head: "Max handed over.",
            detail: "Payment of $55.00 saved. Tip of $8.00 saved. Nothing is owed."
        ))
    }

    @Test("Nothing is said to be saved while the server has not answered")
    func waiting() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.hold()
        let pending = Task { await s.model.finish() }
        while s.api.received.isEmpty { await Task.yield() }
        #expect(s.model.working == .payment)
        #expect(s.model.done == nil)
        #expect(s.model.money.entries.isEmpty)
        // A second press changes nothing.
        #expect(await s.model.finish() == .notSaved)
        s.api.letGo()
        #expect(await pending.value == .saved)
        #expect(s.kinds == ["payment", "handOver"])
    }

    @Test("The line over the button says what is missing before anyone presses, then what it will save")
    func readyLine() {
        let s = Pay.setup()
        s.model.open(.pickUp, staff: Pay.staff)
        var draft = s.model.draft!
        draft.choice = nil
        draft.taker = nil
        #expect(draft.readyLine == "Choose how they paid and who takes Max.")
        // Once it was pressed the field itself asks, so nothing is said twice.
        draft.asks = 1
        #expect(draft.missing == .method)
        #expect(draft.readyLine == nil)
        draft.asks = 0
        draft.choice = .paid(.cash)
        #expect(draft.readyLine == "Choose who takes Max.")
        draft.taker = .someoneElse
        #expect(draft.readyLine == "Write who takes Max.")
        draft.takerName = "Marta Cruz"
        draft.authorizedBy = "Ana Rivera"
        #expect(draft.readyLine == "Collect $55.00. Marta Cruz takes Max.")
        draft.choice = .later
        #expect(draft.readyLine == "Marta Cruz takes Max.")
    }

    @Test("Money that was saved is never sent again when the hand-over fails")
    func handOverFails() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.handOver, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        #expect(s.states == [.saved, .notConfirmed])
        #expect(s.entries == ["payment 5500"])
        #expect(s.seen.visits.last?.dueCents == 0)
        #expect(s.notice() == Notice(
            head: "Payment saved. Pickup not confirmed.",
            detail: "The server did not answer. Trying again sends only the pickup. Nothing is recorded twice."
        ))
        #expect(s.model.stuck?.retryTitle == "Retry pickup")
        #expect(s.model.stuck?.editTitle == "Edit pickup details")

        s.api.succeed()
        #expect(await s.model.retry() == .saved)
        #expect(s.kinds == ["payment", "handOver", "handOver"])
        let tries = s.api.received.map(\.attempt)
        #expect(tries[2] == tries[1])
        #expect(s.entries == ["payment 5500"])
        #expect(s.visit.visit?.status == .completed)
    }

    @Test("A payment that is saved stays when the tip fails, and the rest is finished later")
    func tipFails() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        s.api.failTips(with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        #expect(s.states == [.saved, .notConfirmed, .waiting])
        #expect(s.notice() == Notice(
            head: "Payment saved. Tip not confirmed.",
            detail: "The server did not answer. Trying again sends only what is not saved yet. Nothing is recorded twice."
        ))
        #expect(s.model.stuck?.retryTitle == "Try again")
        #expect(s.model.stuck?.editTitle == "Change what is not saved")
        #expect(s.visit.visit?.status == .ready)
        s.api.succeed()
        #expect(await s.model.retry() == .saved)
        #expect(s.entries == ["payment 5500", "tip 800"])
        #expect(s.visit.visit?.status == .completed)
    }

    @Test("A payment whose answer was lost is found on the visit and not recorded twice")
    func lostPayment() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.loseAnswer(.record)
        #expect(await s.model.finish() == .notSaved)
        #expect(s.model.trouble?.isUnconfirmed == true)
        #expect(s.notice() == Notice(
            head: "Payment not confirmed.",
            detail: "The server did not answer. Trying again cannot save it twice."
        ))
        #expect(await s.model.retry() == .saved)
        #expect(s.kinds == ["payment", "handOver"])
        #expect(s.entries == ["payment 5500"])
    }

    @Test("A hand-over whose answer was lost is found on the visit")
    func lostHandOver() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.loseAnswer(.handOver)
        #expect(await s.model.finish() == .notSaved)
        await s.model.close()
        #expect(s.visit.visit?.status == .completed)
        #expect(s.model.stuck == nil)
        #expect(s.model.done?.parts.map(\.kind) == [.payment, .handOver])
    }

    @Test("Going back to the answers never offers saved money again")
    func backToAnswers() async {
        let s = Pay.setup()
        s.openPickup {
            $0.amount = "30"
            $0.tip = "8"
        }
        s.api.fail(.handOver, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        await s.model.edit()
        #expect(s.model.stuck == nil)
        let draft = s.model.draft
        #expect(draft?.dueCents == 2500)
        #expect(draft?.choice == .later)
        #expect(draft?.payment == nil)
        #expect(draft?.tipEntry == nil)
        #expect(draft?.release?.name == "Ana Rivera")
        s.api.succeed()
        #expect(await s.model.finish() == .saved)
        #expect(s.entries == ["payment 3000", "tip 800"])
    }

    // MARK: A pickup that was not finished

    /// The app is closed and the same visit opened again on this phone.
    private func reopened(_ s: Pay.Setup) -> VisitModel {
        VisitModel(session: s.session, salon: Fixture.salon, visitId: "a-1", now: { Pay.after(200) })
    }

    private func notice(_ visit: VisitModel) -> Notice? {
        visit.payments.trouble?.notice(dueCents: 0, pet: "Max", in: Pay.utc)
    }

    @Test("The payment that was saved is known after the app was closed, and only the pet is handed over")
    func afterClosing() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.handOver, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        s.api.succeed()

        let visit = reopened(s)
        #expect(visit.payments.stuck?.parts.map(\.state) == [.saved, .notConfirmed])
        #expect(notice(visit)?.head == "Payment saved. Pickup not confirmed.")
        await visit.load()
        // The visit was read: the money is there and the pet is still here.
        #expect(visit.payments.stuck?.parts.map(\.state) == [.saved, .waiting])
        #expect(notice(visit) == Notice(
            head: "Payment saved. Not handed over.",
            detail: "The app closed before this was finished. Trying again sends only the pickup. Nothing is recorded twice."
        ))
        visit.payments.open(.pickUp, staff: Pay.staff)
        #expect(await visit.payments.retry() == .saved)
        #expect(visit.payments.money.entries.map(\.cents) == [5500])
        #expect(visit.visit?.status == .completed)
        #expect(reopened(s).payments.stuck == nil)
    }

    @Test("The app closed while the pet was handed over: the visit shows it, and it is said once")
    func closedWhileHandingOver() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.loseAnswer(.handOver)
        #expect(await s.model.finish() == .notSaved)
        let visit = reopened(s)
        await visit.load()
        #expect(visit.payments.stuck == nil)
        #expect(visit.payments.done?.notice(pet: "Max").head == "Max handed over.")
        #expect(reopened(s).payments.stuck == nil)
    }

    @Test("Going back to the answers after the app was closed brings them back")
    func answersAfterClosing() async {
        let s = Pay.setup()
        s.openPickup {
            $0.choice = .paid(.athMovil)
            $0.amount = "30"
            $0.tip = "8"
            $0.taker = .someoneElse
            $0.takerName = "Carla Nieves"
            $0.authorizedBy = "Ana Rivera"
        }
        s.api.fail(.record, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        s.api.succeed()
        let visit = reopened(s)
        await visit.load()
        visit.payments.open(.pickUp, staff: Pay.staff)
        await visit.payments.edit()
        let draft = visit.payments.draft
        #expect(draft?.choice == .paid(.athMovil))
        #expect([draft?.amount, draft?.tip, draft?.tipFor] == ["30.00", "8.00", "m-1"])
        #expect(draft?.release?.name == "Carla Nieves")
        #expect(draft?.release?.authorizedBy == "Ana Rivera")
    }

    @Test("Checking says what the visit has, and sends nothing")
    func checking() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.record, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        s.salon.fail(.visit, with: .offline)
        await s.model.check()
        #expect(s.model.trouble?.isUnconfirmed == true)
        s.salon.succeed(.visit)
        await s.model.check()
        #expect(s.notice() == Notice(
            head: "Payment not saved.", detail: "The visit was checked and does not show it. What you chose is still here."
        ))
        #expect(s.entries.isEmpty)
        s.api.succeed()
        s.api.loseAnswer(.record)
        #expect(await s.model.retry() == .notSaved)
        await s.model.check()
        #expect(s.states == [.saved, .waiting])
        #expect(s.entries == ["payment 5500"])
        #expect(await s.model.retry() == .saved)
        #expect(s.entries == ["payment 5500"])
    }

    // MARK: At pickup

    @Test("ATH Móvil, cash and card come first, and the rest open when asked for or chosen")
    func ways() {
        #expect(Set(PaymentMethod.main + PaymentMethod.others) == Set(PaymentMethod.allCases))
        #expect(PaymentMethod.main == [.athMovil, .cash, .card])
        var draft = PaymentDraft(Pay.detail(), staff: Pay.staff, handsOver: true)
        #expect(!draft.showsOtherWays)
        draft.choice = .paid(.check)
        #expect(draft.showsOtherWays)
        draft.choice = .paid(.cash)
        draft.hasOtherWaysOpen = true
        #expect(draft.showsOtherWays)
        #expect(draft.info?.items.first?.head == "ATH Móvil")
        #expect(draft.info?.items.first?.text == "Check that the transfer shows in the salon's own ATH Móvil. The app does not verify it.")
    }

    @Test("Who takes the pet is chosen, also when one person is listed")
    func takerIsChosen() async {
        let s = Pay.setup()
        s.openPickup { $0.taker = nil }
        #expect(s.model.draft?.takers.map(\.name) == ["Ana Rivera"])
        #expect(await s.model.finish() == .notSaved)
        #expect(s.model.draft?.missing == .taker)
        #expect(s.entries.isEmpty)
    }

    @Test("What the client owes from other visits is for owners and front desk")
    func earlier() async {
        let owed = [
            UnpaidVisit(id: "a-1", serviceDate: "2026-12-24", petName: "Max", dueCents: 5500),
            UnpaidVisit(id: "a-0", serviceDate: "2026-11-02", petName: "Max", dueCents: 2000),
        ]
        let client = ClientDetail(id: "c-1", name: "Ana Rivera", version: 1, contacts: [], pets: [], unpaid: owed)
        let groomer = Membership(businessId: "b-1", businessName: "Salón Patitas", memberId: "m-1", roles: Roles(groomer: true))
        let people: [(Membership, [String]?)] = [(Fixture.salon, ["a-0"]), (Pay.frontDesk, ["a-0"]), (groomer, nil)]
        for (membership, expected) in people {
            let clients = ScriptedClients(.init(clients: [client]))
            let start = Pay.detail()
            let (session, _) = Fixture.session(
                ScriptedAccount(person: Fixture.person(salons: [membership])), salon: ScriptedSalon(locations: [Fixture.sanJuan], visits: [start]),
                desk: Desk(clients: clients)
            )
            let visit = VisitModel(session: session, salon: membership, visitId: "a-1", detail: start)
            await visit.payments.loadEarlier()
            #expect(visit.payments.earlier?.map { $0.id } == expected)
            #expect(clients.calls.count == (expected == nil ? 0 : 1))
        }
    }

    @Test("Checking an unanswered payment after the session ended goes to sign-in", arguments: [true, false])
    func checkedSignedOut(byEditing: Bool) async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.record, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        s.salon.fail(.visit, with: .signedOut)
        if byEditing {
            await s.model.edit()
        } else {
            await s.model.close()
        }
        #expect(s.session.phase == .signedOut)
    }

    @Test("A payment that did not arrive can be changed once the visit was read")
    func changeUnsent() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.record, with: .noAnswer)
        #expect(await s.model.finish() == .notSaved)
        s.salon.fail(.visit, with: .offline)
        await s.model.edit()
        #expect(s.model.stuck != nil)
        s.salon.succeed(.visit)
        await s.model.edit()
        #expect(s.model.stuck == nil)
        #expect(s.model.draft?.choice == .paid(.cash))
        s.model.change { $0.choice = .paid(.athMovil) }
        s.api.succeed()
        #expect(await s.model.finish() == .saved)
        #expect(s.model.money.entries.map(\.method) == [.athMovil])
    }

    @Test("With no connection nothing is sent, and the answers stay")
    func offline() async {
        let s = Pay.setup()
        s.openPickup()
        let draft = s.model.draft
        s.salon.fail(.visit, with: .offline)
        #expect(await s.model.finish() == .notSaved)
        #expect(s.api.received.isEmpty)
        #expect(s.model.stuck == nil)
        #expect(s.model.draft == draft)
        #expect(s.notice() == Notice(head: "Payment not saved.", detail: "The phone has no connection."))
    }

    @Test("Money someone else recorded first stops the press, and the new balance shows")
    func paidElsewhere() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        s.api.addFromElsewhere(Pay.line("p-9", .payment, 2000), to: "a-1")
        #expect(await s.model.finish() == .notSaved)
        #expect(s.api.received.isEmpty)
        #expect(s.notice() == Notice(
            head: "Nothing was saved.",
            detail: "The payments on this visit changed while this was open. It now owes $35.00."
        ))
        #expect(s.model.draft?.dueCents == 3500)
        #expect(s.model.draft?.choice == nil)
        #expect(s.model.draft?.tip == "8")
        #expect(s.model.draft?.taker == .contact("k-1"))
    }

    @Test("A payment above what is owed is refused, and the visit's money is read again")
    func aboveOwed() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        s.api.hold()
        let pending = Task { await s.model.finish() }
        while s.api.received.isEmpty { await Task.yield() }
        s.api.addFromElsewhere(Pay.line("p-9", .payment, 2000), to: "a-1")
        s.api.letGo()
        #expect(await pending.value == .notSaved)
        #expect(s.kinds == ["payment"])
        #expect(s.entries == ["payment 2000"])
        #expect(s.model.stuck == nil)
        #expect(s.notice() == Notice(
            head: "Nothing was saved.",
            detail: "The payments on this visit changed while this was open. It now owes $35.00."
        ))
        #expect(s.model.draft?.amount == "35.00")
        #expect(s.model.draft?.tip == "8")
        s.model.change { $0.choice = .paid(.cash) }
        #expect(await s.model.finish() == .saved)
        #expect(s.entries == ["payment 2000", "payment 3500", "tip 800"])
    }

    @Test("A refused amount is explained when the visit still owes the same, and the answers stay")
    func refusedAmount() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        s.api.fail(.record, with: .invalid(fields: ["amountCents"]))
        #expect(await s.model.finish() == .notSaved)
        #expect(s.model.draft?.choice == .paid(.cash))
        #expect(s.model.draft?.tip == "8")
        #expect(s.model.stuck == nil)
        #expect(s.notice() == Notice(
            head: "Payment not saved.",
            detail: "Max's visit owes $55.00. Add anything extra as a tip."
        ))
    }

    @Test("Before a price is accepted the server takes any deposit, and after it no more than is owed")
    func deposits() async throws {
        var unpriced = Pay.detail(.scheduled)
        unpriced.acceptedTotalCents = nil
        let attempt = Attempt(key: "try-1", at: Pay.after(200))
        let large = NewEntry(kind: .deposit, cents: 9000, method: .cash)
        _ = try await Pay.setup(unpriced).api.record(large, on: "a-1", of: "b-1", attempt: attempt)
        let priced = Pay.setup().api
        await #expect(throws: APIFailure.invalid(fields: ["amountCents"])) {
            _ = try await priced.record(large, on: "a-1", of: "b-1", attempt: attempt)
        }
    }

    @Test("A pet that someone else already handed over is not paid for twice")
    func alreadyGone() async {
        let s = Pay.setup()
        s.openPickup()
        s.salon.set(Pay.detail(.completed, [Pay.line("p-9", .payment, 5500)]))
        #expect(await s.model.finish() == .overtaken)
        #expect(s.api.received.isEmpty)
        #expect(s.model.sheet == nil)
        #expect(s.model.trouble?.isPast == true)
        #expect(s.visit.visit?.status == .completed)
    }

    @Test("When the pet leaves between the payment and the hand-over, the saved payment is named")
    func leftMeanwhile() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.handOver, with: .moved(StatusConflict(status: .completed, byName: "Sonia Rosario", at: Pay.after(200))))
        #expect(await s.model.finish() == .overtaken)
        let detail = s.notice(in: Pay.sanJuan)?.detail ?? ""
        #expect(detail.hasPrefix("Payment of $55.00 saved. Sonia Rosario changed this visit at 12:20"))
        #expect(detail.hasSuffix("This screen shows where it stands now."))
        #expect(s.entries == ["payment 5500"])
    }

    @Test("A role the server refuses is told why")
    func refusedRole() async {
        let s = Pay.setup()
        s.openPickup()
        s.api.fail(.record, with: .refused(.notAllowed))
        #expect(await s.model.finish() == .notSaved)
        #expect(s.model.stuck == nil)
        #expect(s.notice() == Notice(head: "Payment not saved.", detail: "Your role at this salon does not include this step."))
    }

    @Test("An old answer about the visit does not hide money that was saved after it")
    func oldAnswer() async {
        let late = LateSalon(first: Pay.detail())
        let person = Fixture.person(salons: [Fixture.salon])
        let (session, _) = Fixture.session(ScriptedAccount(person: person), salon: late)
        let visit = VisitModel(session: session, salon: Fixture.salon, visitId: "a-1", detail: Pay.detail())
        let old = Task { await visit.load() }
        while !late.isAsked { await Task.yield() }
        visit.take(Pay.detail(.ready, [Pay.line("p-1", .payment, 5500)]))
        late.answer()
        await old.value
        #expect(visit.payments.money.entries.map(\.id) == ["p-1"])
    }
}

/// A salon that keeps its answer about a visit until told to send it.
private final class LateSalon: SalonAPI, @unchecked Sendable {
    private let lock = NSLock()
    private let first: VisitDetail
    private var asked = false
    private var isLetGo = false

    init(first: VisitDetail) {
        self.first = first
    }

    var isAsked: Bool { lock.withLock { asked } }
    func answer() { lock.withLock { isLetGo = true } }

    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail {
        lock.withLock { asked = true }
        while !lock.withLock({ isLetGo }) { await Task.yield() }
        return first
    }

    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation] { throw .noAnswer }
    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember] { throw .noAnswer }
    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay { throw .noAnswer }
    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge] { throw .noAnswer }
    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        throw .noAnswer
    }
    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int {
        throw .noAnswer
    }
}

@Suite("Paying in parts")
@MainActor
struct PayingInPartsTests {
    @Test("Another payment saves the first, shows what is left and keeps the other answers")
    func another() async {
        let s = Pay.setup()
        s.openPickup { $0.tip = "8" }
        #expect(s.model.draft?.canAddAnother == false)
        s.model.change { $0.amount = "30" }
        #expect(s.model.draft?.canAddAnother == true)
        #expect(await s.model.addAnother() == .saved)
        #expect(s.model.sheet == .pickUp)
        let second = s.model.draft
        #expect(second?.dueCents == 2500)
        #expect(second?.amount == "25.00")
        #expect(second?.choice == nil)
        #expect(second?.tip == "8")
        #expect(second?.taker == .contact("k-1"))
        s.model.change { $0.choice = .paid(.athMovil) }
        #expect(await s.model.finish() == .saved)
        #expect(s.entries == ["payment 3000", "payment 2500", "tip 800"])
        #expect(s.visit.visit?.dueCents == 0)
    }

    @Test("A payment the open sheet confirmed is not confirmed again when the sheet closes")
    func confirmedOnce() async {
        let s = Pay.setup()
        s.openPickup { $0.amount = "30" }
        #expect(await s.model.addAnother() == .saved)
        #expect(s.model.done?.parts.map(\.kind) == [.payment])
        await s.model.close()
        #expect(s.model.sheet == nil)
        #expect(s.model.done == nil)
        #expect(s.entries == ["payment 3000"])
        // What the last press saves is still said, once the sheet has left.
        s.openPickup { $0.choice = .paid(.cash) }
        #expect(await s.model.finish() == .saved)
        #expect(s.model.done?.parts.map(\.kind) == [.payment, .handOver])
        #expect(s.model.isCovered)
        s.model.uncover()
        #expect(!s.model.isCovered)
    }

    @Test("A lost answer on the first part is settled before the next one")
    func lostFirst() async {
        let s = Pay.setup()
        s.openPickup { $0.amount = "30" }
        s.api.loseAnswer(.record)
        #expect(await s.model.addAnother() == .notSaved)
        #expect(await s.model.finish() == .notSaved)
        #expect(await s.model.retry() == .saved)
        #expect(s.model.sheet == .pickUp)
        #expect(s.model.draft?.dueCents == 2500)
        #expect(s.entries == ["payment 3000"])
    }
}

@Suite("After pickup and before it")
@MainActor
struct AfterPickupTests {
    @Test("A visit that was picked up owing can still be paid, and stays picked up")
    func paidLater() async {
        let s = Pay.setup(Pay.detail(.completed))
        #expect(s.model.step == .takePayment)
        s.model.open(.takePayment, staff: Pay.staff)
        s.model.change {
            $0.choice = .paid(.check)
            $0.reference = "1042"
        }
        #expect(s.model.draft?.finishTitle == "Record $55.00")
        #expect(await s.model.finish() == .saved)
        #expect(s.kinds == ["payment"])
        #expect(s.visit.visit?.status == .completed)
        #expect(s.seen.visits.last?.dueCents == 0)
        #expect(s.model.step == nil)
        #expect(s.model.quietStep == .addTip)
    }

    @Test("What is owed can be paid while the pet is still being groomed")
    func paidEarly() {
        let grooming = Pay.setup(Pay.detail(.inProgress))
        #expect(grooming.model.quietStep == .takePayment)
        #expect(grooming.model.step == nil)
        var arriving = Pay.detail(.scheduled)
        arriving.acceptedTotalCents = nil
        arriving.money = VisitMoney()
        arriving.visit = Fixture.visit("a-1")
        #expect(Pay.setup(arriving).model.quietStep == nil)
    }
}

@Suite("Corrections")
@MainActor
struct CorrectionTests {
    @Test("An undone entry stays on the visit, marked by who undid it")
    func undo() async throws {
        let s = Pay.setup(Pay.detail(.ready, [Pay.line("p-1", .payment, 5500)]))
        s.model.open(.entry("p-1"), staff: Pay.staff)
        let entry = try #require(s.model.entry)
        #expect(await s.model.undo(entry) == .saved)
        #expect(s.model.money.entries.map(\.kind) == [.payment, .reversal])
        #expect(s.model.money.undo(of: entry)?.byId == "m-1")
        #expect(s.visit.visit?.dueCents == 5500)
        #expect(s.model.undoRule(entry) == .no)
        #expect(s.model.done?.notice(pet: "Max") == Notice(head: "Entry of $55.00 undone.", detail: "$55.00 still owed."))
    }

    @Test("Only the owner records a refund, and never more than what came in")
    func refund() async throws {
        let paid = Pay.detail(.completed, [Pay.line("p-1", .payment, 5500)])
        let entry = try #require(paid.money?.entries.first)
        #expect(Pay.setup(paid, as: Pay.frontDesk).model.refundableCents(entry) == 0)
        let s = Pay.setup(paid)
        s.model.open(.refund("p-1"), staff: Pay.staff)
        #expect(s.model.refund?.amount == "55.00")
        s.model.changeRefund { $0.amount = "60" }
        #expect(s.model.refund?.problem == .moreThanOwed)
        s.model.changeRefund { $0.amount = "15" }
        #expect(await s.model.giveRefund() == .saved)
        #expect(s.entries == ["payment 5500", "refund 1500"])
        #expect(s.model.money.refundable(entry) == 4000)
        // Money that went back is not owed again.
        #expect(s.visit.visit?.dueCents == 0)
    }

    @Test("A refund is undone before the payment it came from, and only by the owner")
    func refundFirst() {
        let entries = [
            Pay.line("p-1", .payment, 5500),
            Pay.line("r-1", .refund, 1500, answersId: "p-1"),
            Pay.line("t-1", .tip, 500, tipForId: "m-1"),
        ]
        let money = Pay.money(entries)
        #expect(entries.map { money.undoRule($0, isOwner: true) } == [.refundFirst, .yes, .yes])
        #expect(entries.map { money.undoRule($0, isOwner: false) } == [.refundFirst, .no, .yes])
        let after = Pay.money(entries + [Pay.line("x-1", .reversal, 1500, answersId: "r-1")])
        #expect(after.undoRule(entries[0], isOwner: false) == .yes)
    }
}

/// The money of a salon's days, read at the counter on December 24, 2026.
@Suite("The day's money")
@MainActor
struct DayMoneyTests {
    private static let today = "2026-12-24"
    private static let yesterday = -24 * 60

    private struct Counter {
        let model: DayMoneyModel
        let api: ScriptedPayments
        let defaults: UserDefaults
    }

    private static func line(
        _ id: String, _ kind: PaymentKind, _ cents: Int, _ method: PaymentMethod = .cash, answersId: String? = nil, minutes: Int = 10
    ) -> MoneyEntry {
        MoneyEntry(id: id, kind: kind, cents: cents, method: method, answersId: answersId, byId: "m-3", at: Pay.after(minutes))
    }

    private static func counter(
        _ entries: [MoneyEntry] = [],
        as membership: Membership = Fixture.salon,
        locations: [SalonLocation] = [Fixture.sanJuan]
    ) -> Counter {
        let salon = ScriptedSalon(locations: locations, staff: Pay.staff, visits: [Pay.detail(.completed, entries)])
        let api = ScriptedPayments(salon, me: membership.memberId, isOwner: membership.roles.owner, isOffice: membership.isOffice)
        let (session, _) = Fixture.session(
            ScriptedAccount(person: Fixture.person(salons: [membership])), salon: salon, desk: Desk(payments: api)
        )
        let defaults = Fixture.defaults()
        let now = Pay.after(200)
        let model = DayMoneyModel(session: session, salon: membership, defaults: defaults, now: { now })
        return Counter(model: model, api: api, defaults: defaults)
    }

    @Test("Each way of paying has its payments, tips and refunds, and cash comes first")
    func byMethod() async {
        let model = Self.counter([
            Self.line("p-1", .deposit, 2000, .athMovil),
            Self.line("p-2", .payment, 3500, .athMovil),
            Self.line("p-3", .payment, 5500),
            Self.line("p-4", .tip, 800),
            Self.line("p-5", .refund, 1500, answersId: "p-3"),
        ]).model
        await model.load()
        #expect(model.day == Self.today)
        #expect(model.money?.inCountingOrder == [
            DayMethod(method: .cash, paymentCents: 5500, tipCents: 800, refundCents: 1500, netCents: 4800),
            DayMethod(method: .athMovil, paymentCents: 5500, tipCents: 0, refundCents: 0, netCents: 5500),
        ])
        #expect(model.money?.netCents == 10_300)
    }

    @Test("Money counts on the day it was received, and what was undone counts nowhere")
    func dayReceived() async {
        let model = Self.counter([
            Self.line("p-1", .payment, 5500, minutes: Self.yesterday),
            Self.line("p-2", .refund, 1000, answersId: "p-1"),
            Self.line("p-3", .payment, 900, .check, minutes: Self.yesterday),
            Self.line("p-4", .reversal, 900, .check, answersId: "p-3"),
        ]).model
        await model.load()
        let refunded = DayMethod(method: .cash, paymentCents: 0, tipCents: 0, refundCents: 1000, netCents: -1000)
        #expect(model.money == DayMoney(methods: [refunded], netCents: -1000))
        #expect(DayWords.signedMoney(-1000) == "−" + DayWords.money(1000))
        await model.move(by: -1)
        #expect(model.day == "2026-12-23")
        let paid = DayMethod(method: .cash, paymentCents: 5500, tipCents: 0, refundCents: 0, netCents: 5500)
        #expect(model.money == DayMoney(methods: [paid], netCents: 5500))
    }

    @Test("It goes back a day at a time and never past today")
    func steps() async {
        let counter = Self.counter()
        let model = counter.model
        await model.load()
        #expect(model.isToday)
        #expect(!model.canGoForward)
        await model.move(by: 1)
        #expect(model.day == Self.today)
        await model.move(by: -1)
        #expect(model.money?.methods == [])
        #expect(model.canGoForward)
        await model.move(by: 1)
        #expect(model.isToday)
        #expect(counter.api.askedDays == ["l-1/2026-12-24", "l-1/2026-12-23", "l-1/2026-12-24"])
    }

    @Test("A late answer about another day changes nothing on screen")
    func late() async {
        let counter = Self.counter([Self.line("p-1", .payment, 5500)])
        let model = counter.model
        counter.api.hold()
        let first = Task { await model.load() }
        while counter.api.askedDays.count < 1 { await Task.yield() }
        let second = Task { await model.move(by: -1) }
        while counter.api.askedDays.count < 2 { await Task.yield() }
        counter.api.letGo()
        await first.value
        await second.value
        #expect(model.day == "2026-12-23")
        #expect(model.money?.methods == [])
    }

    @Test("The totals stay when reading them again fails, and a day never read says why")
    func stale() async {
        let counter = Self.counter([Self.line("p-1", .payment, 5500)])
        let model = counter.model
        await model.load()
        counter.api.fail(.dayMoney, with: .offline)
        await model.load()
        #expect(model.failure == .offline)
        #expect(model.money?.netCents == 5500)
        await model.move(by: -1)
        #expect(model.money == nil)
        #expect(model.failure == .offline)
        counter.api.succeed()
        await model.load()
        #expect(model.failure == nil)
        #expect(model.money?.methods == [])
    }

    @Test("A groomer is refused")
    func groomer() async {
        var membership = Fixture.salon
        membership.roles = Roles(groomer: true)
        let model = Self.counter([Self.line("p-1", .payment, 5500)], as: membership).model
        await model.load()
        #expect(model.failure == .refused(.notAllowed))
        #expect(model.money == nil)
    }

    @Test("The location is the one chosen elsewhere, and another choice is remembered")
    func location() async {
        let counter = Self.counter(locations: [Fixture.sanJuan, Fixture.bayamon])
        let key = "chosenLocationId.b-1"
        counter.defaults.set("l-2", forKey: key)
        await counter.model.load()
        #expect(counter.model.location?.id == "l-2")
        await counter.model.chooseLocation("l-1")
        #expect(counter.defaults.string(forKey: key) == "l-1")
        #expect(counter.api.askedDays.last == "l-1/2026-12-24")
    }
}

@Suite("Payment calls")
struct LivePaymentsTests {
    private static let attempt = Attempt(key: "0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11", at: Date(timeIntervalSince1970: 1_798_117_500))

    private func payments(_ answer: StubTransport.Answer) -> (LivePayments, StubTransport) {
        let transport = StubTransport(answer)
        return (LivePayments(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    @Test("An entry is sent under the id of its try, and comes back with the balance")
    func record() async throws {
        let answer = #"""
        {"payment":{"id":"0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11","appointmentId":"a-1","kind":"tip","amountCents":800,"method":"ath_movil",
           "reference":"A77","tipForId":"m-1","answersId":null,"note":null,"recordedBy":"m-3",
           "receivedAt":"2026-12-24T13:05:00.000Z","recordedAt":"2026-12-24T13:05:01.000Z"},
         "balance":{"chargeCents":5500,"paidCents":5500,"tipCents":800,"refundedCents":0,"dueCents":0,"paymentStatus":"paid"}}
        """#
        let (payments, transport) = payments(.json(201, answer))
        let tip = NewEntry(kind: .tip, cents: 800, method: .athMovil, reference: "A77", tipForId: "m-1")
        let saved = try await payments.record(tip, on: "a-1", of: "b-1", attempt: Self.attempt)

        let sent = await transport.sent.last
        #expect(sent?.request.path == "/api/v1/businesses/b-1/appointments/a-1/payments")
        #expect(sent?.request.headerFields[.init("Idempotency-Key")!] == Self.attempt.key)
        let body = try #require(sent?.json)
        #expect(Set(body.keys) == ["id", "kind", "amountCents", "method", "reference", "tipForId", "receivedAt"])
        #expect(body["id"] as? String == Self.attempt.key)
        #expect(body["kind"] as? String == "tip")
        #expect(body["amountCents"] as? Int == 800)
        #expect(body["method"] as? String == "ath_movil")
        #expect(body["receivedAt"] as? String == "2026-12-24T13:05:00.000Z")
        #expect(saved.entry == MoneyEntry(
            id: Self.attempt.key, kind: .tip, cents: 800, method: .athMovil, reference: "A77", tipForId: "m-1", answersId: nil,
            byId: "m-3", at: Self.attempt.at
        ))
        #expect(saved.balance.dueCents == 0)
    }

    @Test("The server is asked for the day at the location")
    func dayMoney() async throws {
        let answer = #"""
        {"locationId":"l-1","serviceDate":"2026-12-24",
         "methods":[{"method":"cash","paymentCents":5500,"tipCents":0,"refundCents":500,"netCents":5000}],
         "paymentCents":5500,"tipCents":0,"refundCents":500,"netCents":5000}
        """#
        let (payments, transport) = payments(.json(200, answer))
        let day = try await payments.dayMoney(on: "2026-12-24", at: "l-1", of: "b-1")
        #expect(await transport.sent.last?.request.path == "/api/v1/businesses/b-1/locations/l-1/days/2026-12-24/money")
        let cash = DayMethod(method: .cash, paymentCents: 5500, tipCents: 0, refundCents: 500, netCents: 5000)
        #expect(day == DayMoney(methods: [cash], netCents: 5000))
    }

    @Test("Someone who is not listed is sent with who authorized it")
    func handOver() async throws {
        let refusal = #"{"code":"invalid_transition","status":409,"data":{"currentStatus":"completed","changedBy":null,"changedAt":null,"flagged":false}}"#
        let (payments, transport) = payments(.json(409, refusal, type: "application/problem+json"))
        var failure: APIFailure?
        do {
            _ = try await payments.handOver(
                NewRelease(name: "Marta Cruz", authorizedBy: "Ana Rivera"), visit: "a-1", of: "b-1", attempt: Self.attempt
            )
        } catch {
            failure = error
        }
        #expect(failure == .moved(StatusConflict(status: .completed, byName: nil, at: nil)))
        let sent = await transport.sent.last
        #expect(sent?.request.path == "/api/v1/businesses/b-1/appointments/a-1/pickup")
        let body = try #require(sent?.json)
        #expect(Set(body.keys) == ["occurredAt", "releasedToName", "releaseAuthorizedBy"])
        #expect(body["releasedToName"] as? String == "Marta Cruz")
        #expect(body["releaseAuthorizedBy"] as? String == "Ana Rivera")
        #expect(body["occurredAt"] as? String == "2026-12-24T13:05:00.000Z")
    }
}
