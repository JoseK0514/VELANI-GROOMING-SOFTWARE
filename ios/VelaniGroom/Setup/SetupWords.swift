import Foundation

/// The words and numbers the setup screens show.
enum SetupWords {
    private static let utc = TimeZone.gmt

    /// An email address that breaks after its "@" and dots when it is long. Without these places the system adds a hyphen the address does not have.
    static func wrapping(_ email: String) -> String {
        email.map { "@.".contains($0) ? "\($0)\u{200B}" : String($0) }.joined()
    }

    /// A moment that reads as this time of day in UTC, for the formatters and the pickers. Its date means nothing.
    static func moment(_ time: String) -> Date {
        // January 5, 2026.
        Date(timeIntervalSince1970: 1_767_571_200 + Double(ClockTime.minutes(time)) * 60)
    }

    /// The time of day a picker holds, the way the server writes it.
    static func time(_ moment: Date) -> String {
        let minutes = Int(moment.timeIntervalSince1970 / 60) % 1440
        return ClockTime.text(minutes < 0 ? minutes + 1440 : minutes)
    }

    /// "9:00 AM – 5:00 PM"
    static func times(_ from: String, _ to: String) -> String {
        DayWords.window(from: moment(from), to: moment(to), in: utc)
    }

    /// "Monday". 0 is Sunday.
    static func day(_ weekday: Int, locale: Locale = .autoupdatingCurrent) -> String {
        // January 4, 2026 was a Sunday.
        var style = Date.FormatStyle(locale: locale).weekday(.wide)
        style.timeZone = utc
        return Date(timeIntervalSince1970: 1_767_484_800 + Double(weekday) * 86_400).formatted(style)
    }

    /// "Monday", with a capital letter in Spanish too, for the start of a row.
    static func dayTitle(_ weekday: Int) -> String {
        capital(day(weekday))
    }

    private static func capital(_ text: String) -> String {
        text.prefix(1).uppercased(with: .autoupdatingCurrent) + text.dropFirst()
    }

    /// "Monday, Tuesday and Friday"
    static func days(_ weekdays: [Int]) -> String {
        names(weekdays.map { day($0) })
    }

    static func names(_ names: [String]) -> String {
        ListFormatter.localizedString(byJoining: names)
    }

    /// Noon of a day the server named, in UTC.
    static func date(_ day: String) -> Date {
        TodayModel.noon(of: day, in: utc) ?? .now
    }

    static func serviceDay(_ date: Date) -> String {
        TodayModel.serviceDate(at: date, in: utc)
    }

    /// "Dec 24, 2026", from a day the way the server writes it.
    static func dayText(_ day: String, locale: Locale = .autoupdatingCurrent) -> String {
        var style = Date.FormatStyle(locale: locale).year().month(.abbreviated).day()
        style.timeZone = utc
        return date(day).formatted(style)
    }

    /// One day, or the first and the last.
    static func daysOff(_ timeOff: TimeOff) -> String {
        guard timeOff.firstDay != timeOff.lastDay else { return dayText(timeOff.firstDay) }
        return String(localized: "\(dayText(timeOff.firstDay)) to \(dayText(timeOff.lastDay))")
    }

    struct WeekLine: Equatable, Identifiable {
        let days: String
        let times: String
        /// False for the days that are off.
        let isOn: Bool

        var id: String { days }
    }

    /// The week in as few lines as it takes: days in a row with the same times share one.
    static func week(_ spans: [(weekday: Int, from: String, to: String)]) -> [WeekLine] {
        var lines: [(first: Int, last: Int, times: String, isOn: Bool)] = []
        for weekday in Week.order {
            let own = spans.filter { $0.weekday == weekday }
            let text = own.isEmpty ? String(localized: "Closed") : own.map { times($0.from, $0.to) }.joined(separator: ", ")
            if let last = lines.last, last.times == text {
                lines[lines.count - 1].last = weekday
            } else {
                lines.append((weekday, weekday, text, !own.isEmpty))
            }
        }
        return lines.map { line in
            let days = line.first == line.last
                ? dayTitle(line.first)
                : String(localized: "\(day(line.first)) to \(day(line.last))")
            return WeekLine(days: days, times: line.times, isOn: line.isOn)
        }
    }

    /// Where in the week a window is offered, when that is not every day the salon opens.
    static func windowNote(_ window: DropOffWindow, _ hours: [DayHours]) -> String? {
        let offered = window.days(hours)
        if offered.isEmpty { return String(localized: "Outside your opening hours") }
        let missed = Week.order.filter { weekday in hours.contains { $0.weekday == weekday } && !offered.contains(weekday) }
        if missed.isEmpty { return nil }
        return offered.count < missed.count ? String(localized: "Only on \(days(offered))") : String(localized: "Not on \(days(missed))")
    }

    static func hours(_ hours: [DayHours]) -> [WeekLine] {
        week(hours.map { ($0.weekday, $0.opensAt, $0.closesAt) })
    }

