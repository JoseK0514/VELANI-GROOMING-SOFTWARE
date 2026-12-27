import Foundation

/// The words the calendar and booking show.
enum BookingWords {
    // MARK: Days

    /// "December 2026"
    static func monthTitle(_ date: String, locale: Locale = .autoupdatingCurrent) -> String {
        capital(format(date, Date.FormatStyle(locale: locale).month(.wide).year()), locale)
    }

    /// "Thursday, December 24"
    static func dayTitle(_ date: String, locale: Locale = .autoupdatingCurrent) -> String {
        DayWords.dateLine(BookingDates.moment(date), in: .gmt, locale: locale)
    }

    /// "Thu", for the head of a column.
    static func weekdayShort(_ date: String, locale: Locale = .autoupdatingCurrent) -> String {
        capital(format(date, Date.FormatStyle(locale: locale).weekday(.abbreviated)).replacingOccurrences(of: ".", with: ""), locale)
    }

    /// What a day says to somebody who cannot see its place in the week.
    static func dayLabel(_ date: String, count: Int?, isClosed: Bool) -> String {
        let title = dayTitle(date)
        if isClosed { return String(localized: "\(title). Closed.") }
        guard let count else { return title }
        return String(localized: "\(title). Pets booked: \(count).")
    }

    private static func format(_ date: String, _ style: Date.FormatStyle) -> String {
        var style = style
        style.timeZone = .gmt
        return BookingDates.moment(date).formatted(style)
    }

    private static func capital(_ text: String, _ locale: Locale) -> String {
        text.prefix(1).uppercased(with: locale) + text.dropFirst()
    }

    // MARK: Times

    static func time(_ dropOff: DropOff, in zone: TimeZone) -> String {
        DayWords.window(from: dropOff.start, to: dropOff.end, in: zone)
    }

    /// "Thursday, December 24, 9:00 AM with Kiara Vega"
    static func whenAndWho(_ visit: DayVisit, in zone: TimeZone) -> String {
        let when = "\(DayWords.dateLine(visit.dropOffFrom, in: zone)), \(DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone))"
        guard let groomer = visit.groomer?.name else { return when }
        return String(localized: "\(when) with \(groomer)")
    }

    /// "9:00 AM with Kiara Vega"
    static func place(_ choice: TimeChoice, in zone: TimeZone) -> String {
        place(choice.groomer.name, choice.dropOff, in: zone)
    }

    static func place(_ groomer: String, _ dropOff: DropOff, in zone: TimeZone) -> String {
        String(localized: "\(time(dropOff, in: zone)) with \(groomer)")
    }

    /// A time that follows a word, such as "Book for 3:30 PM".
    static func spokenTime(_ dropOff: DropOff, in zone: TimeZone) -> String {
        dropOff.isWindow ? time(dropOff, in: zone) : DayWords.clock(dropOff.start, in: zone)
    }

    /// "About 2 hours", or "About 1 hour 30 minutes". Past an hour, to the nearest quarter of one.
    static func duration(_ minutes: Int) -> String {
        let step = minutes < 58 ? 5 : 15
        let whole = max(step, (minutes + step / 2) / step * step)
        guard whole >= 60 else { return String(localized: "About \(whole) minutes") }
        let hours = String(localized: "\(whole / 60) hours")
        let rest = whole % 60
        return rest == 0 ? String(localized: "About \(hours)") : String(localized: "About \(hours) \(rest) minutes")
    }

    static func placesLeft(_ count: Int) -> String {
        String(localized: "\(count) places")
    }

    /// How full the chosen day gets, or that nobody works that day.
    static func dayLine(isClosed: Bool, places: DayPlaces?) -> String? {
        if isClosed { return String(localized: "The salon is closed this day.") }
        guard let places else { return nil }
        let (taken, all) = (places.plannedPlaces, places.holdingPlaces)
        if taken >= all { return String(localized: "Full at the busiest time: \(taken) of \(all) places.") }
        return String(localized: "Places taken at the busiest time: \(taken) of \(all)")
    }

    // MARK: The next visit after the last one

    static func weeks(_ choice: WeekChoice) -> String {
        choice == .soon ? String(localized: "Soon") : String(localized: "\(choice.rawValue) weeks")
    }

