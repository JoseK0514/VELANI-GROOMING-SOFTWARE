#if DEBUG
import SwiftUI

/// Pictures of money at pickup and handing a pet over. List each name in
/// `ios/scripts/scenes/payments.txt` too, so a build photographs it.
@MainActor
enum PaymentsScenes {
    static let all: [String: () -> AnyView] = {
        var all: [String: () -> AnyView] = [:]
        all["paymentsReady"] = { scene(bella([deposit])) }
        all["paymentsPickup"] = { pickup([]) { _ in } }
        all["paymentsPickupAth"] = {
            pickup([]) {
                $0.choice = .paid(.athMovil)
                $0.taker = .contact("scene-contact-3")
            }
        }
        all["paymentsPickupOtherWays"] = { pickup([]) { $0.hasOtherWaysOpen = true } }
        // The client owes for two earlier visits.
        all["paymentsPickupEarlier"] = {
            pickup([deposit], cash) {
                $0.earlier = [
                    UnpaidVisit(id: "scene-old-1", serviceDate: "2026-10-02", petName: "Bella", dueCents: 2000),
                    UnpaidVisit(id: "scene-old-2", serviceDate: "2026-11-14", petName: "Bella", dueCents: 3500),
                ]
            }
        }
        // The app closed after the payment was saved. Only the pet is left to hand over.
        all["paymentsPickupInterrupted"] = {
            scene(bella([inFull, tip])) {
                $0.stuck = plan(.saved, .saved, .waiting)
                $0.trouble = PaymentsModel.Trouble(part: .handOver, cause: .interrupted, saved: [paid, tipped])
            }
        }
        all["paymentsPickupNotThere"] = {
            pickup([], cash) {
                $0.stuck = plan(.waiting, .waiting, .waiting)
                $0.trouble = PaymentsModel.Trouble(part: .payment, cause: .notThere)
            }
        }
        all["paymentsPickupMissing"] = { pickup([]) { $0.asks = 1 } }
        all["paymentsPickupFilled"] = { pickup([deposit], cash) }
        all["paymentsPickupEnd"] = { atEnd(pickup([deposit], cash)) }
        all["paymentsPickupOwes"] = { pickup([], thirty) }
        all["paymentsPickupOwesEnd"] = { atEnd(pickup([], thirty)) }
        all["paymentsPickupTooMuch"] = {
            pickup([]) {
                cash(&$0)
                $0.amount = "60.00"
            }
        }
        all["paymentsPickupLater"] = {
            pickup([]) {
                $0.choice = .later
                $0.taker = .contact("scene-contact-3")
            }
        }
        all["paymentsPickupSomeoneElse"] = { pickup([inFull], carla) }
        all["paymentsPickupSomeoneElseEnd"] = { atEnd(pickup([inFull], carla)) }
        all["paymentsPickupCardNumber"] = {
            pickup([]) {
                $0.choice = .paid(.card)
                $0.reference = "4111 1111 1111 1111"
            }
        }
        all["paymentsPickupSplit"] = {
            pickup([half], { _ in }) { $0.done = confirmed([.payment(sent(half))], [half.id], due: 2500) }
        }
        all["paymentsPickupSaving"] = { pickup([], cash) { $0.working = .payment } }
        all["paymentsPickupOffline"] = { pickup([], cash) { $0.trouble = PaymentsModel.Trouble(part: .payment, cause: .failure(.offline)) } }
        all["paymentsPickupRefused"] = {
            pickup([], cash) { $0.trouble = PaymentsModel.Trouble(part: .payment, cause: .failure(.refused(.salonSuspended))) }
        }
        all["paymentsPickupChanged"] = {
            pickup([half], { $0.tip = "8" }) { $0.trouble = PaymentsModel.Trouble(part: .payment, cause: .paymentsChanged) }
        }
        all["paymentsPickupNotConfirmed"] = {
            pickup([], cash) {
                $0.stuck = plan(.notConfirmed, .waiting, .waiting)
                $0.trouble = noAnswer(.payment)
            }
        }
        all["paymentsPickupPartSaved"] = {
            pickup([inFull, tip], cash) {
                $0.stuck = plan(.saved, .saved, .notConfirmed)
                $0.trouble = noAnswer(.handOver, after: [paid, tipped])
            }
        }
        all["paymentsPickupRetrying"] = {
            pickup([inFull, tip], cash) {
                $0.stuck = plan(.saved, .saved, .notConfirmed)
                $0.working = .handOver
            }
        }
        all["paymentsPickupDone"] = {
            scene(bella([inFull, tip], pedro)) { $0.done = confirmed([paid, tipped, handOver], [inFull.id, tip.id]) }
        }
        all["paymentsPickupOvertaken"] = {
            scene(bella([inFull], pedro)) {
                let conflict = StatusConflict(status: .completed, byName: "Andrés Colón", at: SampleDay.at(10, 48))
                $0.trouble = PaymentsModel.Trouble(part: .handOver, cause: .failure(.moved(conflict)), saved: [paid])
            }
        }
        all["paymentsOwesAfter"] = { scene(bella([half], pedro), as: frontDesk) }
        all["paymentsTake"] = { take([half]) { $0.choice = .paid(.athMovil) } }
        all["paymentsTakeSaving"] = { take([half], { $0.choice = .paid(.athMovil) }) { $0.working = .payment } }
        all["paymentsTakeDone"] = {
            let rest = entry("rest", .payment, 2500, .athMovil)
            return scene(bella([half, rest], pedro)) { $0.done = confirmed([.payment(sent(rest))], [rest.id]) }
        }
        all["paymentsAddTip"] = { take([inFull]) { $0.tip = "8" } }
        all["paymentsUndone"] = { scene(bella(undone, carlaTookHer)) }
        all["paymentsUndoneEnd"] = { atEnd(scene(bella(undone, carlaTookHer))) }
        all["paymentsEntry"] = { scene(bella([inFull, tip], pedro)) { $0.sheet = .entry(inFull.id) } }
        all["paymentsEntryRefunded"] = { scene(bella(refunded, pedro)) { $0.sheet = .entry(inFull.id) } }
        all["paymentsUndoSaving"] = {
            scene(bella([inFull, tip], pedro)) {
                $0.sheet = .entry(inFull.id)
                $0.working = .undo
            }
        }
        all["paymentsUndoDone"] = {
            scene(bella(Array(undone.prefix(3)))) {
                $0.done = confirmed([.undo(NewEntry(kind: .reversal, cents: 5500, method: .card))], ["scene-money-undo"], due: 3500)
            }
        }
        all["paymentsRefund"] = { refund("15.00") }
        all["paymentsRefundSaving"] = { refund("55.00") { $0.working = .refund } }
        all["paymentsRefundDone"] = {
            scene(bella(refunded, pedro)) {
                $0.done = confirmed([.refund(NewEntry(kind: .refund, cents: 1500, method: .cash))], ["scene-money-refund"], due: 0)
            }
        }
        all["paymentsLongNames"] = { scene(longVisit) }
        all["paymentsLongNamesEnd"] = { atEnd(scene(longVisit)) }
        all["paymentsLongNamesPickup"] = { longPickup() }
        all["paymentsLongNamesPickupEnd"] = { atEnd(longPickup()) }
        all["moneyDay"] = { dayMoney() }
        all["moneyDayRefunds"] = { dayMoney(daysAgo: 1) }
        all["moneyDayEmpty"] = { dayMoney([]) }
        all["moneyDayEmptyBefore"] = { dayMoney(daysAgo: 3) }
        all["moneyDayWaiting"] = { dayMoney(isWaiting: true) }
        all["moneyDayOffline"] = { dayMoney(fails: .offline) }
        all["moneyDayStale"] = { dayMoney(isStale: true) }
        all["moneyDayLong"] = { dayMoney([withMoney(SampleDay.bellaInFull, longMoney)], hasTwoLocations: true) }
        return all
    }()

