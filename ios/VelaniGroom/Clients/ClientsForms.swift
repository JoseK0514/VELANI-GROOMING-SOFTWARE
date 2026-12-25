import Foundation

/// What staff type, turned into what the server keeps.
enum ClientEntry {
    /// A phone number the way the server keeps it, such as "+17875550142".
    /// Ten digits are a number in Puerto Rico or the mainland. Any other country
    /// needs its code, after a plus sign. Nil when it is not a number yet.
    static func phoneNumber(_ text: String) -> String? {
        let digits = text.filter { ("0"..."9").contains($0) }
        if trimmed(text).hasPrefix("+") {
            return digits.first != "0" && (7...15).contains(digits.count) ? "+\(digits)" : nil
        }
        if digits.count == 10, let first = digits.first, first != "0", first != "1" { return "+1\(digits)" }
        if digits.count == 11, digits.first == "1" { return "+\(digits)" }
        return nil
    }

    /// What finds a phone number in the client search: its digits, without the country code of the United States.
    static func phoneDigits(_ number: String) -> String {
        let digits = number.filter { ("0"..."9").contains($0) }
        return number.hasPrefix("+1") && digits.count == 11 ? String(digits.dropFirst()) : digits
    }

    static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The text without the spaces around it. Nil when nothing is left.
    static func filled(_ text: String) -> String? {
        let text = trimmed(text)
        return text.isEmpty ? nil : text
    }

    static func looksLikeEmail(_ text: String) -> Bool {
        text.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
    }

    private static let gramsInPound = 453.59237

    /// Pounds as a person writes them, "62" or "62.5", in grams. Nil when it is not a weight.
    static func grams(pounds: String) -> Int? {
        guard let value = Double(trimmed(pounds).replacingOccurrences(of: ",", with: ".")), value.isFinite, value < 100_000 else { return nil }
        let grams = Int((value * gramsInPound).rounded())
        return (1...1_000_000).contains(grams) ? grams : nil
    }

    /// Grams in pounds, with one decimal where it says something.
    static func pounds(grams: Int) -> Double {
        (Double(grams) / gramsInPound * 10).rounded() / 10
    }

    /// Pounds the way they start in the field: "61.7", or "62" when there is nothing after the point.
    static func poundsText(grams: Int) -> String {
        let value = pounds(grams: grams)
        return value == value.rounded() ? String(Int(value)) : String(value)
    }

    /// Dollars as a person writes them, "45" or "45.50", in cents. Nil when it is not an amount.
    static func cents(dollars: String) -> Int? {
        var text = trimmed(dollars)
        if text.hasPrefix("$") { text.removeFirst() }
        text = text.replacingOccurrences(of: ",", with: ".")
        guard text.range(of: #"^\d{1,7}(\.\d{1,2})?$"#, options: .regularExpression) != nil, let value = Double(text) else { return nil }
        return Int((value * 100).rounded())
    }

    static func dollars(cents: Int) -> String {
        cents % 100 == 0 ? String(cents / 100) : "\(cents / 100).\(cents % 100 < 10 ? "0" : "")\(cents % 100)"
    }

    /// A whole number between two ends. Nil when it is anything else.
    static func wholeNumber(_ text: String, in range: ClosedRange<Int>) -> Int? {
        guard let value = Int(trimmed(text)), range.contains(value) else { return nil }
        return value
    }

    /// "2026-12-24", when it is a real date.
    static func date(_ text: String) -> String? {
        guard let day = CalendarDay(text) else { return nil }
        return day.text == text ? text : nil
    }
}

/// A date that belongs to no time zone, such as a birth date.
struct CalendarDay: Equatable {
    let date: Date

    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    init(date: Date) {
        self.date = date
    }

    /// From "2026-12-24".
    init?(_ text: String) {
        guard text.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil else { return nil }
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3,
              let date = Self.calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
        else { return nil }
        self.date = date
    }

