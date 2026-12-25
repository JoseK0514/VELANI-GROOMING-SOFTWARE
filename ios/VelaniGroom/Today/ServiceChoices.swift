import SwiftUI

/// Every service this pet can have, with the ones on the visit chosen.
struct ServiceChoices: View {
    let visit: VisitModel
    @Binding var draft: PriceDraft

    var body: some View {
        if let offers = draft.offers {
            RowCard {
                ForEach(Array(offers.enumerated()), id: \.element.id) { index, offer in
                    if index > 0 { EntryDivider() }
                    PickRow(
                        title: offer.service.name.text(in: .current),
                        value: DayWords.price(from: offer.service.fromCents, to: offer.service.toCents),
                        isChosen: draft.has(offer.id)
                    ) {
                        draft.toggleService(offer.id)
                    }
                }
            }
        } else if let failure = visit.offersFailure {
            UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await visit.loadOffers() } }
        } else {
            HeldChoices(count: 3, label: "Getting the services")
        }
    }
}

extension View {
    /// Hands a draft what the salon offers this pet, as soon as it is read.
    func offering(_ visit: VisitModel, to draft: Binding<PriceDraft>) -> some View {
        onChange(of: visit.offers, initial: true) { _, offers in
            if let offers { draft.wrappedValue.offer(offers) }
        }
    }
}