    /// Spanish starts a price range with a word: "De $45.00 a $60.00". Inside a sentence that word is in lower case.
    private static func priceInSentence(_ price: PriceRange) -> String {
        let text = DayWords.price(from: price.fromCents, to: price.toCents)
        // "From" loses its capital. A currency written with letters, as in US$45.00, keeps it.
        guard text.dropFirst().first?.isLowercase == true else { return text }
        return text.prefix(1).lowercased() + text.dropFirst()
    }

    /// What is not as it was at the last visit, and what the person can do about it.
    static func sinceLast(_ change: SinceLast, language: AppLanguage = .current) -> String {
        switch change {
        case .retired(let name):
            String(localized: "The salon no longer offers \(name.text(in: language)). You can choose another service.")
        case .noPrice(let name):
            String(localized: "\(name.text(in: language)) has no price for a pet this size. You can choose another service.")
        case .price(let name, let was, let now):
            String(localized: "\(name.text(in: language)) was \(priceInSentence(was)) and is now \(priceInSentence(now)).")
        }
    }

    static func lastGroomer(_ groomer: LastGroomer) -> String? {
        switch groomer.problem {
        case .gone: String(localized: "\(groomer.name) no longer works here. These dates are with another groomer.")
        case .otherServices: String(localized: "\(groomer.name) does not do all of these services. These dates are with another groomer.")
        case nil: nil
        }
    }

    /// Why there is no date to choose.
    @MainActor
    static func noDates(_ model: BookingModel) -> String {
        guard let suitable = model.suitable else { return "" }
        let from = DayWords.dayInSentence(BookingDates.moment(suitable.from), in: .gmt)
        let until = DayWords.dayInSentence(BookingDates.moment(suitable.until), in: .gmt)
        let waiting = model.pets.filter { $0.saved == nil }
        if waiting.count > 1 { return String(localized: "No day has room for all of them from \(from) to \(until).") }
        if !model.anyGroomer, let groomer = waiting.first.flatMap(model.groomerOfLast), groomer.problem == nil {
            return String(localized: "\(groomer.name) has no open time from \(from) to \(until).")
        }
        return String(localized: "No groomer has an open time from \(from) to \(until).")
    }

    /// A booking for this pet that was left before it was sent, or before anybody knew what became of it.
    @MainActor
    static func kept(_ entry: PetBooking, in model: BookingModel) -> Notice? {
        guard let kept = entry.kept else { return nil }
        var when = ""
        if let time = kept.time, let groomer = model.rules?.groomers.first(where: { $0.id == time.groomerId }) {
            when = "\(dayTitle(time.serviceDate)), \(place(groomer.name, time.dropOff, in: model.zone))"
        }
        if kept.time == nil, let day = kept.day { when = dayTitle(day) }
        return Notice(head: String(localized: "You left an appointment for \(entry.pet.name) unfinished."), detail: when)
    }

    // MARK: What went wrong

    /// The reason alone. Nil for an answer that got lost.
    static func because(_ failure: APIFailure, pet: String) -> String? {
        switch failure {
        case .booking(let reason): reason.text(pet: pet)
        case .refused(let reason): reason.text
        case .offline: String(localized: "The phone has no connection.")
        case .wait: String(localized: "The server is busy. Try again in a moment.")
        case .notFound: String(localized: "The salon no longer has this record.")
        case .invalid, .conflict: String(localized: "The server did not accept it. Close this and start again.")
        default: nil
        }
    }

    static var maybeSaved: String { String(localized: "The server did not answer. Trying again cannot save it twice.") }

    /// Why the open times could not be read.
    static func readTrouble(_ failure: APIFailure) -> Notice {
        switch failure {
        case .booking(let reason): Notice(head: String(localized: "No times to show."), detail: reason.text(pet: ""))
        case .refused(let reason): Notice(head: String(localized: "No times to show."), detail: reason.text)
        default: unread(failure)
        }
    }

    static func unread(_ failure: APIFailure) -> Notice {
        switch failure {
        case .offline: Notice(head: String(localized: "No connection."), detail: String(localized: "The phone has no connection."))
        case .refused(let reason): Notice(head: String(localized: "Not available."), detail: reason.text)
        default: Notice(head: String(localized: "The server did not answer."), detail: String(localized: "Try again in a moment."))
        }
    }
}

