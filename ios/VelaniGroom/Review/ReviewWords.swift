import Foundation

/// How a step that was not applied is told: who took it, why it was not applied and what was written with it.
enum ReviewWords {
    struct Fact: Equatable {
        let label: String
        let value: String
        var note: String?
    }

    static var info: ScreenInfo {
        ScreenInfo(title: String(localized: "About changes to review"), items: [
            .init(
                head: String(localized: "Why they are here"),
                text: String(localized: "Someone took a step without a connection, and the visit had changed before the step arrived. It was not applied, and it waits here so nobody's work is lost.")
            ),
            .init(
                head: String(localized: "What to do"),
                text: String(localized: "Open the visit and see where it stands. If something is missing, add it there.")
            ),
            .init(
                head: String(localized: "Marking it as reviewed"),
                text: String(localized: "The change leaves this list. The visit does not change.")
            ),
        ])
    }

    /// How many wait, for the row in More. Nothing while they are being counted.
    @MainActor
    static func count(_ model: ReviewModel) -> String? {
        if model.countFailure != nil { return String(localized: "Check changes") }
        guard let waiting = model.waiting else { return nil }
        if waiting.count == 0 { return String(localized: "None") }
        return waiting.count.formatted() + (waiting.hasMore ? "+" : "")
    }

    /// "Today", "Yesterday" or the date, over the steps taken that day.
    static func dayTitle(_ entry: ReviewEntry, now: Date, in zone: TimeZone) -> String {
        let date = TodayModel.serviceDate(at: entry.change.at, in: zone)
        let today = TodayModel.serviceDate(at: now, in: zone)
        if date == today { return String(localized: "Today") }
        if date == BookingDates.adding(days: -1, to: today) { return String(localized: "Yesterday") }
        return DayWords.dateLine(entry.change.at, in: zone)
    }

    /// What the salon has to know first: the step is not on the visit.
    static func notApplied(_ entry: ReviewEntry) -> String {
        let pet = entry.detail?.visit.petName ?? String(localized: "a pet")
        let words = switch entry.change.step {
        case .checkIn: String(localized: "\(pet)'s check-in was not applied")
        case .startGrooming: String(localized: "The start of \(pet)'s grooming was not applied")
        case .markReady: String(localized: "Marking \(pet) ready was not applied")
        case .completePickup: String(localized: "\(pet)'s pickup was not applied")
        case .acceptPrice: String(localized: "\(pet)'s price was not applied")
        case nil: String(localized: "A change to \(pet)'s visit was not applied")
        }
        // A visit that could not be read has "a pet" in front.
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    /// "Rosa checked Luna in at 2:15 PM"
    static func attempted(_ entry: ReviewEntry, in zone: TimeZone, language: AppLanguage = .current) -> String {
        let who = entry.by ?? String(localized: "Someone who left the salon")
        let pet = entry.detail?.visit.petName ?? String(localized: "a pet")
        let when = DayWords.clock(entry.change.at, in: zone, language: language)
        return switch entry.change.step {
        case .checkIn: String(localized: "\(who) checked \(pet) in at \(when)")
        case .startGrooming: String(localized: "\(who) started grooming \(pet) at \(when)")
        case .markReady: String(localized: "\(who) marked \(pet) ready at \(when)")
        case .completePickup: String(localized: "\(who) recorded the pickup of \(pet) at \(when)")
        case .acceptPrice: String(localized: "\(who) recorded a price for \(pet) at \(when)")
        case nil: String(localized: "\(who) changed the visit of \(pet) at \(when)")
        }
    }

    /// The last thing that had happened to the visit when the step arrived.
    static func lastBefore(_ entry: ReviewEntry) -> VisitEvent? {
        entry.detail?.events
            .filter { $0.knownAt <= entry.change.receivedAt }
            .reduce(nil) { last, event in
                guard let last, last.knownAt > event.knownAt else { return event }
                return last
            }
    }

    /// Why the step was not applied: where the visit stood when it arrived.
    static func whyNot(_ entry: ReviewEntry) -> String {
        let step = entry.change.step
        switch lastBefore(entry)?.status {
        case .cancelled: return String(localized: "The appointment had been cancelled.")
        case .noShow: return String(localized: "The visit had been marked as a no-show.")
        case .scheduled: return String(localized: "The pet was not checked in.")
        case .checkedIn, .inProgress:
            if step == .completePickup { return String(localized: "The pet was not ready for pickup.") }
            if lastBefore(entry)?.status == .checkedIn { return String(localized: "Grooming had not started.") }
            return String(localized: "The visit had already changed.")
        case .ready where step == .acceptPrice: return String(localized: "The pet was already ready for pickup.")
        case .completed: return String(localized: "The pet had already been picked up.")
        case .ready, nil: return String(localized: "The visit had already changed.")
        }
    }

    /// What was written with the step, who changed the visit first and where it stands now.
    static func facts(_ entry: ReviewEntry, staff: [StaffMember], in zone: TimeZone) -> [Fact] {
        let change = entry.change
        let written = change.written
        var facts: [Fact] = []
        if let cents = written.totalCents { facts.append(Fact(label: String(localized: "Price"), value: DayWords.money(cents))) }
        if let name = written.acceptedBy { facts.append(Fact(label: String(localized: "Accepted by"), value: name)) }
        if let name = written.pickedUpBy { facts.append(Fact(label: String(localized: "Picked up by"), value: name)) }
        if let name = written.authorizedBy { facts.append(Fact(label: String(localized: "Authorized by"), value: name)) }
        if let outcome = written.outcome { facts.append(Fact(label: String(localized: "Service"), value: outcome.name)) }
        if let reason = written.reason { facts.append(Fact(label: String(localized: "Reason"), value: reason)) }
        let before = lastBefore(entry)
        if let before, before.from != nil {
            facts.append(Fact(
                label: before.title,
                value: staff.first { $0.id == before.actorId }?.name ?? String(localized: "Someone who left the salon"),
                note: DayWords.moment(before.at, visitDay: change.at, in: zone)
            ))
        }
        if let visit = entry.detail?.visit, visit.status != before?.status {
            facts.append(Fact(label: String(localized: "Visit now"), value: visit.statusLine(in: zone).text))
        }
        // A step that took this long to arrive was taken without a connection.
        if change.receivedAt.timeIntervalSince(change.at) > 5 * 60 {
            facts.append(Fact(label: String(localized: "Sent"), value: DayWords.moment(change.receivedAt, visitDay: change.at, in: zone)))
        }
        return facts
    }
}

private extension VisitEvent {
    var knownAt: Date { recordedAt ?? at }
}
