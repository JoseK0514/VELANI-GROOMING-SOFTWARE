import Foundation

/// The pickup screen while staff fill it in: what is owed, how it was paid,
/// the tip and who takes the pet. The same draft takes a payment on a visit
/// that was already picked up, without the part about who takes the pet.
struct PaymentDraft: Equatable, Sendable {
    /// What a person answers to "How they paid". A pet can also go home with the money still owed.
    enum Choice: Hashable, Sendable {
        case paid(PaymentMethod)
        case later
    }

    enum Taker: Hashable, Sendable {
        case contact(String)
        /// Anyone the household did not list for pickup.
        case someoneElse
    }

    enum AmountProblem: Equatable, Sendable {
        case notAnAmount
        case nothing
        case moreThanOwed
    }

    /// The first thing still missing before anything can be saved.
    enum Need: Equatable, Sendable {
        case method, amount, reference, tip, tipFor, tipMethod, taker, takerName, authorizedBy
    }

    struct Person: Equatable, Identifiable, Sendable {
        let id: String
        let name: String
    }

    var choice: Choice?
    var amount: String
    var reference = ""
    var tip = ""
    var tipFor: String?
    /// How the tip was paid, when it was not paid the way the rest was.
    var tipMethod: PaymentMethod?
    var taker: Taker?
    var takerName = ""
    var authorizedBy = ""
    /// How many times staff pressed the button with something missing. Nothing is asked for before the first.
    var asks = 0
    /// Staff opened the ways to pay that few clients use.
    var hasOtherWaysOpen = false

    let petName: String
    let chargeCents: Int
    let dueCents: Int
    /// What the amount owed is made of, as it stood when the screen opened. A refund is in it only when that money is owed again.
    let counted: [MoneyEntry]
    let takers: [Person]
    let staff: [StaffMember]
    let handsOver: Bool

    init(_ detail: VisitDetail, staff: [StaffMember], handsOver: Bool) {
        petName = detail.visit.petName
        dueCents = detail.visit.dueCents
        chargeCents = detail.money?.balance.chargeCents ?? detail.acceptedTotalCents ?? detail.visit.dueCents
        let owesRefund = dueCents > max(0, chargeCents - (detail.money?.balance.paidCents ?? 0))
        counted = (detail.money?.standing ?? []).filter { $0.kind != .tip && ($0.kind != .refund || owesRefund) }
        amount = MoneyText.amount(detail.visit.dueCents)
        takers = detail.contacts.filter(\.mayPickUp).map { Person(id: $0.id, name: $0.name) }
        if takers.isEmpty { taker = .someoneElse }
        // A tip goes to the pet's groomer. Someone who left the salon can no longer receive one.
        if let groomer = detail.visit.groomer?.id, staff.isEmpty || staff.contains(where: { $0.id == groomer }) {
            tipFor = groomer
        }
        self.staff = staff
        self.handsOver = handsOver
    }

    /// The same answers over a visit that was read again. What was typed about money starts over from what is owed now.
    func over(_ detail: VisitDetail) -> PaymentDraft {
        var next = PaymentDraft(detail, staff: staff, handsOver: handsOver)
        next.tip = tip
        next.tipFor = tipFor
        next.tipMethod = tipMethod
        next.taker = taker ?? next.taker
        next.takerName = takerName
        next.authorizedBy = authorizedBy
        return next
    }

    private var method: PaymentMethod? {
        guard dueCents > 0, case .paid(let method) = choice else { return nil }
        return method
    }

    /// True once staff said the client pays something now.
    var paysNow: Bool { method != nil }

    var amountCents: Int { paysNow ? MoneyText.cents(amount) ?? 0 : 0 }

    var amountProblem: AmountProblem? {
        paysNow ? Self.problem(amount, most: dueCents) : nil
    }

