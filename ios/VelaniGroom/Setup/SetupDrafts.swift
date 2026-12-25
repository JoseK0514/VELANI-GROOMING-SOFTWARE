import Foundation

/// The changes that would make the server match what a person filled in. Each
/// plan leaves out what the server already has, so sending the rest after a
/// change was half saved never repeats the half that was.
enum SetupPlans {
    static func onTeam(_ book: SetupBook) -> [TeamMember] {
        book.members.filter { $0.status != .removed }
    }

    static func groomers(_ book: SetupBook) -> [TeamMember] {
        onTeam(book).filter(\.roles.groomer)
    }

    static func servicesInUse(_ book: SetupBook) -> [SalonService] {
        book.services.filter { !$0.isRetired }
    }

    /// Asks for the salon's settings to be these. They carry the version they were
    /// read at, so an edit that started from older settings is refused, not merged.
    static func settings(_ wanted: SalonSettings, _ book: SetupBook) -> [SetupChange] {
        var compared = wanted
        compared.version = book.salon.version
        return compared == book.salon ? [] : [.salon(wanted)]
    }

    static func member(_ before: TeamMember, to after: TeamMember) -> [SetupChange] {
        before == after ? [] : [.member(after)]
    }

    private static func inOrder(_ shifts: [Shift]) -> [Shift] {
        shifts.sorted { ($0.weekday, $0.startsAt, $0.id) < ($1.weekday, $1.startsAt, $1.id) }
    }

    /// A person's full week with one location's part replaced. Shifts elsewhere stay as they are.
    static func shiftChange(_ member: TeamMember, at locationId: String, to shifts: [Shift]) -> [SetupChange] {
        let after = inOrder(member.shifts.filter { $0.locationId != locationId } + shifts)
        return inOrder(member.shifts) == after ? [] : [.shifts(memberId: member.id, version: member.version, after)]
    }

    /// The services a person does, as a change when they are not these already. Retired ones they did before stay.
    static func servicesChange(_ member: TeamMember, to chosen: [String], _ book: SetupBook) -> [SetupChange] {
        let offered = servicesInUse(book).map(\.id)
        let kept = member.serviceIds.filter { chosen.contains($0) || !offered.contains($0) }
        let added = offered.filter { chosen.contains($0) && !member.serviceIds.contains($0) }
        let after = kept + added
        return member.serviceIds == after ? [] : [.performs(memberId: member.id, version: member.version, serviceIds: after)]
    }

    /// True when this person is the only owner who can sign in, so the salon cannot lose them.
    static func isLastOwner(_ member: TeamMember, _ book: SetupBook) -> Bool {
        member.roles.owner && member.status == .active
            && !book.members.contains { $0.id != member.id && $0.roles.owner && $0.status == .active }
    }

    /// The person on the team who already has this email. Someone who was removed can be invited again.
    static func teammate(with email: String, _ book: SetupBook) -> TeamMember? {
        onTeam(book).first { $0.email.plain == email.plain }
    }
}

extension SalonSettings {
    /// A salon must keep one way for clients to arrive.
    var keepsAWayToArrive: Bool { offersWindows || offersExactTimes }
}

extension Roles {
    var hasOne: Bool { owner || frontDesk || groomer }
}

extension String {
    fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    /// For comparing names and emails however they were typed.
    fileprivate var plain: String { trimmed.lowercased() }
    /// True when it holds nothing but spaces.
    var isBlank: Bool { trimmed.isEmpty }
}

extension TwoNames {
    fileprivate func matches(_ other: TwoNames) -> Bool {
        en.plain == other.en.plain || es.plain == other.es.plain
    }
}

// MARK: Numbers as people write them

enum Written {
    /// Digits with at most two after the point, in hundredths. Some keyboards write the point as a comma.
    private static func hundredths(_ text: String) -> Int? {
        var plain = text
        if !plain.contains("."), let comma = plain.lastIndex(of: ",") {
            let after = plain[plain.index(after: comma)...]
            if (1...2).contains(after.count) { plain.replaceSubrange(comma...comma, with: ".") }
        }
        plain.removeAll { $0 == "," }
        let parts = plain.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        guard let whole = parts.first, (1...7).contains(whole.count), let units = digits(whole) else { return nil }
        guard parts.count == 2, !parts[1].isEmpty else { return units * 100 }
        guard parts[1].count <= 2, let part = digits(parts[1]) else { return nil }
        return units * 100 + (parts[1].count == 1 ? part * 10 : part)
    }