extension BookingRules.Gap {
    var text: String {
        switch self {
        case .hours: String(localized: "Opening hours")
        case .dropOffTimes: String(localized: "Drop-off windows or exact times")
        case .services: String(localized: "Services")
        case .prices: String(localized: "Prices for the services")
        case .groomers: String(localized: "At least one groomer")
        case .groomerServices: String(localized: "Which services each groomer does")
        case .shifts: String(localized: "The hours each groomer works")
        }
    }
}

extension BookingRefusal {
    /// Why, and what to do about it.
    func text(pet: String) -> String {
        [why(pet: pet), wayOn].compactMap { $0 }.joined(separator: " ")
    }

    func why(pet: String) -> String {
        switch self {
        case .full: String(localized: "That time just filled.")
        case .petBusy: String(localized: "\(pet) already has a visit at that time.")
        case .petNotBookable: String(localized: "The record of \(pet) is archived, so it cannot be booked.")
        case .serviceRetired: String(localized: "The salon stopped offering one of these services.")
        case .noPrice: String(localized: "One of these services has no price for a pet this size.")
        case .cannotDoService: String(localized: "That groomer does not do all of these services.")
        case .outsideShift: String(localized: "The groomer does not work at that time.")
        case .groomerGone: String(localized: "That groomer no longer works here.")
        case .wayNotOffered: String(localized: "The salon changed how it takes bookings.")
        case .depositNeeded: String(localized: "This client missed too many visits.")
        case .past: String(localized: "That day has passed.")
        case .closed: String(localized: "The salon is closed that day.")
        }
    }

    private var wayOn: String? {
        switch self {
        case .full, .petBusy, .cannotDoService, .outsideShift, .wayNotOffered: String(localized: "Choose another time.")
        case .groomerGone: String(localized: "Choose another.")
        case .past, .closed: String(localized: "Choose another day.")
        case .serviceRetired: String(localized: "Choose the services again.")
        case .noPrice: String(localized: "Choose another service, or ask an owner to add the price.")
        case .depositNeeded: String(localized: "Add a deposit, or ask an owner to book.")
        case .petNotBookable: nil
        }
    }
}

extension PetBooking {
    /// Why this pet is not booked, or booked and not checked in.
    var notice: Notice? {
        guard let trouble else { return nil }
        // The button leads to the times, so the words only say what happened.
        if case .booking(let refusal) = trouble, saved == nil, choice == nil, refusal.needsAnotherTime {
            return Notice(head: String(localized: "\(pet.name) needs a new time."), detail: refusal.why(pet: pet.name))
        }
        let reason = BookingWords.because(trouble, pet: pet.name)
        if saved != nil {
            return Notice(head: String(localized: "\(pet.name) is booked, not checked in."), detail: reason ?? BookingWords.maybeSaved)
        }
        if let reason {
            return Notice(head: mayBeSaved ? notConfirmed : String(localized: "\(pet.name) is not booked."), detail: reason)
        }
        // The request left and nothing came back, so the visit may exist.
        return Notice(head: notConfirmed, detail: BookingWords.maybeSaved)
    }

    private var notConfirmed: String { String(localized: "Could not confirm that \(pet.name) is booked.") }

    /// Where this pet stands once another one of the same booking was saved.
    var standing: String {
        if saved != nil { return String(localized: "\(pet.name) is booked") }
        return mayBeSaved ? String(localized: "\(pet.name) is not confirmed yet") : String(localized: "\(pet.name) is not booked yet")
    }
}

extension BookingModel {
    /// The button that sends the booking.
    var sendTitle: String {
        let waiting = pets.filter { $0.saved == nil }
        if !pets.isEmpty && waiting.isEmpty { return String(localized: "Check in") }
        let later = waiting.compactMap(\.choice).filter(\.isLater)
        if waiting.count == 1, let only = later.first {
            return String(localized: "Book for \(BookingWords.spokenTime(only.dropOff, in: zone))")
        }
        if purpose == .walkIn && later.isEmpty && !isForLater { return String(localized: "Book and check in") }
        // Some of them stay and some come back later.
        if !later.isEmpty && later.count < waiting.count {
            return String(localized: "Book \(waiting.count) pets, check in \(waiting.count - later.count)")
        }
        if waiting.count > 1 { return String(localized: "Book \(waiting.count) pets") }
        // The others are booked, so the button names the one that is left.
        if pets.count > 1, let left = waiting.first { return String(localized: "Book \(left.pet.name)") }
        return String(localized: "Book")
    }