    // MARK: The money

    private static func entry(
        _ id: String,
        _ kind: PaymentKind,
        _ cents: Int,
        _ method: PaymentMethod = .cash,
        reference: String? = nil,
        tipForId: String? = nil,
        answersId: String? = nil,
        by: StaffMember = SampleDay.andres,
        at: Date = SampleDay.at(10, 46)
    ) -> MoneyEntry {
        MoneyEntry(
            id: "scene-money-\(id)",
            kind: kind,
            cents: cents,
            method: method,
            reference: reference,
            tipForId: tipForId,
            answersId: answersId,
            byId: by.id,
            at: at
        )
    }

    private static let deposit = entry("deposit", .deposit, 2000, .athMovil, reference: "ATH 48210", at: SampleDay.at(16, 40, daysAgo: 6))
    private static let inFull = entry("payment", .payment, 5500)
    private static let half = entry("half", .payment, 3000)
    private static let tip = entry("tip", .tip, 800, tipForId: SampleDay.sonia.id)
    private static let undone = [
        deposit,
        entry("wrong", .payment, 5500, .card, reference: "1111", at: SampleDay.at(10, 40)),
        entry("undo", .reversal, 5500, .card, answersId: "scene-money-wrong", by: SampleDay.sonia, at: SampleDay.at(10, 44)),
        entry("right", .payment, 3500, .card, reference: "1111"),
        tip,
    ]
    private static let refunded = [
        inFull,
        tip,
        entry("refund", .refund, 1500, answersId: inFull.id, by: SampleDay.sonia, at: SampleDay.at(10, 49)),
    ]

