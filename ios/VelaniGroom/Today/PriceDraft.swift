import Foundation

/// The price while staff and the client agree on it at the counter.
///
/// It starts from what was booked, or from what the client accepted before when
/// the price is agreed again. Services can be added and left out until the pet
/// is ready. A service quoted as a range can move inside that range and no
/// further, and an extra charge costs what the salon's price list says. What the
/// client accepted before stands when the list changes. Only an owner takes
/// something off.
///
/// Who accepts and how is chosen each time. A household with one person has
/// nobody else to choose, so that person is suggested. How they accepted never is.
///
/// For a pet that is ready, the services and extra charges stay as they were
/// accepted and the price can only go down.
struct PriceDraft: Equatable, Sendable {
    struct ServiceLine: Equatable, Codable, Identifiable, Sendable {
        let service: BookedService
        var cents: Int

        var id: String { service.id }
        /// A service with one price has nothing to adjust.
        var isRange: Bool { service.toCents > service.fromCents }
    }

    /// Someone who can say yes to the price.
    struct Accepter: Equatable, Codable, Identifiable, Sendable {
        /// The contact's id. Nil for the client's name when the household lists no contact.
        let contactId: String?
        let name: String

        var id: String { contactId ?? name }
    }

    /// What an owner takes off, as typed.
    struct Discount: Equatable, Codable, Sendable {
        enum Way: Hashable, Codable, Sendable { case dollars, percent }

        var way: Way = .dollars
        var amount = ""
        /// Stays with the price in the visit's history.
        var reason = ""
    }

    /// Why a discount cannot be saved as it is typed.
    enum DiscountProblem: Equatable, Sendable {
        case notANumber, nothing, tooMuch, notLower, noReason
    }

    /// Why a price typed for a service cannot be used.
    enum AmountProblem: Equatable, Sendable {
        case notANumber, outsideQuote
    }

    /// The first thing still missing before the price can be sent.
    enum Need: Hashable, Sendable {
        case amount, discount, person, method
    }

    /// What a draft was made over. A visit that changed since starts a new one.
    struct Base: Equatable, Codable, Sendable {
        let onlyLowers: Bool
        let beforeCents: Int?
        let booked: [ServiceLine]
    }

    /// A draft as this phone keeps it while the person does something else.
    struct Kept: Equatable, Codable, Sendable {
        let base: Base
        var services: [ServiceLine]
        /// The extra charges chosen, with their names and prices, so the total stands before the list is read again.
        var extras: [Surcharge]
        var discount: Discount?
        var acceptedBy: Accepter?
        var method: AcceptanceMethod?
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
    var acceptedBy: Accepter?
    var method: AcceptanceMethod?
    /// How many times the button was pressed with something missing. Nothing is asked for before the first.
    var asks = 0
    /// True once the pet is ready.
    let onlyLowers: Bool
    /// What the client accepted before.
    let beforeCents: Int?
    /// What the salon offers this pet now, at its price for it. Nil until it is read.
    private var offered: [BookedService]?
    /// The services on the visit, at the price each had when this opened.
    private let booked: [ServiceLine]
    /// What the client already paid and did not get back.
    private let keptCents: Int
    /// What was typed for a service, as typed.
    private var typed: [String: String] = [:]

    init(_ detail: VisitDetail, kept: Kept? = nil) {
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
        if people.count == 1 { acceptedBy = people[0] }
        if let kept, kept.base == base { restore(kept) }
    }

    // MARK: Kept while the person does something else

    private var base: Base { Base(onlyLowers: onlyLowers, beforeCents: beforeCents, booked: booked) }

    var kept: Kept {
        Kept(
            base: base, services: services, extras: surcharges.filter { chosen.contains($0.id) },
            discount: discount, acceptedBy: acceptedBy, method: method
        )
    }

    private mutating func restore(_ kept: Kept) {
        services = kept.services
        chosen = Set(kept.extras.map(\.id))
        surcharges = agreed + kept.extras.filter { extra in !agreed.contains { $0.id == extra.id } }
        discount = kept.discount
        // Someone may have left the household since.
        acceptedBy = people.first { $0 == kept.acceptedBy } ?? acceptedBy
        method = kept.method
    }

