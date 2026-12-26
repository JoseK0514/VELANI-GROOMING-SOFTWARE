#if DEBUG
import SwiftUI

/// Pictures of a price with its services and discounts, and of a ready pet
/// that goes back. List each name in `ios/scripts/scenes/visits.txt` too, so a
/// build photographs it.
@MainActor
enum VisitScenes {
    static let all: [String: () -> AnyView] = [
        // The button was pressed before anyone was chosen.
        "visitPriceMissing": { priced(SampleDay.maxInFull, .price) { $0.asks = 1 } },
        // Everything is answered, and what the button records is said over it.
        "visitPriceFilled": { priced(SampleDay.maxInFull, .price, agreed) },
        "visitPriceOutside": {
            priced(SampleDay.maxInFull, .price) {
                agreed(&$0)
                $0.type("75.00", for: "scene-groom")
            }
        },
        "visitPriceNotConfirmed": { priced(SampleDay.maxInFull, .price, trouble: priceLost, agreed) },
        // The visit was read after the answer was lost, and the price is not on it.
        "visitPriceNotSaved": {
            priced(SampleDay.maxInFull, .price, trouble: VisitModel.Trouble(work: .savingPrice, failure: .noAnswer, checked: .notThere), agreed)
        },
        // The sheet was closed while nobody knows whether the price was saved.
        "visitNotConfirmed": { visit(SampleDay.maxInFull, trouble: priceLost) },
        "visitChecking": { visit(SampleDay.maxInFull, trouble: priceLost, isChecking: true) },
        // The salon saves the next step and its answer is lost.
        "visitLosesAnswer": { visit(SampleDay.maxInFull, loses: 1) },
        "visitUnsigned": { visit(SampleDay.maxUnsigned) },
        "visitOtherLuna": { visit(SampleDay.otherLunaInFull) },
        // Services picked from the salon's list while the price is agreed.
        "visitPriceServices": {
            priced(SampleDay.maxInFull, .price) {
                $0.isChoosing = true
                $0.toggleService("scene-nails")
            }
        },
        // Front desk swaps the full groom for a bath, which costs less than what was agreed.
        "visitPriceNeedsOwner": {
            priced(SampleDay.maxInFull, .price, as: frontDesk) {
                $0.isChoosing = true
                $0.toggleService("scene-bath")
                $0.toggleService("scene-groom")
            }
        },
        "visitPriceDiscount": {
            priced(SampleDay.maxInFull, .price) { $0.discount = .init(way: .percent, amount: "10", reason: "Décima visita") }
        },
        "visitPriceTooMuch": {
            priced(SampleDay.maxInFull, .price) { $0.discount = .init(way: .dollars, amount: "80", reason: "") }
        },
        // An owner's discount stays while front desk agrees the price again.
        "visitPriceKeepsDiscount": { priced(tobyDiscounted, .price, as: frontDesk) { _ in } },
        "visitLowerPrice": { priced(bellaPaid, .lowerPrice) { _ in } },
        "visitLowerPriceFilled": {
            priced(bellaPaid, .lowerPrice) { $0.discount = .init(way: .dollars, amount: "10", reason: "Esperó demasiado") }
        },
        "visitGiveBack": {
            var lowered = bellaPaid
            lowered.acceptedTotalCents = 6000
            lowered.money?.balance.chargeCents = 6000
            return visit(lowered, done: .loweringPrice)
        },
        "visitReturn": { visit(SampleDay.bellaInFull, opening: .returning) },
    ]

    private static let priceLost = VisitModel.Trouble(work: .savingPrice, failure: .noAnswer)

    /// María says yes at the counter.
    private nonisolated static func agreed(_ draft: inout PriceDraft) {
        draft.type("52.50", for: "scene-groom")
        draft.acceptedBy = draft.people[0]
        draft.method = .inPerson
    }

    private static let frontDesk = Membership(
        businessId: DebugScene.sampleSalon.businessId,
        businessName: DebugScene.sampleSalon.businessName,
        memberId: SampleDay.andres.id,
        roles: Roles(frontDesk: true)
    )

    private static let groomAccepted = AcceptedPrice.Line.service(id: "scene-groom", cents: 5500)

    /// Bella with an extra charge on her price, and all of it paid before the owner lowers it.
    private static let bellaPaid: VisitDetail = {
        let entries = [
            MoneyEntry(
                id: "scene-paid", kind: .payment, cents: 7000, method: .card, reference: nil, tipForId: nil, answersId: nil,
                byId: SampleDay.andres.id, at: SampleDay.at(10, 46)
            ),
        ]
        var detail = SampleDay.bellaInFull
        detail.visit.dueCents = 0
        detail.acceptedTotalCents = 7000
        detail.acceptedLines = [groomAccepted, .surcharge(id: "scene-extra-1", cents: 1500, reason: "Matting")]
        detail.money = VisitMoney(entries: entries, balance: Balance(charge: 7000, entries: entries))
        return detail
    }()

    /// Toby, whose owner already took something off.
    private static let tobyDiscounted: VisitDetail = {
        var detail = SampleDay.tobyInFull
        detail.visit.dueCents = 5000
        detail.acceptedTotalCents = 5000
        detail.acceptedLines = [groomAccepted, .discount(cents: -500, reason: "Décima visita")]
        return detail
    }()

    /// A visit whose price sheet opens already filled in.
    private static func priced(
        _ detail: VisitDetail, _ sheet: VisitSheet, as salon: Membership = DebugScene.ownerSalon, trouble: VisitModel.Trouble? = nil,
        _ fill: (inout PriceDraft) -> Void
    ) -> AnyView {
        var draft = PriceDraft(detail)
        draft.list(SampleDay.surcharges)
        draft.offer(BookingSample.offers)
        fill(&draft)
        return visit(detail, as: salon, trouble: trouble, opening: sheet, price: draft)
    }

    private static func visit(
        _ detail: VisitDetail,
        as salon: Membership = DebugScene.ownerSalon,
        done: VisitModel.Work? = nil,
        trouble: VisitModel.Trouble? = nil,
        isChecking: Bool = false,
        loses answers: Int = 0,
        opening sheet: VisitSheet? = nil,
        price: PriceDraft? = nil
    ) -> AnyView {
        let scripted = SampleDay.salon()
        scripted.set(detail)
        scripted.loseAnswers(answers)
        let desk = Desk(clients: SampleDay.clients(), booking: ScriptedBooking(BookingScenes.script()))
        let session = DebugScene.session(DebugScene.person(salons: [salon]), salon: scripted, desk: desk)
        return AnyView(NavigationStack {
            VisitView(
                model: VisitModel(
                    session: session,
                    salon: salon,
                    visitId: detail.visit.id,
                    detail: detail,
                    done: done,
                    trouble: trouble,
                    isChecking: isChecking,
                    surcharges: SampleDay.surcharges,
                    offers: BookingSample.offers
                ),
                zone: SampleDay.location.timeZone,
                staff: SampleDay.staff,
                onOpen: { _ in },
                opening: sheet,
                price: price,
                settles: false
            )
        })
    }
}
#endif