    private static let pedro = Release(name: "Pedro Morales")
    private static let carlaTookHer = Release(name: "Carla Nieves", authorizedBy: "Pedro Morales")

    private static func sent(_ entry: MoneyEntry) -> NewEntry {
        NewEntry(kind: entry.kind, cents: entry.cents, method: entry.method, tipForId: entry.tipForId)
    }

    // MARK: The money of a day, spread over two visits

    private static func withMoney(_ detail: VisitDetail, _ entries: [MoneyEntry]) -> VisitDetail {
        var detail = detail
        detail.money = VisitMoney(entries: entries, balance: Balance(charge: 5500, entries: entries))
        return detail
    }

    private static let busyMoney = [
        withMoney(SampleDay.bellaInFull, [
            entry("drawer-1", .payment, 5500),
            entry("drawer-2", .tip, 800),
            entry("drawer-3", .refund, 1500, answersId: "scene-money-drawer-1"),
            deposit,
        ]),
        withMoney(SampleDay.tobyInFull, [
            entry("ath", .payment, 6500, .athMovil),
            entry("ath-deposit", .deposit, 2000, .athMovil),
            entry("card", .payment, 4000, .card),
            entry("card-tip", .tip, 600, .card),
            entry("wrong-way", .payment, 4000, .check),
            entry("wrong-way-undone", .reversal, 4000, .check, answersId: "scene-money-wrong-way"),
            entry("yesterday", .refund, 3500, at: SampleDay.at(11, 5, daysAgo: 1)),
            entry("yesterday-tip", .tip, 500, at: SampleDay.at(11, 5, daysAgo: 1)),
        ]),
    ]

    private static let longMoney: [MoneyEntry] = PaymentMethod.allCases.enumerated().flatMap { index, method in
        [
            entry("long-\(index)-paid", .payment, 1_234_567 + index, method),
            entry("long-\(index)-tip", .tip, 123_456, method),
            entry("long-\(index)-refund", .refund, 23_456, method),
        ]
    }