    /// The person's week, under the name of each location when there are several.
    static func shifts(of member: TeamMember, at locations: [SetupLocation]) -> [String] {
        locations.flatMap { location -> [String] in
            let own = member.shifts.filter { $0.locationId == location.id }
            guard !own.isEmpty else { return [] }
            let lines = week(own.map { ($0.weekday, $0.startsAt, $0.endsAt) }).filter(\.isOn).map { "\($0.days), \($0.times)" }
            return locations.count > 1 ? [location.name] + lines : lines
        }
    }

    /// "Puerto Rico", from "America/Puerto_Rico".
    static func zone(_ id: String) -> String {
        (id.split(separator: "/").last.map(String.init) ?? id).replacingOccurrences(of: "_", with: " ")
    }

    /// The lowest and the highest price of a service.
    static func priceRange(_ service: SalonService) -> String {
        guard let from = service.prices.map(\.fromCents).min(), let to = service.prices.map(\.toCents).max() else {
            return String(localized: "No price")
        }
        return DayWords.price(from: from, to: to)
    }

    static func minutes(_ service: SalonService) -> String {
        String(localized: "\(service.bathMinutes + service.finishMinutes) min")
    }

    /// "40%", or "37.5%"
    static func share(_ bps: Int) -> String {
        (Decimal(bps) / 10_000).formatted(.percent.precision(.fractionLength(0...2)))
    }

    static func services(of member: TeamMember, in services: [SalonService]) -> String {
        DayWords.services(services.filter { member.serviceIds.contains($0.id) }.map(\.name))
    }

    /// Where an invitation stands.
    static func invitation(_ member: TeamMember, in zone: TimeZone) -> String {
        guard let sentAt = member.invitationSentAt else { return String(localized: "Invited, but no email was sent") }
        return String(localized: "Invited on \(dayText(TodayModel.serviceDate(at: sentAt, in: zone))), has not joined yet")
    }

    static func pay(_ member: TeamMember) -> [String] {
        var lines = [member.commissionBps.map { String(localized: "\(share($0)) commission") } ?? String(localized: "No commission")]
        if let most = member.maxPetsPerDay { lines.append(String(localized: "Most pets in a day: \(most)")) }
        if let most = member.maxPetsAtOnce { lines.append(String(localized: "Most pets at one time: \(most)")) }
        return lines
    }
}

extension PetSize {
    /// The sizes the salon and its clients talk about, with the weights they stand for.
    var name: String {
        switch self {
        case .small: String(localized: "Small, up to 20 lb")
        case .medium: String(localized: "Medium, 21 to 50 lb")
        case .large: String(localized: "Large, 51 to 90 lb")
        case .extraLarge: String(localized: "Extra large, over 90 lb")
        }
    }
}

extension ServiceKind {
    var name: String {
        switch self {
        case .main: String(localized: "Main service")
        case .addOn: String(localized: "Add-on to another service")
        }
    }
}

extension ArrivalWay {
    var name: String {
        switch self {
        case .windows: String(localized: "Drop-off windows")
        case .exact: String(localized: "Exact times")
        case .both: String(localized: "Both")
        }
    }
}

extension AgreementKind {
    var name: String {
        switch self {
        case .mattedPetRelease: String(localized: "Matted coat")
        case .emergencyVetAuthorization: String(localized: "Emergency vet")
        case .photoConsent: String(localized: "Photos")
        case .cancellationPolicy: String(localized: "Cancellations")
        case .other: String(localized: "Other")
        }
    }
}

// MARK: The steps of a new salon

extension SetupStep {
    var title: String {
        switch self {
        case .hours: String(localized: "Set your hours")
        case .services: String(localized: "Add services and prices")
        case .team: String(localized: "Say who grooms")
        }
    }
}

extension SetupGap {
    /// What is left of a step that was started. Nil for a step whose title already says it all.
    var text: String? {
        switch self {
        case .noHours, .noServices, .noGroomer: nil
        case .noWindows: String(localized: "Choose how clients arrive.")
        case .noShifts: String(localized: "No groomer works while the salon is open.")
        case .noServicesDone: String(localized: "Choose the services each groomer does.")
        case .waitsForServices: String(localized: "Ready once you add a service.")
        }
    }
}

// MARK: Saving

extension SetupModel.Work {
    /// Shown where the button was until the server answers.
    func line(_ about: String) -> String {
        switch self {
        case .salon: String(localized: "Saving the salon's details")
        case .hours: String(localized: "Saving the hours")
        case .arrival: String(localized: "Saving how clients arrive")
        case .rules: String(localized: "Saving the rules")
        case .service, .charge, .agreement: String(localized: "Saving \(about)")
        case .serviceRetired, .chargeRetired, .agreementRetired: String(localized: "Taking \(about) off the list")
        case .serviceBack, .chargeBack, .agreementBack: String(localized: "Bringing back \(about)")
        case .invite: String(localized: "Inviting \(about)")
        case .invitation: String(localized: "Sending the email")
        case .removal: String(localized: "Removing \(about)")
        case .groomer, .roles, .shifts, .performs, .pay, .timeOff, .timeOffEnded: String(localized: "Saving the changes")
        }
    }