    /// The number when every character is a digit from 0 to 9.
    private static func digits(_ text: String) -> Int? {
        text.allSatisfy { ("0"..."9").contains($0) } ? Int(text) : nil
    }

    /// "45", "45.50" or "$1,200" in cents. Nil when it is not an amount.
    static func cents(_ text: String) -> Int? {
        hundredths(text.filter { $0 != "$" && !$0.isWhitespace })
    }

    /// Cents as a person would type them: "45" or "45.50".
    static func amount(_ cents: Int) -> String {
        cents % 100 == 0 ? String(cents / 100) : String(format: "%d.%02d", cents / 100, cents % 100)
    }

    /// "40" or "37.5" percent, in hundredths of a percent. Nil when it is not a share from 0 to 100.
    static func share(_ text: String) -> Int? {
        hundredths(text.filter { $0 != "%" && !$0.isWhitespace }).flatMap { $0 <= 10_000 ? $0 : nil }
    }

    /// A whole number within these limits. Nil when it is not one.
    static func whole(_ text: String, _ limits: ClosedRange<Int>) -> Int? {
        let plain = text.trimmed
        guard (1...5).contains(plain.count), let value = digits(plain) else { return nil }
        return limits.contains(value) ? value : nil
    }

    /// Minutes left empty are none.
    static func minutes(_ text: String) -> Int? {
        text.isBlank ? 0 : whole(text, 0...1440)
    }

    /// A phone number as the server keeps it. Ten digits are a number in Puerto Rico or the mainland. Nil when it is not one.
    static func phone(_ text: String) -> String? {
        let digits = text.filter { ("0"..."9").contains($0) }
        let full: String
        if text.trimmed.hasPrefix("+") {
            full = digits
        } else if digits.count == 10 {
            full = "1\(digits)"
        } else if digits.count == 11, digits.hasPrefix("1") {
            full = digits
        } else {
            return nil
        }
        return (7...15).contains(full.count) && !full.hasPrefix("0") ? "+\(full)" : nil
    }

    static func isWholeEmail(_ text: String) -> Bool {
        text.trimmed.wholeMatch(of: /[^\s@]+@[^\s@]+\.[^\s@]{2,}/) != nil
    }
}

// MARK: The salon

struct SalonForm: Equatable, Sendable {
    var salonName: String
    let locationId: String
    var locationName: String
    var address: String
    var phone: String
    var places: Int
    /// The only location has the salon's name, and keeps following it.
    let namesFollow: Bool

    init(_ book: SetupBook, at location: SetupLocation) {
        salonName = book.salon.name
        locationId = location.id
        locationName = location.name
        address = location.address ?? ""
        phone = location.phone.map(DayWords.phone) ?? ""
        places = location.places
        namesFollow = book.locations.filter { !$0.isArchived }.count == 1 && location.name == book.salon.name
    }

    var phoneIsReady: Bool { phone.isBlank || Written.phone(phone) != nil }
    var isReady: Bool { !salonName.isBlank && (namesFollow || !locationName.isBlank) && phoneIsReady }

    func plan(_ book: SetupBook) -> [SetupChange] {
        var salon = book.salon
        salon.name = salonName.trimmed
        let plan = SetupPlans.settings(salon, book)
        guard let before = book.locations.first(where: { $0.id == locationId }) else { return plan }
        var location = before
        location.name = (namesFollow ? salonName : locationName).trimmed
        location.address = address.isBlank ? nil : address.trimmed
        location.phone = Written.phone(phone)
        location.places = places
        return before == location ? plan : plan + [.location(location)]
    }
}

// MARK: Services

struct PriceLine: Equatable, Identifiable, Sendable {
    let size: PetSize
    var from = ""
    /// Empty for one fixed price.
    var to = ""

    var id: PetSize { size }
    var isEmpty: Bool { from.isBlank && to.isBlank }

