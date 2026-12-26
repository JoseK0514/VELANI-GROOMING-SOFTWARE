import Foundation

/// The words and numbers Today and the visit screen show: times in the
/// salon's time zone, money, and what each status is called.
enum DayWords {
    /// "9:00 AM"
    static func time(_ date: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        var style = Date.FormatStyle(date: .omitted, time: .shortened, locale: locale)
        style.timeZone = zone
        return date.formatted(style)
    }

    /// A time that follows a word, such as "since 9:12 AM". Spanish needs its
    /// article, "las 9:12 a. m.", which is "la" for one o'clock.
    static func clock(
        _ date: Date,
        in zone: TimeZone,
        language: AppLanguage = .current,
        locale: Locale = .autoupdatingCurrent
    ) -> String {
        let text = time(date, in: zone, locale: locale)
        guard language == .es else { return text }
        return (text.hasPrefix("1:") ? "la " : "las ") + text
    }

    /// "9:00 – 9:30 AM", or one time when the salon gave an exact one.
    static func window(from: Date, to: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        guard to > from else { return time(from, in: zone, locale: locale) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        calendar.locale = locale
        return Date.IntervalFormatStyle(date: .omitted, time: .shortened, locale: locale, calendar: calendar, timeZone: zone)
            .format(from..<to)
    }

    /// "Thursday, December 24"
    static func dateLine(_ date: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        var style = Date.FormatStyle(locale: locale).weekday(.wide).month(.wide).day()
        style.timeZone = zone
        let line = date.formatted(style)
        // Spanish writes days in lower case. This line starts a screen.
        return line.prefix(1).uppercased(with: locale) + line.dropFirst()
    }

    /// "December 3, 2026", for something written on any day.
    static func dayInYear(_ date: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        var style = Date.FormatStyle(locale: locale).year().month(.wide).day()
        style.timeZone = zone
        return date.formatted(style)
    }

    /// The same day inside a sentence, where Spanish keeps its lower case.
    static func dayInSentence(_ date: Date, in zone: TimeZone, language: AppLanguage = .current, locale: Locale = .autoupdatingCurrent) -> String {
        let line = dateLine(date, in: zone, locale: locale)
        return language == .es ? line.prefix(1).lowercased(with: locale) + line.dropFirst() : line
    }

    /// The time alone for something that happened on the day of the visit, the date too for any other day.
    static func moment(_ date: Date, visitDay: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        if calendar.isDate(date, inSameDayAs: visitDay) { return time(date, in: zone, locale: locale) }
        var style = Date.FormatStyle(locale: locale).month(.abbreviated).day().hour().minute()
        style.timeZone = zone
        return date.formatted(style)
    }

    /// "$55.00". Every salon charges in US dollars.
    static func money(_ cents: Int, locale: Locale = .autoupdatingCurrent) -> String {
        (Decimal(cents) / 100).formatted(.currency(code: "USD").locale(locale))
    }

    /// One price, or the two ends of an estimate.
    static func price(from: Int, to: Int) -> String {
        guard to > from else { return money(from) }
        return String(localized: "\(money(from)) to \(money(to))")
    }

    static func services(_ names: [TwoNames], in language: AppLanguage = .current) -> String {
        names.map { $0.text(in: language) }.joined(separator: ", ")
    }

    /// A phone number as people in Puerto Rico and the mainland write it. Any other number shows as it was saved.
    static func phone(_ number: String) -> String {
        let digits = number.filter(\.isNumber)
        guard number.hasPrefix("+1"), digits.count == 11 else { return number }
        let local = Array(digits.dropFirst())
        return "(\(String(local[0..<3]))) \(String(local[3..<6]))-\(String(local[6..<10]))"
    }

    static func places(_ occupancy: Occupancy) -> String {
        let taken = occupancy.occupiedPlaces
        let places = occupancy.holdingPlaces
        return switch occupancy.level {
        case .room: together(String(localized: "Places taken: \(taken) of \(places)"))
        case .full: together(String(localized: "Places taken: \(taken) of \(places). Full."))
        case .over: together(String(localized: "Places taken: \(taken) of \(places). Over the limit."))
        }
    }

    /// "4 of 8" stays on one line, so the last number never stands alone.
    private static func together(_ text: String) -> String {
        text.replacing(#/(\d) (\p{L}+) (\d)/#) { "\($0.1)\u{00A0}\($0.2)\u{00A0}\($0.3)" }
    }
}

/// How much a line should stand out. The screen turns it into a color.
enum LineTone: Equatable, Sendable {
    case quiet
    case good
    case warning
    case bad
}

extension DayGroup {
    var title: String {
        switch self {
        case .arriving: String(localized: "Arriving")
        case .inSalon: String(localized: "In the salon")
        case .ready: String(localized: "Ready for pickup")
        case .done: String(localized: "Done")
        case .noShows: String(localized: "No-shows")
        case .cancelled: String(localized: "Cancellations")
        }
    }
}

extension AttentionItem.Kind {
    var title: String {
        switch self {
        case .stillHereAfterClosing: String(localized: "In the salon after closing")
        case .messageNotSent: String(localized: "Messages not sent")
        case .groomerLeft: String(localized: "Another groomer needed")
        case .changeToReview: String(localized: "Changes to review")
        case .notConfirmed: String(localized: "Not confirmed")
        }
    }
}

extension DayVisit {
    /// Where the visit stands and since when, for its row and its screen.
    func statusLine(in zone: TimeZone) -> (text: String, tone: LineTone) {
        let since = DayWords.clock(statusSince, in: zone)
        switch status {
        case .scheduled:
            return (String(localized: "Arriving"), .quiet)
        case .checkedIn:
            // Accepting the price does not change the status, so no time goes with it.
            return (isPriceAccepted ? String(localized: "Price accepted") : String(localized: "Checked in \(since)"), .quiet)
        case .inProgress:
            return (String(localized: "Grooming since \(since)"), .quiet)
        case .ready:
            return (String(localized: "Ready since \(since)"), .good)
        case .completed:
            return (String(localized: "Picked up \(since)"), .quiet)
        case .noShow:
            return (String(localized: "Did not come"), .quiet)
        case .cancelled:
            return (String(localized: "Cancelled"), .quiet)
        }
    }

    /// The third line of a row on Today. A pet that has not arrived shows what it comes for.
    func rowLine(in zone: TimeZone) -> (text: String, tone: LineTone) {
        status == .scheduled ? (DayWords.services(services), .quiet) : statusLine(in: zone)
    }

    /// Under a title that already says it, a pet that has left shows only when, and one that never came shows nothing more.
    var isSaidByItsTitle: Bool {
        status == .noShow || status == .cancelled || (status == .completed && owedCents == nil)
    }

    /// What tells two pets with one name apart: the breed, or the size when the salon did not write one.
    var kindName: String { breed ?? petSize.shortName }

    /// A word of the pet's name is too long to stand beside the photo on a phone. The name then goes under it.
    var hasLongWord: Bool { petName.split(whereSeparator: \.isWhitespace).contains { $0.count > 7 } }

    /// What the client still owes, for a pet that is ready or already gone.
    var owedCents: Int? {
        dueCents > 0 && (status == .ready || status == .completed) ? dueCents : nil
    }
}

extension VisitEvent {
    /// What happened, for the history of a visit.
    var title: String {
        switch status {
        case .scheduled: from == nil ? String(localized: "Booked") : String(localized: "Check-in undone")
        case .checkedIn: String(localized: "Checked in")
        case .inProgress: from == .ready ? String(localized: "Returned to grooming") : String(localized: "Grooming started")
        case .ready: String(localized: "Marked ready")
        case .completed: String(localized: "Picked up")
        case .cancelled: String(localized: "Cancelled")
        case .noShow: String(localized: "Marked as a no-show")
        }
    }
}

extension PetAlert.Code {
    var name: String {
        switch self {
        case .bites: String(localized: "Bites")
        case .nervous: String(localized: "Nervous")
        case .aggressiveWithDogs: String(localized: "Aggressive with dogs")
        case .escapeRisk: String(localized: "Escape risk")
        case .sensitiveHandling: String(localized: "Sensitive to handling")
        case .senior: String(localized: "Senior")
        case .heartCondition: String(localized: "Heart condition")
        case .seizures: String(localized: "Seizures")
        case .allergies: String(localized: "Allergies")
        case .skinCondition: String(localized: "Skin condition")
        case .jointPain: String(localized: "Joint pain")
        case .other: String(localized: "Other")
        }
    }
}

extension DocumentKind {
    var name: String {
        switch self {
        case .vaccinationRecord: String(localized: "Vaccination record")
        case .other: String(localized: "Another document")
        }
    }
}