    /// The day's money page, read from the visits of the made-up salon.
    /// - Parameter isStale: The totals are on screen and reading them again fails.
    private static func dayMoney(
        _ visits: [VisitDetail] = busyMoney,
        daysAgo: Int = 0,
        isWaiting: Bool = false,
        fails failure: APIFailure? = nil,
        isStale: Bool = false,
        hasTwoLocations: Bool = false
    ) -> AnyView {
        let salon = SampleDay.salon()
        visits.forEach { salon.set($0) }
        if hasTwoLocations {
            let other = SalonLocation(id: "scene-location-2", name: "Salón Patitas de Mayagüez", timeZoneId: "America/Puerto_Rico")
            salon.set(locations: [SampleDay.location, other], staff: SampleDay.staff)
        }
        if let failure { salon.fail(.locations, with: failure) }
        let membership = DebugScene.ownerSalon
        let payments = ScriptedPayments(salon, me: membership.memberId)
        if isWaiting { payments.hold() }
        let session = DebugScene.session(DebugScene.person(salons: [membership]), salon: salon, desk: Desk(payments: payments))
        let model = DayMoneyModel(
            session: session,
            salon: membership,
            defaults: UserDefaults(suiteName: "scenes") ?? .standard,
            day: daysAgo > 0 ? TodayModel.serviceDate(at: SampleDay.at(12, daysAgo: daysAgo), in: SampleDay.location.timeZone) : nil
        )
        return AnyView(
            NavigationStack { DayMoneyView(model: model) }
                .task {
                    guard isStale else { return }
                    await model.load()
                    payments.fail(.dayMoney, with: .noAnswer)
                    await model.load()
                }
        )
    }

    // MARK: The answers

    private nonisolated static func cash(_ draft: inout PaymentDraft) {
        draft.choice = .paid(.cash)
        draft.tip = "8"
        draft.taker = .contact("scene-contact-3")
    }

    private nonisolated static func thirty(_ draft: inout PaymentDraft) {
        draft.choice = .paid(.cash)
        draft.amount = "30.00"
        draft.taker = .contact("scene-contact-3")
    }

    private nonisolated static func carla(_ draft: inout PaymentDraft) {
        draft.taker = .someoneElse
        draft.takerName = "Carla Nieves"
    }

    // MARK: What was saved and what was not

    private static let paid = PaymentsModel.Part.payment(sent(inFull))
    private static let tipped = PaymentsModel.Part.tip(sent(tip))
    private static let handOver = PaymentsModel.Part.handOver(NewRelease(contactId: "scene-contact-3", name: "Pedro Morales"))

    private static func plan(_ states: PaymentsModel.PlannedPart.State...) -> PaymentsModel.Plan {
        let parts = zip([paid, tipped, handOver], states).enumerated().map { index, pair in
            PaymentsModel.PlannedPart(part: pair.0, attempt: Attempt(key: "scene-try-\(index)", at: SampleDay.at(10, 48)), state: pair.1)
        }
        return PaymentsModel.Plan(job: .pickUp, parts: parts)
    }

    private static func noAnswer(_ part: PaymentsModel.PartKind, after saved: [PaymentsModel.Part] = []) -> PaymentsModel.Trouble {
        PaymentsModel.Trouble(part: part, cause: .failure(.noAnswer), isUnconfirmed: true, saved: saved)
    }

    private static func confirmed(_ parts: [PaymentsModel.Part], _ ids: [String], due: Int = 0) -> PaymentsModel.Confirmation {
        PaymentsModel.Confirmation(parts: parts, entryIds: ids, dueCents: due)
    }

    // MARK: The visit

    private static let frontDesk = Membership(
        businessId: DebugScene.sampleSalon.businessId,
        businessName: DebugScene.sampleSalon.businessName,
        memberId: SampleDay.andres.id,
        roles: Roles(frontDesk: true)
    )

    /// Bella, ready or already gone, with this money on the visit.
    private static func bella(_ entries: [MoneyEntry] = [], _ release: Release? = nil) -> VisitDetail {
        var detail = SampleDay.bellaInFull
        detail.contacts.append(
            VisitContact(id: "scene-contact-8", name: "Marta Morales", phone: "(787) 555-0136", isPrimary: false, mayPickUp: true)
        )
        let balance = Balance(charge: 5500, entries: entries)
        detail.visit.dueCents = balance.dueCents
        if release != nil {
            detail.visit.status = .completed
            detail.visit.statusSince = SampleDay.at(10, 48)
            detail.visit.steps = []
            detail.events.append(
                VisitEvent(id: "scene-event-gone", status: .completed, from: .ready, at: SampleDay.at(10, 48), actorId: SampleDay.andres.id)
            )
        }
        detail.money = VisitMoney(entries: entries, balance: balance, release: release)
        return detail
    }