    enum Fault: Equatable, Sendable {
        case notAnAmount, endsLower
    }

    /// What is wrong with the line, or nil. An empty line is a size the service is not offered for.
    var fault: Fault? {
        if isEmpty { return nil }
        guard let low = Written.cents(from) else { return .notAnAmount }
        if to.isBlank { return nil }
        guard let high = Written.cents(to) else { return .notAnAmount }
        return high < low ? .endsLower : nil
    }

    var price: SizePrice? {
        Written.cents(from).map { SizePrice(size: size, fromCents: $0, toCents: Written.cents(to) ?? $0) }
    }
}

/// A common service, named in both languages with minutes to start from. It carries no price: that is the salon's to say.
struct ServiceIdea: Equatable, Identifiable, Sendable {
    let kind: ServiceKind
    let name: TwoNames
    let bathMinutes: Int
    let finishMinutes: Int

    var id: String { name.en }

    static let all = [
        ServiceIdea(kind: .main, name: TwoNames(en: "Full groom", es: "Grooming completo"), bathMinutes: 45, finishMinutes: 75),
        ServiceIdea(kind: .main, name: TwoNames(en: "Bath and brush", es: "Baño y cepillado"), bathMinutes: 45, finishMinutes: 15),
        ServiceIdea(kind: .main, name: TwoNames(en: "Bath and trim", es: "Baño y recorte"), bathMinutes: 45, finishMinutes: 30),
        ServiceIdea(kind: .main, name: TwoNames(en: "Puppy groom", es: "Grooming de cachorro"), bathMinutes: 30, finishMinutes: 45),
        ServiceIdea(kind: .main, name: TwoNames(en: "Cat groom", es: "Grooming de gato"), bathMinutes: 30, finishMinutes: 60),
        ServiceIdea(kind: .addOn, name: TwoNames(en: "Nail trim", es: "Corte de uñas"), bathMinutes: 0, finishMinutes: 10),
        ServiceIdea(kind: .addOn, name: TwoNames(en: "Ear cleaning", es: "Limpieza de oídos"), bathMinutes: 0, finishMinutes: 10),
        ServiceIdea(kind: .addOn, name: TwoNames(en: "Teeth brushing", es: "Cepillado de dientes"), bathMinutes: 0, finishMinutes: 10),
        ServiceIdea(kind: .addOn, name: TwoNames(en: "De-shedding", es: "Deslanado"), bathMinutes: 15, finishMinutes: 15),
    ]

    /// The common services the salon does not have, in use or not.
    static func left(_ book: SetupBook) -> [ServiceIdea] {
        all.filter { idea in !book.services.contains { $0.name.matches(idea.name) } }
    }
}

struct ServiceDraft: Equatable, Sendable {
    let id: String
    let isNew: Bool
    var kind: ServiceKind
    var nameEn: String
    var nameEs: String
    var bath: String { didSet { if bath != oldValue { minutesAreAStart = false } } }
    var finish: String { didSet { if finish != oldValue { minutesAreAStart = false } } }
    /// The minutes are the app's suggestion, for the owner to change.
    private(set) var minutesAreAStart: Bool
    var prices: [PriceLine]
    /// The groomers who do it.
    var doers: [String]

    init(_ book: SetupBook, idea: ServiceIdea?, newId: NewId) {
        id = newId()
        isNew = true
        kind = idea?.kind ?? .main
        nameEn = idea?.name.en ?? ""
        nameEs = idea?.name.es ?? ""
        bath = idea.map { String($0.bathMinutes) } ?? ""
        finish = idea.map { String($0.finishMinutes) } ?? ""
        minutesAreAStart = idea != nil
        prices = PetSize.allCases.map { PriceLine(size: $0) }
        doers = SetupPlans.groomers(book).map(\.id)
    }

    init(_ service: SalonService, _ book: SetupBook) {
        id = service.id
        isNew = false
        kind = service.kind
        nameEn = service.name.en
        nameEs = service.name.es
        bath = String(service.bathMinutes)
        finish = String(service.finishMinutes)
        minutesAreAStart = false
        prices = PetSize.allCases.map { size in
            guard let price = service.prices.first(where: { $0.size == size }) else { return PriceLine(size: size) }
            let to = price.toCents > price.fromCents ? Written.amount(price.toCents) : ""
            return PriceLine(size: size, from: Written.amount(price.fromCents), to: to)
        }
        doers = SetupPlans.groomers(book).filter { $0.serviceIds.contains(service.id) }.map(\.id)
    }

