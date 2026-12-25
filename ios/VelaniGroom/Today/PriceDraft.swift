import Foundation

/// The price while staff and the client agree on it at the counter.
///
/// It starts from what was booked, or from what the client accepted before when
/// the price is agreed again. A service quoted as a range can move inside that
/// range and no further, and an extra charge costs what the salon's price
/// list says, so nothing here needs an owner's approval.
struct PriceDraft: Equatable, Sendable {
    struct ServiceLine: Equatable, Identifiable, Sendable {
        let service: BookedService
        var cents: Int

        var id: String { service.id }
        /// A service with one price has nothing to adjust.
        var isRange: Bool { service.toCents > service.fromCents }
    }

    /// Someone who can say yes to the price.
    struct Accepter: Equatable, Identifiable, Sendable {
        /// The contact's id. Nil for the client's name when the household lists no contact.
        let contactId: String?
        let name: String

        var id: String { contactId ?? name }
    }

    /// How far one tap moves a price that was quoted as a range.
    static let step = 500

    private(set) var services: [ServiceLine]
    /// The extra charges on the salon's price list. Until they are read, those accepted before.
    var surcharges: [Surcharge] = []
    /// The ids of the extra charges that apply to this visit.
    private(set) var chosen: Set<String> = []
    let people: [Accepter]
    var acceptedBy: Accepter
    var method: AcceptanceMethod = .inPerson

    init(_ detail: VisitDetail) {
        var before: [String: Int] = [:]
        for line in detail.acceptedLines {
            switch line {
            case .service(let id, let cents):
                before[id] = cents
            case .surcharge(let id, let cents, let reason):
                chosen.insert(id)
                surcharges.append(Surcharge(id: id, name: TwoNames(en: reason, es: reason), amountCents: cents))
            }
        }
        services = detail.services.map { ServiceLine(service: $0, cents: before[$0.id] ?? $0.fromCents) }
        let contacts = detail.contacts.map { Accepter(contactId: $0.id, name: $0.name) }
        people = contacts.isEmpty ? [Accepter(contactId: nil, name: detail.visit.customerName)] : contacts
        let main = detail.contacts.first(where: \.isPrimary).map { Accepter(contactId: $0.id, name: $0.name) }
        acceptedBy = main ?? people[0]
    }

    var totalCents: Int {
        services.reduce(0) { $0 + $1.cents } + surcharges.filter { chosen.contains($0.id) }.reduce(0) { $0 + $1.amountCents }
    }

    func canRaise(_ id: String) -> Bool {
        services.first { $0.id == id }.map { $0.cents < $0.service.toCents } ?? false
    }

    func canLower(_ id: String) -> Bool {
        services.first { $0.id == id }.map { $0.cents > $0.service.fromCents } ?? false
    }

    mutating func raise(_ id: String) { move(id, by: Self.step) }
    mutating func lower(_ id: String) { move(id, by: -Self.step) }

    private mutating func move(_ id: String, by cents: Int) {
        guard let index = services.firstIndex(where: { $0.id == id }) else { return }
        let service = services[index].service
        services[index].cents = min(service.toCents, max(service.fromCents, services[index].cents + cents))
    }

    func includes(_ surcharge: Surcharge) -> Bool { chosen.contains(surcharge.id) }

    mutating func toggle(_ surcharge: Surcharge) {
        if chosen.contains(surcharge.id) {
            chosen.remove(surcharge.id)
        } else {
            chosen.insert(surcharge.id)
        }
    }

    /// What goes to the server: every booked service, then the chosen extras in the price list's order.
    func accepted(in language: AppLanguage) -> AcceptedPrice {
        AcceptedPrice(
            lines: services.map { .service(id: $0.id, cents: $0.cents) }
                + surcharges.filter { chosen.contains($0.id) }.map {
                    .surcharge(id: $0.id, cents: $0.amountCents, reason: $0.name.text(in: language))
                },
            contactId: acceptedBy.contactId,
            acceptedBy: acceptedBy.name,
            method: method
        )
    }
}
