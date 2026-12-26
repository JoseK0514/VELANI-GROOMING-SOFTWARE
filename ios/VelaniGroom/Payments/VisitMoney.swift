import Foundation

/// Money recorded on a visit. The app writes down what was paid. It never charges anyone.

enum PaymentKind: Equatable, Codable, Sendable {
    case payment
    case deposit
    case tip
    case refund
    case reversal
}

enum PaymentMethod: CaseIterable, Hashable, Codable, Sendable {
    case cash
    case athMovil
    case card
    case bankTransfer
    case check
    case other

    /// The ways most clients pay here, shown first and large.
    static let main: [PaymentMethod] = [.athMovil, .cash, .card]
    static let others: [PaymentMethod] = [.bankTransfer, .check, .other]
}

/// One line of money on a visit. Lines are added and never changed.
struct MoneyEntry: Equatable, Identifiable, Sendable {
    let id: String
    var kind: PaymentKind
    var cents: Int
    var method: PaymentMethod
    var reference: String?
    /// For a tip: the staff member it belongs to.
    var tipForId: String?
    /// For a refund or a reversal: the entry it answers.
    var answersId: String?
    var byId: String
    var at: Date
}

/// The totals as the server works them out.
struct Balance: Equatable, Sendable {
    var chargeCents = 0
    var paidCents = 0
    var tipCents = 0
    var refundedCents = 0
    var dueCents = 0
}

/// Who took the pet.
struct Release: Equatable, Sendable {
    var name: String
    /// Set when the household's list did not already allow this person.
    var authorizedBy: String?
}

struct VisitMoney: Equatable, Sendable {
    /// Oldest first, undone ones included.
    var entries: [MoneyEntry] = []
    var balance = Balance()
    var release: Release?

    /// The entry that undid this one, when there is one.
    func undo(of entry: MoneyEntry) -> MoneyEntry? {
        entries.first { $0.kind == .reversal && $0.answersId == entry.id }
    }

    /// What the visit lists: every entry but the reversals, which show on the entry they undid.
    var listed: [MoneyEntry] { entries.filter { $0.kind != .reversal } }

    /// The entries that count.
    var standing: [MoneyEntry] { listed.filter { undo(of: $0) == nil } }

    /// How much of a payment or a deposit can still go back to the client.
    func refundable(_ entry: MoneyEntry) -> Int {
        guard entry.kind == .payment || entry.kind == .deposit, undo(of: entry) == nil else { return 0 }
        let returned = standing
            .filter { $0.kind == .refund && $0.answersId == entry.id }
            .reduce(0) { $0 + $1.cents }
        return max(0, min(entry.cents - returned, balance.paidCents - balance.refundedCents))
    }

    /// What the client paid beyond a price that went down, and has not got back.
    var overpaidCents: Int { max(0, balance.paidCents - balance.refundedCents - balance.chargeCents) }

    enum UndoRule: Equatable, Sendable {
        case yes
        case no
        case refundFirst
    }

    /// Whether this person can undo an entry now. Money that was given back must be undone first, refund before payment.
    func undoRule(_ entry: MoneyEntry, isOwner: Bool) -> UndoRule {
        if entry.kind == .reversal || undo(of: entry) != nil { return .no }
        if entry.kind == .refund { return isOwner ? .yes : .no }
        if entry.kind == .tip { return .yes }
        let isNamed = standing.contains { $0.kind == .refund && $0.answersId == entry.id }
        return isNamed || balance.paidCents - entry.cents < balance.refundedCents ? .refundFirst : .yes
    }
}

/// Money received in one way on one day. The net is payments and tips less refunds, so it can be below zero.
struct DayMethod: Equatable, Identifiable, Sendable {
    var method: PaymentMethod
    var paymentCents: Int
    var tipCents: Int
    var refundCents: Int
    var netCents: Int
    var id: PaymentMethod { method }
}

/// What a location received on one day, by the way it was paid.
struct DayMoney: Equatable, Sendable {
    /// Only the ways of paying that were used.
    var methods: [DayMethod]
    var netCents: Int

    /// Cash first, because the drawer is what a person counts.
    var inCountingOrder: [DayMethod] {
        PaymentMethod.allCases.compactMap { method in methods.first { $0.method == method } }
    }
}

enum MoneyText {
    /// The cents a person typed. Nothing typed is nothing, and text that is not
    /// an amount is nil. A comma is read the way people write it: "1,250" is
    /// thousands and "12,50" is cents.
    static func cents(_ text: String) -> Int? {
        var plain = text.filter { !$0.isWhitespace && $0 != "$" }
        if plain.isEmpty { return 0 }
        if plain.wholeMatch(of: #/[0-9]+,[0-9]{1,2}/#) != nil {
            plain = plain.replacingOccurrences(of: ",", with: ".")
        } else if plain.wholeMatch(of: #/[0-9]{1,3}(,[0-9]{3})+(\.[0-9]*)?/#) != nil {
            plain = plain.replacingOccurrences(of: ",", with: "")
        }
        guard plain != ".", let parts = plain.wholeMatch(of: #/([0-9]{0,7})(?:\.([0-9]{0,2}))?/#) else { return nil }
        let whole = Int(parts.1) ?? 0
        let rest = String(parts.2 ?? "").padding(toLength: 2, withPad: "0", startingAt: 0)
        return whole * 100 + (Int(rest) ?? 0)
    }

    /// "55.00", ready to be typed over.
    static func amount(_ cents: Int) -> String {
        let rest = cents % 100
        return "\(cents / 100).\(rest < 10 ? "0" : "")\(rest)"
    }

    /// Card numbers are never kept. A card has 13 digits or more, so that many
    /// in a row, with spaces, dots or dashes between them or not, is refused.
    static func looksLikeCard(_ text: String) -> Bool {
        text.firstMatch(of: #/(?:[0-9][\s.\-\u{2010}-\u{2015}]*){13}/#) != nil
    }
}