    enum Gap: Equatable, Sendable {
        case names, price, minutes
    }

    var name: TwoNames { TwoNames(en: nameEn.trimmed, es: nameEs.trimmed) }

    var minutesAreMissing: Bool {
        guard let bath = Written.minutes(bath), let finish = Written.minutes(finish) else { return true }
        return bath + finish == 0
    }

    /// What the service still needs before it can be saved, first things first.
    var gap: Gap? {
        if nameEn.isBlank || nameEs.isBlank { return .names }
        if prices.contains(where: { $0.fault != nil }) || prices.allSatisfy({ $0.price == nil }) { return .price }
        return minutesAreMissing ? .minutes : nil
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        let before = book.services.first { $0.id == id }
        let service = SalonService(
            id: id,
            name: name,
            kind: kind,
            bathMinutes: Written.minutes(bath) ?? 0,
            finishMinutes: Written.minutes(finish) ?? 0,
            prices: prices.compactMap(\.price),
            isRetired: before?.isRetired ?? false,
            version: before?.version ?? 1
        )
        var plan: [SetupChange] = []
        if before == nil {
            plan.append(.newService(service))
        } else if before != service {
            plan.append(.service(service))
        }
        for member in SetupPlans.groomers(book) {
            let does = doers.contains(member.id)
            guard member.serviceIds.contains(id) != does else { continue }
            let serviceIds = does ? member.serviceIds + [id] : member.serviceIds.filter { $0 != id }
            plan.append(.performs(memberId: member.id, version: member.version, serviceIds: serviceIds))
        }
        return plan
    }
}

// MARK: Extra charges

struct ChargeDraft: Equatable, Sendable {
    let id: String
    let isNew: Bool
    var nameEn: String
    var nameEs: String
    var amount: String

    static let ideas = [
        TwoNames(en: "Matting", es: "Nudos"),
        TwoNames(en: "Fleas or ticks", es: "Pulgas o garrapatas"),
        TwoNames(en: "Extra handling", es: "Manejo especial"),
        TwoNames(en: "Late pickup", es: "Recogido tarde"),
    ]

    static func ideasLeft(_ book: SetupBook) -> [TwoNames] {
        ideas.filter { idea in !book.charges.contains { $0.name.matches(idea) } }
    }

    init(idea: TwoNames?, newId: NewId) {
        id = newId()
        isNew = true
        nameEn = idea?.en ?? ""
        nameEs = idea?.es ?? ""
        amount = ""
    }

    init(_ charge: ExtraCharge) {
        id = charge.id
        isNew = false
        nameEn = charge.name.en
        nameEs = charge.name.es
        amount = Written.amount(charge.amountCents)
    }

    var name: TwoNames { TwoNames(en: nameEn.trimmed, es: nameEs.trimmed) }
    var hasAmount: Bool { (Written.cents(amount) ?? 0) > 0 }
    var isReady: Bool { !nameEn.isBlank && !nameEs.isBlank && hasAmount }

    func plan(_ book: SetupBook) -> [SetupChange] {
        let before = book.charges.first { $0.id == id }
        let charge = ExtraCharge(
            id: id,
            name: name,
            amountCents: Written.cents(amount) ?? 0,
            isRetired: before?.isRetired ?? false,
            version: before?.version ?? 1
        )
        guard let before else { return [.newCharge(charge)] }
        return before == charge ? [] : [.charge(charge)]
    }
}

// MARK: Agreements

struct AgreementDraft: Equatable, Sendable {
    let id: String
    let isNew: Bool
    private(set) var kind: AgreementKind
    var nameEn: String
    var nameEs: String
    var isRequired: Bool
    var textEn: String
    var textEs: String
    /// The id a new text would get.
    let textId: String

    static let longestText = 20_000