    static func problem(_ text: String, most: Int) -> AmountProblem? {
        guard let cents = MoneyText.cents(text) else { return .notAnAmount }
        if cents == 0 { return .nothing }
        return cents > most ? .moreThanOwed : nil
    }

    /// The ways few clients use show once they are asked for, or when one of them is chosen.
    var showsOtherWays: Bool {
        if hasOtherWaysOpen { return true }
        guard case .paid(let method) = choice else { return false }
        return PaymentMethod.others.contains(method)
    }

    /// Cash has no reference to write down.
    var asksReference: Bool { method != nil && method != .cash }

    var hasCardNumber: Bool { asksReference && MoneyText.looksLikeCard(reference) }

    var tipCents: Int { MoneyText.cents(tip) ?? 0 }

    var isTipWrong: Bool { MoneyText.cents(tip) == nil }

    /// A tip is paid the way the rest was, until staff say otherwise.
    var tipPaidWith: PaymentMethod? { tipMethod ?? method }

    /// What the client still owes once this payment is saved.
    var leftCents: Int { max(0, dueCents - amountCents) }

    var collectCents: Int { amountCents + tipCents }

    private var moneyNeed: Need? {
        if dueCents > 0, choice == nil { return .method }
        if amountProblem != nil { return .amount }
        return hasCardNumber ? .reference : nil
    }

    var need: Need? {
        if let moneyNeed { return moneyNeed }
        if isTipWrong { return .tip }
        if tipCents > 0 {
            if tipFor == nil { return .tipFor }
            if tipPaidWith == nil { return .tipMethod }
        }
        guard handsOver else { return collectCents > 0 ? nil : .tip }
        switch taker {
        case nil: return .taker
        case .contact: return nil
        case .someoneElse:
            if Self.trimmed(takerName).isEmpty { return .takerName }
            return Self.trimmed(authorizedBy).isEmpty ? .authorizedBy : nil
        }
    }

    /// What the screen asks for, beside the field it is about.
    var missing: Need? { asks > 0 ? need : nil }

    /// Part of what is owed can be saved first, and the rest paid another way.
    var canAddAnother: Bool { handsOver && paysNow && moneyNeed == nil && leftCents > 0 }

    var payment: NewEntry? {
        guard let method, amountProblem == nil else { return nil }
        let written = asksReference ? Self.trimmed(reference) : ""
        return NewEntry(kind: .payment, cents: amountCents, method: method, reference: written.isEmpty ? nil : written)
    }

    var tipEntry: NewEntry? {
        guard tipCents > 0, let tipPaidWith, let tipFor else { return nil }
        return NewEntry(kind: .tip, cents: tipCents, method: tipPaidWith, tipForId: tipFor)
    }

    var release: NewRelease? {
        guard handsOver else { return nil }
        switch taker {
        case nil: return nil
        case .someoneElse: return NewRelease(name: Self.trimmed(takerName), authorizedBy: Self.trimmed(authorizedBy))
        case .contact(let id):
            return takers.first { $0.id == id }.map { NewRelease(contactId: $0.id, name: $0.name) }
        }
    }

    private static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// A refund while the owner writes it. It returns money from one entry.
struct RefundDraft: Equatable, Sendable {
    let entry: MoneyEntry
    let mostCents: Int
    var amount: String
    var method: PaymentMethod
    /// How many times the button was pressed with an amount that cannot be returned.
    var asks = 0

    /// - Parameter startCents: The amount it opens with. All that can be returned when nothing says less.
    init(_ entry: MoneyEntry, mostCents: Int, startCents: Int? = nil) {
        self.entry = entry
        self.mostCents = mostCents
        amount = MoneyText.amount(startCents ?? mostCents)
        method = entry.method
    }

    var cents: Int { MoneyText.cents(amount) ?? 0 }

    var problem: PaymentDraft.AmountProblem? { PaymentDraft.problem(amount, most: mostCents) }

    var refund: NewEntry { NewEntry(kind: .refund, cents: cents, method: method, answersId: entry.id) }
}
