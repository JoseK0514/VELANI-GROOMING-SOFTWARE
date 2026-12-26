import Foundation

/// A service this pet can have now, at the salon's price for it.
struct OfferedService: Equatable, Identifiable, Sendable {
    let service: BookedService
    let isAddOn: Bool

    var id: String { service.id }
}

/// The price while staff and the client agree on it at the counter.
///
/// It starts from what was booked, or from what the client accepted before when
/// the price is agreed again. Services can be added and left out until the pet
/// is ready. A service quoted as a range can move inside that range and no
/// further, and an extra charge costs what the salon's price list says. What the
/// client accepted before stands when the list changes. Only an owner takes
/// something off.
///
/// For a pet that is ready, the services and extra charges stay as they were
/// accepted and the price can only go down.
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

    /// What an owner takes off, as typed.
    struct Discount: Equatable, Sendable {
        enum Way: Hashable, Sendable { case dollars, percent }

        var way: Way = .dollars
        var amount = ""
        /// Stays with the price in the visit's history.
        var reason = ""
    }

    /// Why a discount cannot be saved as it is typed.
    enum DiscountProblem: Equatable, Sendable {
        case notANumber, nothing, tooMuch, notLower, noReason
    }

    /// How far one tap moves a price that was quoted as a range.
    static let step = 500

    private(set) var services: [ServiceLine]
    /// The extra charges on the salon's price list. Until they are read, those accepted before.
    private(set) var surcharges: [Surcharge] = []
    /// The extra charges the client accepted before.
    private var agreed: [Surcharge] = []
    /// The ids of the extra charges that apply to this visit.
    private(set) var chosen: Set<String> = []
    var discount: Discount?
    /// True while the salon's services show in place of the prices.
    var isChoosing = false
    let people: [Accepter]
    var acceptedBy: Accepter
    var method: AcceptanceMethod = .inPerson
    /// True once the pet is ready.
    let onlyLowers: Bool
    /// What the client accepted before.
    let beforeCents: Int?
    /// What the salon offers this pet now. Nil until it is read.
    private var offered: [OfferedService]?
    /// The services on the visit, at the price each had when this opened.
    private let booked: [ServiceLine]
    /// What the client already paid and did not get back.
    private let keptCents: Int

    init(_ detail: VisitDetail) {
        var before: [String: Int] = [:]
        for line in detail.acceptedLines {
            switch line {
            case .service(let id, let cents):
                before[id] = cents
            case .surcharge(let id, let cents, let reason):
                chosen.insert(id)
                agreed.append(Surcharge(id: id, name: TwoNames(en: reason, es: reason), amountCents: cents))
            case .discount(let cents, let reason):
                discount = Discount(way: .dollars, amount: MoneyText.amount(-cents), reason: reason)
            }
        }
        surcharges = agreed
        booked = detail.services.map { ServiceLine(service: $0, cents: before[$0.id] ?? $0.fromCents) }
        services = booked
        onlyLowers = detail.visit.status == .ready
        beforeCents = detail.acceptedTotalCents
        keptCents = detail.money.map { $0.balance.paidCents - $0.balance.refundedCents } ?? 0
        if onlyLowers, discount == nil { discount = Discount() }
        let contacts = detail.contacts.map { Accepter(contactId: $0.id, name: $0.name) }
        people = contacts.isEmpty ? [Accepter(contactId: nil, name: detail.visit.customerName)] : contacts
        let main = detail.contacts.first(where: \.isPrimary).map { Accepter(contactId: $0.id, name: $0.name) }
        acceptedBy = main ?? people[0]
    }

    // MARK: Services

    /// Takes in what the salon offers this pet, once it is read.
    mutating func offer(_ list: [OfferedService]) { offered = list }

    /// Every service this pet can have, in the salon's order. One on the visit keeps the quote it was booked at.
    var offers: [OfferedService]? {
        guard let offered else { return nil }
        let gone = booked.filter { line in !offered.contains { $0.id == line.id } }
        return gone.map { OfferedService(service: $0.service, isAddOn: false) }
            + offered.map { OfferedService(service: onVisit($0.id)?.service ?? $0.service, isAddOn: $0.isAddOn) }
    }

    func has(_ id: String) -> Bool { services.contains { $0.id == id } }

    /// Adds a service or leaves it out. The last one stays: a visit is for something.
    mutating func toggleService(_ id: String) {
        guard let offers else { return }
        if has(id) {
            if services.count > 1 { services.removeAll { $0.id == id } }
            return
        }
        guard let offer = offers.first(where: { $0.id == id }) else { return }
        services.append(ServiceLine(service: offer.service, cents: onVisit(id)?.cents ?? offer.service.fromCents))
        let lines = services
        services = offers.compactMap { offer in lines.first { $0.id == offer.id } }
    }

    /// True when the services are not the ones on the visit.
    var changesServices: Bool { Set(services.map(\.id)) != Set(booked.map(\.id)) }

    /// Taking away from what was agreed is the owner's call. Main services may
    /// change for others that cost as much together, and anyone may leave out an
    /// add-on. Everything else stays for as much or more.
    var needsOwner: Bool {
        let addOns = Set((offers ?? []).filter(\.isAddOn).map(\.id))
        func mains(_ lines: [ServiceLine]) -> Int {
            lines.filter { !addOns.contains($0.id) }.reduce(0) { $0 + $1.cents }
        }
        let lowersAddOn = booked.contains { line in
            addOns.contains(line.id) && services.contains { $0.id == line.id && $0.cents < line.cents }
        }
        return mains(services) < mains(booked) || lowersAddOn || agreed.contains { !chosen.contains($0.id) }
    }

    private func onVisit(_ id: String) -> ServiceLine? { booked.first { $0.id == id } }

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

    // MARK: Extra charges

    /// Takes in the salon's price list, once it is read. The charges accepted
    /// before stay at their price, also when the salon stopped using one. When
    /// the pet is ready they are the only ones.
    mutating func list(_ charges: [Surcharge]) {
        let named = agreed.map { one in
            Surcharge(id: one.id, name: charges.first { $0.id == one.id }?.name ?? one.name, amountCents: one.amountCents)
        }
        guard !onlyLowers else {
            surcharges = named
            return
        }
        let listed = charges.map { charge in named.first { $0.id == charge.id } ?? charge }
        surcharges = listed + named.filter { one in !charges.contains { $0.id == one.id } }
    }

    func includes(_ surcharge: Surcharge) -> Bool { chosen.contains(surcharge.id) }

    mutating func toggle(_ surcharge: Surcharge) {
        if chosen.contains(surcharge.id) {
            chosen.remove(surcharge.id)
        } else {
            chosen.insert(surcharge.id)
        }
    }

    // MARK: The total

    private var servicesCents: Int { services.reduce(0) { $0 + $1.cents } }

    /// The price before anything is taken off.
    var subtotalCents: Int {
        servicesCents + surcharges.filter { chosen.contains($0.id) }.reduce(0) { $0 + $1.amountCents }
    }

    /// The discount as typed, in cents. A percent is of the services and the extra charges together.
    private var typedCents: Int {
        guard let discount, let typed = MoneyText.cents(discount.amount) else { return 0 }
        // "12.5" percent is read the way "12.50" dollars is, as hundredths.
        return discount.way == .dollars ? typed : (subtotalCents * typed + 5000) / 10_000
    }

    /// What the discount takes off, in cents. One that is more than the price takes nothing off until it is corrected.
    var discountCents: Int { typedCents > subtotalCents ? 0 : typedCents }

    var discountProblem: DiscountProblem? {
        guard let discount else { return nil }
        if MoneyText.cents(discount.amount) == nil { return .notANumber }
        if typedCents == 0 { return .nothing }
        if typedCents > subtotalCents { return .tooMuch }
        if onlyLowers, let beforeCents, totalCents >= beforeCents { return .notLower }
        return Self.trimmed(discount.reason).isEmpty ? .noReason : nil
    }

    var totalCents: Int { subtotalCents - discountCents }

    /// What the client gets back when they already paid more than this.
    var giveBackCents: Int { max(0, keptCents - totalCents) }

    private static func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// What goes to the server: the services, the chosen extras in the price list's order, then the discount.
    func accepted(in language: AppLanguage) -> AcceptedPrice {
        var lines: [AcceptedPrice.Line] = services.map { .service(id: $0.id, cents: $0.cents) }
        lines += surcharges.filter { chosen.contains($0.id) }.map {
            .surcharge(id: $0.id, cents: $0.amountCents, reason: $0.name.text(in: language))
        }
        if let discount, discountCents > 0 {
            lines.append(.discount(cents: -discountCents, reason: Self.trimmed(discount.reason)))
        }
        return AcceptedPrice(lines: lines, contactId: acceptedBy.contactId, acceptedBy: acceptedBy.name, method: method)
    }
}