    // MARK: Services

    /// Takes in what the salon offers this pet, once it is read.
    mutating func offer(_ list: [BookedService]) { offered = list }

    /// Every service this pet can have, in the salon's order. One on the visit keeps the quote it was booked at.
    var offers: [BookedService]? {
        guard let offered else { return nil }
        let gone = booked.filter { line in !offered.contains { $0.id == line.id } }
        return gone.map(\.service) + offered.map { onVisit($0.id)?.service ?? $0 }
    }

    func has(_ id: String) -> Bool { services.contains { $0.id == id } }

    /// Adds a service or leaves it out. The last one stays: a visit is for something.
    mutating func toggleService(_ id: String) {
        guard let offers else { return }
        if has(id) {
            typed[id] = nil
            if services.count > 1 { services.removeAll { $0.id == id } }
            return
        }
        guard let offer = offers.first(where: { $0.id == id }) else { return }
        services.append(ServiceLine(service: offer, cents: onVisit(id)?.cents ?? offer.fromCents))
        let lines = services
        services = offers.compactMap { offer in lines.first { $0.id == offer.id } }
    }

    /// True when the services are not the ones on the visit.
    var changesServices: Bool { Set(services.map(\.id)) != Set(booked.map(\.id)) }

    /// Taking away from what was agreed is the owner's call. Main services may
    /// change for others that cost as much together, and anyone may leave out an
    /// add-on. Everything else stays for as much or more.
    var needsOwner: Bool {
        func mains(_ lines: [ServiceLine]) -> Int {
            lines.filter { !$0.service.isAddOn }.reduce(0) { $0 + $1.cents }
        }
        let lowers = services.contains { line in onVisit(line.id).map { line.cents < $0.cents } ?? false }
        return mains(services) < mains(booked) || lowers || agreed.contains { !chosen.contains($0.id) }
    }

    private func onVisit(_ id: String) -> ServiceLine? { booked.first { $0.id == id } }

    func canRaise(_ id: String) -> Bool {
        services.first { $0.id == id }.map { $0.cents < $0.service.toCents } ?? false
    }

    func canLower(_ id: String) -> Bool {
        services.first { $0.id == id }.map { $0.cents > $0.service.fromCents } ?? false
    }

    /// What the field of a service shows: what was typed, or the price it stands at.
    func typedText(_ id: String) -> String {
        typed[id] ?? MoneyText.amount(services.first { $0.id == id }?.cents ?? 0)
    }

    /// The exact price of a service. One outside its quote stays on the field and changes nothing.
    mutating func type(_ text: String, for id: String) {
        guard let index = services.firstIndex(where: { $0.id == id }), text != typedText(id) else { return }
        typed[id] = text
        let service = services[index].service
        if let cents = MoneyText.cents(text), cents >= service.fromCents, cents <= service.toCents { services[index].cents = cents }
    }

    func amountProblem(_ id: String) -> AmountProblem? {
        guard let text = typed[id], let service = services.first(where: { $0.id == id })?.service else { return nil }
        guard let cents = MoneyText.cents(text) else { return .notANumber }
        return cents < service.fromCents || cents > service.toCents ? .outsideQuote : nil
    }

    mutating func raise(_ id: String) { move(id, by: Self.step) }
    mutating func lower(_ id: String) { move(id, by: -Self.step) }

    private mutating func move(_ id: String, by cents: Int) {
        guard let index = services.firstIndex(where: { $0.id == id }) else { return }
        let service = services[index].service
        typed[id] = nil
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

    /// What stands between this draft and the button, the first thing first.
    var need: Need? {
        if services.contains(where: { amountProblem($0.id) != nil }) { return .amount }
        if discountProblem != nil { return .discount }
        if acceptedBy == nil { return .person }
        return method == nil ? .method : nil
    }

    /// What the screen asks for, beside the field it is about.
    var missing: Need? { asks > 0 ? need : nil }

    /// What goes to the server: the services, the chosen extras in the price
    /// list's order, then the discount. Nothing while something is missing.
    func accepted(in language: AppLanguage) -> AcceptedPrice? {
        guard need == nil, let acceptedBy, let method else { return nil }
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