    var sendingLine: String? {
        switch working {
        case .booking(let pet): String(localized: "Booking \(pet)")
        case .checkingIn(let pet): String(localized: "Checking in \(pet)")
        case nil: nil
        }
    }
}

extension ChangesModel.Work {
    func line(pet: String) -> String {
        switch self {
        case .move: String(localized: "Moving \(pet)")
        case .services: String(localized: "Changing the services")
        case .reassign: String(localized: "Changing the groomer")
        case .confirm: String(localized: "Marking as confirmed")
        case .cancel: String(localized: "Cancelling the appointment")
        case .noShow: String(localized: "Marking the no-show")
        }
    }

    var notDone: String {
        switch self {
        case .move: String(localized: "Not moved.")
        case .services: String(localized: "The services did not change.")
        case .reassign: String(localized: "The groomer did not change.")
        case .confirm: String(localized: "Not marked as confirmed.")
        case .cancel: String(localized: "Not cancelled.")
        case .noShow: String(localized: "Not marked as a no-show.")
        }
    }

    /// What the server just saved, in words that name it.
    func savedNotice(_ visit: DayVisit, in zone: TimeZone) -> Notice {
        switch self {
        case .move: Notice(head: String(localized: "Moved."), detail: BookingWords.whenAndWho(visit, in: zone))
        case .services: Notice(head: String(localized: "Services changed."), detail: DayWords.services(visit.services))
        case .reassign: Notice(head: String(localized: "Groomer changed."), detail: visit.groomer?.name ?? String(localized: "No groomer"))
        case .confirm: Notice(head: String(localized: "Marked as confirmed."), detail: BookingWords.whenAndWho(visit, in: zone))
        case .cancel: Notice(head: String(localized: "Appointment cancelled."), detail: String(localized: "The place is open for another pet."))
        case .noShow: Notice(head: String(localized: "Marked as a no-show."), detail: String(localized: "The place is open for another pet."))
        }
    }
}

extension ChangesModel.Trouble {
    /// True when someone else changed the visit first, so there is nothing to try again.
    var isOvertaken: Bool {
        switch failure {
        case .moved, .conflict, .notFound: true
        default: false
        }
    }

    func notice(pet: String, in zone: TimeZone) -> Notice {
        if isOvertaken {
            // The same words as for a step of the visit that came too late.
            return VisitModel.Trouble(work: .checkingIn, failure: failure).notice(in: zone)
        }
        return Notice(head: work.notDone, detail: tooLong(pet) ?? BookingWords.because(failure, pet: pet) ?? BookingWords.maybeSaved)
    }

    /// Why the visit cannot hold other services at the time it has.
    private func tooLong(_ pet: String) -> String? {
        guard work == .services, case .booking(let reason) = failure else { return nil }
        return switch reason {
        case .full:
            String(localized: "They need more time than the groomer has then. Move the appointment first, or choose fewer services.")
        case .petBusy:
            String(localized: "They would run into another visit of \(pet). Move the appointment first, or choose fewer services.")
        case .cannotDoService:
            String(localized: "The groomer does not do all of these services. Change the groomer first, or choose others.")
        case .outsideShift:
            String(localized: "The groomer's day ends before that. Move the appointment first, or choose fewer services.")
        default: nil
        }
    }
}

/// The reasons an appointment gets cancelled. The chosen one stays with the visit as written here.
enum CancelReason: CaseIterable, Sendable {
    case customerAsked
    case petIsSick
    case salonCannot

    var text: String {
        switch self {
        case .customerAsked: String(localized: "Customer asked")
        case .petIsSick: String(localized: "Pet is sick")
        case .salonCannot: String(localized: "Salon cannot take it that day")
        }
    }
}