    private static let longPerson = "María de los Ángeles Santiago-Betancourt de Rodríguez"

    private static func long(_ release: Release? = nil) -> VisitDetail {
        let entries = [
            entry(
                "long", .payment, 123_456, .bankTransfer,
                reference: "Transferencia Banco Popular, cuenta terminada en 0042, enviada por su hermana"
            ),
        ]
        var detail = bella(entries, release)
        detail.visit.petName = "Princesa Valentina de la Caridad"
        detail.visit.customerName = longPerson
        detail.visit.groomer = PersonRef(id: SampleDay.sonia.id, name: "Sonia Alejandra Rosario Maldonado")
        detail.contacts[0].name = longPerson
        detail.acceptedTotalCents = 246_912
        detail.visit.dueCents = 123_456
        detail.money?.balance.chargeCents = 246_912
        detail.money?.balance.dueCents = 123_456
        return detail
    }

    private static let longVisit = long(Release(name: longPerson, authorizedBy: "Sonia Alejandra Rosario Maldonado"))

    // MARK: The screens

    private static func scene(
        _ detail: VisitDetail,
        as membership: Membership = DebugScene.ownerSalon,
        _ set: (inout PaymentsModel.Start) -> Void = { _ in }
    ) -> AnyView {
        var start = PaymentsModel.Start()
        set(&start)
        let salon = SampleDay.salon()
        salon.set(detail)
        let payments = ScriptedPayments(salon, me: membership.memberId, isOwner: membership.roles.owner)
        return AnyView(
            DebugScene.visitScreen(detail.visit, as: membership, salon: salon, desk: Desk(clients: SampleDay.clients(), payments: payments), detail: detail, payments: start)
        )
    }

    private static func pickup(
        _ entries: [MoneyEntry],
        _ fill: (inout PaymentDraft) -> Void,
        _ set: (inout PaymentsModel.Start) -> Void = { _ in }
    ) -> AnyView {
        form(bella(entries), handsOver: true, fill, set)
    }

    private static func take(
        _ entries: [MoneyEntry],
        _ fill: (inout PaymentDraft) -> Void,
        _ set: (inout PaymentsModel.Start) -> Void = { _ in }
    ) -> AnyView {
        form(bella(entries, pedro), handsOver: false, fill, set)
    }

    private static func form(
        _ detail: VisitDetail,
        handsOver: Bool,
        _ fill: (inout PaymentDraft) -> Void,
        _ set: (inout PaymentsModel.Start) -> Void = { _ in }
    ) -> AnyView {
        var draft = PaymentDraft(detail, staff: SampleDay.staff, handsOver: handsOver)
        fill(&draft)
        return scene(detail) {
            $0.sheet = handsOver ? .pickUp : .takePayment
            $0.draft = draft
            set(&$0)
        }
    }

    private static func longPickup() -> AnyView {
        form(long(), handsOver: true) {
            $0.choice = .paid(.bankTransfer)
            $0.amount = "1,000.00"
            $0.tip = "234.56"
            $0.taker = .contact("scene-contact-3")
        }
    }

    private static func refund(_ amount: String, _ set: (inout PaymentsModel.Start) -> Void = { _ in }) -> AnyView {
        scene(bella([inFull, tip], pedro)) {
            var refund = RefundDraft(inFull, mostCents: 5500)
            refund.amount = amount
            $0.sheet = .refund(inFull.id)
            $0.refund = refund
            set(&$0)
        }
    }

    /// The same screen at its end, for what does not fit in one picture.
    private static func atEnd(_ screen: AnyView) -> AnyView {
        AnyView(screen.defaultScrollAnchor(.bottom).environment(\.moneySheetStartsAtEnd, true))
    }
}
#endif