    init(newId: NewId) {
        let kind = AgreementKind.mattedPetRelease
        id = newId()
        isNew = true
        self.kind = kind
        nameEn = kind.usualName.en
        nameEs = kind.usualName.es
        isRequired = false
        textEn = ""
        textEs = ""
        textId = newId()
    }

    init(_ agreement: SalonAgreement, newId: NewId) {
        id = agreement.id
        isNew = false
        kind = agreement.kind
        nameEn = agreement.name.en
        nameEs = agreement.name.es
        isRequired = agreement.isRequired
        textEn = agreement.text.en
        textEs = agreement.text.es
        textId = newId()
    }

    /// Changes the kind, and the names with it while they are still the ones the app wrote.
    mutating func choose(_ next: AgreementKind) {
        if nameEn == kind.usualName.en { nameEn = next.usualName.en }
        if nameEs == kind.usualName.es { nameEs = next.usualName.es }
        kind = next
    }

    var name: TwoNames { TwoNames(en: nameEn.trimmed, es: nameEs.trimmed) }
    var hasText: Bool { !textEn.isBlank && !textEs.isBlank }

    var isReady: Bool {
        !nameEn.isBlank && !nameEs.isBlank && hasText
            && textEn.trimmed.count <= Self.longestText && textEs.trimmed.count <= Self.longestText
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        let text = TwoNames(en: textEn.trimmed, es: textEs.trimmed)
        guard let before = book.agreements.first(where: { $0.id == id }) else {
            return [.newAgreement(SalonAgreement(
                id: id, kind: kind, name: name, isRequired: isRequired, version: 1, textId: textId, number: 1, text: text
            ))]
        }
        var agreement = before
        agreement.name = name
        agreement.isRequired = isRequired
        var plan: [SetupChange] = before == agreement ? [] : [.agreement(agreement)]
        if before.text != text { plan.append(.agreementText(agreementId: id, textId: textId, text)) }
        return plan
    }

    /// True when saving publishes a new text of an agreement clients may already have signed.
    func publishesText(_ book: SetupBook) -> Bool {
        plan(book).contains { $0.kind == .agreementText }
    }
}

extension AgreementKind {
    /// What each kind is called. A name, not a text: the words of an agreement are the salon's own.
    var usualName: TwoNames {
        switch self {
        case .mattedPetRelease: TwoNames(en: "Matted coat release", es: "Relevo por pelo enredado")
        case .emergencyVetAuthorization: TwoNames(en: "Emergency vet authorization", es: "Autorización de veterinario en emergencia")
        case .photoConsent: TwoNames(en: "Photo permission", es: "Permiso para fotos")
        case .cancellationPolicy: TwoNames(en: "Cancellation policy", es: "Política de cancelación")
        case .other: TwoNames(en: "", es: "")
        }
    }
}

// MARK: The team

/// Someone who can be booked: when they work at one location, and which services they do.
struct GroomerDraft: Equatable, Sendable {
    let memberId: String
    let locationId: String
    var week: Week
    var serviceIds: [String]

    /// A groomer starts with the salon's hours and every service, which is what a person who works alone needs.
    init(_ member: TeamMember, _ book: SetupBook, at location: SetupLocation, newId: NewId) {
        let offered = SetupPlans.servicesInUse(book).map(\.id)
        let own = offered.filter(member.serviceIds.contains)
        memberId = member.id
        locationId = location.id
        week = Week(shiftsOf: member, at: location, newId: newId)
        serviceIds = own.isEmpty ? offered : own
    }

    func shiftsPlan(_ book: SetupBook) -> [SetupChange] {
        guard let member = book.members.first(where: { $0.id == memberId }) else { return [] }
        return SetupPlans.shiftChange(member, at: locationId, to: week.shifts(at: locationId))
    }

    func performsPlan(_ book: SetupBook) -> [SetupChange] {
        guard let member = book.members.first(where: { $0.id == memberId }) else { return [] }
        return SetupPlans.servicesChange(member, to: serviceIds, book)
    }

    /// Everything that makes a person bookable: the groomer role, their shifts and their services.
    func plan(_ book: SetupBook) -> [SetupChange] {
        guard let member = book.members.first(where: { $0.id == memberId }) else { return [] }
        var groomer = member
        groomer.roles.groomer = true
        return SetupPlans.member(member, to: groomer) + shiftsPlan(book) + performsPlan(book)
    }
}