    var parts: (year: Int, month: Int, day: Int) {
        let parts = Self.calendar.dateComponents([.year, .month, .day], from: date)
        return (parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    var text: String {
        let (year, month, day) = parts
        return String(format: "%04d-%02d-%02d", year, month, day)
    }
}

/// The answer to a question that may be left for later.
enum Answer: String, Hashable, Sendable, CaseIterable {
    case notAsked, yes, no
}

/// A new pet, down to what a visit cannot be booked without.
struct PetDraft: Equatable, Sendable {
    var name = ""
    var species: Species = .dog
    var size: PetSize?

    func pet(id: String) -> NewPet? {
        guard let name = ClientEntry.filled(name), let size else { return nil }
        return NewPet(id: id, name: name, species: species, size: size)
    }
}

/// The new-client form as it stands.
struct ClientDraft: Equatable, Sendable {
    var name = ""
    var phone = ""
    var language: AppLanguage = .es
    var pet = PetDraft()
    var messages: Answer = .notAsked
    /// How messages go out, once the client said yes to them.
    var channel: ContactChannel = .sms
    var photos: Answer = .notAsked

    init() {}

    /// What was typed in the search starts the form: a phone number, or else a name.
    init(search: String) {
        let text = ClientEntry.trimmed(search)
        if text.contains(where: \.isNumber) { phone = text } else { name = text }
    }

    func client(id: String, contactId: String, petId: String) -> NewClient? {
        guard let name = ClientEntry.filled(name), let phone = ClientEntry.phoneNumber(phone), let pet = pet.pet(id: petId) else { return nil }
        return NewClient(
            id: id,
            name: name,
            contact: .init(id: contactId, phone: phone, language: language, channel: messages == .yes ? channel : nil),
            pet: pet
        )
    }
}

/// A contact as it stands in its form.
struct ContactDraft: Equatable, Sendable {
    enum Field: Hashable, Sendable {
        case name, phone, email, channel
    }

    var name: String
    var phone: String
    var email: String
    var channel: ContactChannel?
    var language: AppLanguage
    var isPrimary: Bool
    var mayPickUp: Bool
    var isEmergency: Bool

    init(_ contact: ClientContact?, language: AppLanguage) {
        name = contact?.name ?? ""
        phone = contact?.phone.map(DayWords.phone) ?? ""
        email = contact?.email ?? ""
        channel = contact?.channel
        self.language = contact?.language ?? language
        isPrimary = contact?.isPrimary ?? false
        mayPickUp = contact?.mayPickUp ?? true
        isEmergency = contact?.isEmergency ?? false
    }

    /// The fields that are not right yet. A message needs the phone or the email it goes to.
    var problems: [Field] {
        var problems: [Field] = []
        if ClientEntry.filled(name) == nil { problems.append(.name) }
        if ClientEntry.filled(phone) != nil, ClientEntry.phoneNumber(phone) == nil { problems.append(.phone) }
        if let email = ClientEntry.filled(email), !ClientEntry.looksLikeEmail(email) { problems.append(.email) }
        if let channel, ClientEntry.filled(channel == .email ? email : phone) == nil { problems.append(.channel) }
        return problems
    }

    var fields: ContactFields? {
        guard problems.isEmpty else { return nil }
        return ContactFields(
            name: ClientEntry.trimmed(name),
            phone: ClientEntry.phoneNumber(phone),
            email: ClientEntry.filled(email),
            channel: channel,
            language: language,
            isPrimary: isPrimary,
            mayPickUp: mayPickUp,
            isEmergency: isEmergency
        )
    }
}

/// Everything about a pet as it stands in its form.
struct PetFactsDraft: Equatable, Sendable {
    enum Field: Hashable, Sendable {
        case name, pounds, birthDate, weeks
    }

    var name: String
    var species: Species
    var size: PetSize
    var breed: String
    var coat: String
    var pounds: String
    var birthDate: String
    var isBirthDateApproximate: Bool
    var preferences: String
    var preferencesLanguage: AppLanguage
    var preferredGroomerId: String?
    var weeks: String

    init(_ pet: PetFacts, language: AppLanguage) {
        name = pet.name
        species = pet.species
        size = pet.size
        breed = pet.breed ?? ""
        coat = pet.coat ?? ""
        pounds = pet.weightGrams.map(ClientEntry.poundsText) ?? ""
        birthDate = pet.birthDate ?? ""
        isBirthDateApproximate = pet.isBirthDateApproximate
        preferences = pet.preferences ?? ""
        preferencesLanguage = pet.preferencesLanguage ?? language
        preferredGroomerId = pet.preferredGroomerId
        weeks = pet.intervalWeeks.map(String.init) ?? ""
    }

    private static let weekRange = 1...520

    /// - Parameter today: The salon's date. No pet is born after it.
    func problems(today: String) -> [Field] {
        var problems: [Field] = []
        if ClientEntry.filled(name) == nil { problems.append(.name) }
        if ClientEntry.filled(pounds) != nil, ClientEntry.grams(pounds: pounds) == nil { problems.append(.pounds) }
        if ClientEntry.filled(birthDate) != nil {
            let day = ClientEntry.date(birthDate)
            if day == nil || birthDate > today { problems.append(.birthDate) }
        }
        if ClientEntry.filled(weeks) != nil, ClientEntry.wholeNumber(weeks, in: Self.weekRange) == nil { problems.append(.weeks) }
        return problems
    }

    func fields(before: PetFacts, today: String) -> PetFields? {
        guard problems(today: today).isEmpty else { return nil }
        // Pounds round. A weight nobody touched goes back exactly as it was.
        let untouched = before.weightGrams.map(ClientEntry.poundsText) == pounds
        let birthDate = ClientEntry.date(birthDate)
        let preferences = ClientEntry.filled(preferences)
        return PetFields(
            name: ClientEntry.trimmed(name),
            species: species,
            size: size,
            breed: ClientEntry.filled(breed),
            coat: ClientEntry.filled(coat),
            weightGrams: untouched ? before.weightGrams : ClientEntry.grams(pounds: pounds),
            birthDate: birthDate,
            isBirthDateApproximate: birthDate != nil && isBirthDateApproximate,
            preferences: preferences,
            preferencesLanguage: preferences == nil ? nil : preferencesLanguage,
            preferredGroomerId: preferredGroomerId,
            intervalWeeks: ClientEntry.wholeNumber(weeks, in: Self.weekRange)
        )
    }
}

/// The price and the time one service has for this pet, as typed. Empty means the catalog's.
struct PriceLineDraft: Equatable, Identifiable, Sendable {
    let serviceId: String
    var dollars = ""
    var minutes = ""

    var id: String { serviceId }

    private static let minuteRange = 1...1440

    var hasProblem: Bool {
        (ClientEntry.filled(dollars) != nil && ClientEntry.cents(dollars: dollars) == nil)
            || (ClientEntry.filled(minutes) != nil && ClientEntry.wholeNumber(minutes, in: Self.minuteRange) == nil)
    }

    static func lines(_ services: [PricedService], _ prices: [PetPrice]) -> [PriceLineDraft] {
        services.map { service in
            let own = prices.first { $0.serviceId == service.id }
            return PriceLineDraft(
                serviceId: service.id,
                dollars: own?.priceCents.map(ClientEntry.dollars) ?? "",
                minutes: own?.minutes.map(String.init) ?? ""
            )
        }
    }

    /// The full list to save. The server replaces the whole list, so a price for a
    /// service that is not on screen, such as a retired one, goes along as it was.
    static func prices(_ lines: [PriceLineDraft], before: [PetPrice]) -> [PetPrice]? {
        guard !lines.contains(where: \.hasProblem) else { return nil }
        let shown = Set(lines.map(\.serviceId))
        let written = lines
            .map { PetPrice(serviceId: $0.serviceId, priceCents: ClientEntry.cents(dollars: $0.dollars), minutes: ClientEntry.wholeNumber($0.minutes, in: minuteRange)) }
            .filter { $0.priceCents != nil || $0.minutes != nil }
        return before.filter { !shown.contains($0.serviceId) } + written
    }
}