    fileprivate func saved(_ about: String) -> String {
        switch self {
        case .salon: String(localized: "These are the salon's details now.")
        case .hours: String(localized: "These are the salon's hours now.")
        case .arrival: String(localized: "Clients arrive this way now.")
        case .rules: String(localized: "These rules apply from now on.")
        case .service: String(localized: "\(about) is on your list of services.")
        case .charge: String(localized: "\(about) is on your list of extra charges.")
        case .agreement, .agreementBack: String(localized: "Clients can sign \(about) now.")
        case .serviceRetired, .chargeRetired: String(localized: "\(about) is no longer offered.")
        case .agreementRetired: String(localized: "Clients are no longer asked to sign \(about).")
        case .serviceBack, .chargeBack: String(localized: "\(about) is offered again.")
        case .invite, .invitation: String(localized: "An email tells \(about) how to join.")
        case .groomer: String(localized: "\(about) can take pets once the salon is ready.")
        case .roles: String(localized: "This is what \(about) can do now.")
        case .shifts: String(localized: "\(about) works these shifts now.")
        case .performs: String(localized: "\(about) does these services now.")
        case .pay: String(localized: "This applies to \(about) from now on.")
        case .timeOff: String(localized: "\(about) is away on those days.")
        case .timeOffEnded: String(localized: "\(about) works those days again.")
        case .removal: String(localized: "\(about) is no longer on the team.")
        }
    }

    fileprivate var notDone: String {
        switch self {
        case .removal: String(localized: "Not removed.")
        case .invite: String(localized: "Not invited.")
        default: String(localized: "Not saved.")
        }
    }
}

extension SetupModel.Work {
    /// What a save says once the server has confirmed it.
    /// - Parameter opensBookings: It was the last thing a new salon needed.
    func notice(_ about: String, opensBookings: Bool) -> Notice {
        Notice(
            head: self == .invitation ? String(localized: "Sent.") : String(localized: "Saved."),
            detail: opensBookings ? String(localized: "The salon can take bookings now.") : saved(about)
        )
    }
}

extension SetupModel.Saved {
    /// What the server confirmed.
    var notice: Notice { work.notice(about, opensBookings: opensBookings) }
}

extension SetupModel.Trouble {
    /// True when someone else changed it first. Nothing failed here, so the screen asks the person to look and offers no second try.
    var isOvertaken: Bool { failure == .conflict || failure == .notFound }

    private var reason: String {
        switch failure {
        case .offline: String(localized: "The phone has no connection.")
        case .wait: String(localized: "The server is busy. Try again in a moment.")
        case .invalid(let fields):
            work == .invite && fields.contains("email")
                ? String(localized: "The server did not accept that email. Check it and try again.")
                : fields.contains { $0.hasPrefix("windows.") }
                    ? String(localized: "A window is outside your opening hours.")
                    : String(localized: "The server did not accept it. Check what you wrote and try again.")
        case .refused(let refusal): refusal.text
        case .account: String(localized: "The rest needs you to confirm it is you.")
        default: Notice.notConfirmed.detail
        }
    }

    /// The email about an invitation did not go out, or nobody knows whether it did. The person is invited all the same.
    private var emailNotice: Notice {
        let kept = String(localized: "The invitation is saved.")
        let notSent = String(localized: "The email was not sent.")
        return switch failure {
        case .noAnswer:
            Notice(
                head: String(localized: "Not confirmed."),
                detail: "\(kept) \(String(localized: "The server did not say if the email went out. Trying again cannot send it twice."))"
            )
        case .wait: Notice(head: notSent, detail: "\(kept) \(String(localized: "Several emails went out this hour, so try again later."))")
        case .offline, .refused, .account: Notice(head: notSent, detail: "\(kept) \(reason)")
        default: Notice(head: notSent, detail: "\(kept) \(String(localized: "Try again in a moment."))")
        }
    }

    var notice: Notice {
        if let visits {
            return Notice(
                head: String(localized: "Not removed."),
                detail: String(localized: "Visits still to come: \(visits.count), the first on \(SetupWords.dayText(visits.nextDay)). Give them to another groomer first.")
            )
        }
        if isOvertaken {
            return Notice(
                head: String(localized: "Already changed."),
                detail: String(localized: "Someone else changed this first. This screen shows what the salon has now.")
            )
        }
        if work == .invitation { return emailNotice }
        if isPartly {
            return Notice(head: String(localized: "Partly saved."), detail: "\(reason) \(String(localized: "Save again to send the rest."))")
        }
        return failure?.maybeSaved == true ? .notConfirmed : Notice(head: work.notDone, detail: reason)
    }
}