struct InviteDraft: Equatable, Sendable {
    let id: String
    var name = ""
    var email = ""
    var roles = Roles(groomer: true)
    /// Gives a groomer the salon's hours as shifts.
    var worksSalonHours = true
    var doesEveryService = true
    let locationId: String
    let week: Week

    init(at location: SetupLocation, newId: NewId) {
        id = newId()
        locationId = location.id
        week = Week(hoursOf: location, newId: newId)
    }

    /// Someone else on the team who has this email.
    func emailTaken(_ book: SetupBook) -> TeamMember? {
        // The invitation itself may be saved already, with the shifts still to go.
        SetupPlans.teammate(with: email, book).flatMap { $0.id == id ? nil : $0 }
    }

    func isReady(_ book: SetupBook) -> Bool {
        !name.isBlank && Written.isWholeEmail(email) && roles.hasOne && emailTaken(book) == nil
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        let before = book.members.first { $0.id == id }
        let member = before ?? TeamMember(id: id, name: name.trimmed, email: email.plain, status: .invited, roles: roles, version: 1)
        var plan: [SetupChange] = before == nil ? [.invite(member)] : []
        if roles.groomer {
            if worksSalonHours { plan += SetupPlans.shiftChange(member, at: locationId, to: week.shifts(at: locationId)) }
            if doesEveryService { plan += SetupPlans.servicesChange(member, to: SetupPlans.servicesInUse(book).map(\.id), book) }
        }
        if member.invitationSentAt == nil { plan.append(.invitation(memberId: member.id)) }
        return plan
    }
}

/// A person's name and what they may do.
struct RolesDraft: Equatable, Sendable {
    let memberId: String
    var name: String
    var roles: Roles

    init(_ member: TeamMember) {
        memberId = member.id
        name = member.name
        roles = member.roles
    }

    var isReady: Bool { !name.isBlank && roles.hasOne }

    func plan(_ book: SetupBook) -> [SetupChange] {
        guard let member = book.members.first(where: { $0.id == memberId }) else { return [] }
        var after = member
        after.name = name.trimmed
        after.roles = roles
        return SetupPlans.member(member, to: after)
    }
}

struct PayDraft: Equatable, Sendable {
    let memberId: String
    var commission: String
    var perDay: String
    var atOnce: String

    private static let limits = 1...1000

    init(_ member: TeamMember) {
        memberId = member.id
        commission = member.commissionBps.map(Written.amount) ?? ""
        perDay = member.maxPetsPerDay.map { String($0) } ?? ""
        atOnce = member.maxPetsAtOnce.map { String($0) } ?? ""
    }

    var isReady: Bool {
        (commission.isBlank || Written.share(commission) != nil)
            && [perDay, atOnce].allSatisfy { $0.isBlank || Written.whole($0, Self.limits) != nil }
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        guard let member = book.members.first(where: { $0.id == memberId }) else { return [] }
        var after = member
        after.commissionBps = Written.share(commission)
        after.maxPetsPerDay = Written.whole(perDay, Self.limits)
        after.maxPetsAtOnce = Written.whole(atOnce, Self.limits)
        return SetupPlans.member(member, to: after)
    }
}

struct TimeOffDraft: Equatable, Sendable {
    let id: String
    let memberId: String
    private(set) var firstDay: String
    var lastDay: String
    var note = ""

    init(_ memberId: String, today: String, newId: NewId) {
        id = newId()
        self.memberId = memberId
        firstDay = today
        lastDay = today
    }

    /// Moves the first day, and the last one with it when it would come before.
    mutating func start(on day: String) {
        firstDay = day
        if lastDay < day { lastDay = day }
    }

    var isReady: Bool { !firstDay.isEmpty && lastDay >= firstDay }

    func plan(_ book: SetupBook) -> [SetupChange] {
        if book.timeOff.contains(where: { $0.id == id }) { return [] }
        return [.timeOff(TimeOff(id: id, memberId: memberId, firstDay: firstDay, lastDay: lastDay, note: note.isBlank ? nil : note.trimmed))]
    }
}
