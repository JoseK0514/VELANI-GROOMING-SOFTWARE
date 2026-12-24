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

    static func places(_ occupancy: Occupancy) -> String {
        let taken = occupancy.occupiedPlaces
        let places = occupancy.holdingPlaces
        switch occupancy.level {
        case .room: return String(localized: "Places taken: \(taken) of \(places)")
        case .full: return String(localized: "Places taken: \(taken) of \(places). Full.")
        case .over: return String(localized: "Places taken: \(taken) of \(places). Over the limit.")
        }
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
        case .changeToReview: String(localized: "Changes to review")
        case .notConfirmed: String(localized: "Not confirmed")
        }
    }
}

extension DayVisit {
    /// Where the visit stands, in a few words, for its row and its screen.
    var statusLine: (text: String, tone: LineTone) {
        switch status {
        case .scheduled:
            return (String(localized: "Arriving"), .quiet)
        case .checkedIn:
            return (isPriceAccepted ? String(localized: "Price accepted") : String(localized: "Checked in"), .quiet)
        case .inProgress:
            return (String(localized: "Grooming"), .quiet)
        case .ready:
            guard dueCents > 0 else { return (String(localized: "Ready"), .good) }
            return (String(localized: "Ready, owes \(DayWords.money(dueCents))"), .good)
        case .completed:
            guard dueCents > 0 else { return (String(localized: "Picked up"), .quiet) }
            return (String(localized: "Picked up, owes \(DayWords.money(dueCents))"), .bad)
        case .noShow:
            return (String(localized: "Did not come"), .quiet)
        case .cancelled:
            return (String(localized: "Cancelled"), .quiet)
        }
    }

    /// The third line of a row on Today. A pet that has not arrived shows what it comes for.
    var rowLine: (text: String, tone: LineTone) {
        status == .scheduled ? (DayWords.services(services), .quiet) : statusLine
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
