import Foundation
import Observation

/// The calendar: a week or a month of days, and the visits of the one chosen.
///
/// The visits of every day on screen come in one question, so the number under
/// a day is how many pets are booked. How many places a day has left is only
/// known one day at a time, so the calendar asks it for the chosen day alone.
@MainActor
@Observable
final class CalendarModel {
    enum Span: Equatable, Sendable { case week, month }

    private(set) var span: Span
    /// The chosen day. Nil until the salon's time zone is known, unless the start names one.
    private(set) var day: String?
    private(set) var rules: BookingRules?
    private(set) var location: BookingLocation?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false

    let salon: Membership

    /// What was read for each week or month, by its first day. It stays on screen while it is read again.
    private var read: [String: [CalendarVisit]] = [:]
    private var dayPlaces: [String: DayPlaces] = [:]
    @ObservationIgnored private let session: Session
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date
    /// Counts the questions, so an answer for days no longer on screen changes nothing there.
    @ObservationIgnored private var asked = 0
    /// The salon's rules are read again with the next load.
    @ObservationIgnored private var areRulesOld = false

    init(
        session: Session,
        salon: Membership,
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = Date.init,
        span: Span = .week,
        day: String? = nil
    ) {
        self.session = session
        self.salon = salon
        self.defaults = defaults
        self.now = now
        self.span = span
        self.day = day
    }

    /// Owners and front desk book. A groomer sees their own visits.
    var canBook: Bool { salon.roles.owner || salon.roles.frontDesk }

    func load() async {
        asked += 1
        let mine = asked
        isLoading = true
        defer { if mine == asked { isLoading = false } }
        do {
            // What is missing may have been set up since.
            if rules == nil || areRulesOld || !gaps.isEmpty {
                let found = try await session.desk.booking.rules(of: salon.businessId)
                let wanted = location?.id ?? defaults.string(forKey: locationKey)
                rules = found
                location = found.locations.first { $0.id == wanted } ?? found.locations.first
                areRulesOld = false
            }
            guard let location else {
                failure = .notFound
                return
            }
            if day == nil { day = today }
            let (key, from, to) = shown
            let visits = try await session.desk.booking.visits(from: from, to: to, at: location.id, of: salon.businessId)
            // An answer that left before the last question may be older than what is on screen.
            if mine == asked || read[key] == nil { read[key] = visits }
            guard mine == asked else { return }
            failure = nil
            await loadPlaces()
        } catch {
            if error == .signedOut {
                session.expire()
            } else if mine == asked {
                failure = error
            }
        }
    }

    /// Reads the calendar as it comes on screen, with the hours, the services and the staff that may have changed meanwhile.
    func refresh() async {
        areRulesOld = true
        await load()
    }

    /// How full the chosen day gets. The calendar works without it, so a failure only leaves the line out.
    private func loadPlaces() async {
        guard let day, let location, !isClosed(day) else { return }
        do {
            let found = try await session.desk.booking.places(on: day, at: location.id, of: salon.businessId)
            dayPlaces["\(day)/\(location.id)"] = found
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                dayPlaces["\(day)/\(location.id)"] = nil
            }
        }
    }

    func choose(_ other: String) async {
        guard other != day else { return }
        let before = shown.key
        day = other
        if shown.key == before, read[before] != nil {
            await loadPlaces()
        } else {
            await load()
        }
    }

    func show(_ other: Span) async {
        guard other != span else { return }
        span = other
        await load()
    }

    /// The week or the month before, or after.
    func move(by step: Int) async {
        guard let day else { return }
        await choose(span == .week ? BookingDates.adding(days: 7 * step, to: day) : BookingDates.adding(months: step, to: day))
    }

    func chooseLocation(_ id: String) async {
        guard let other = rules?.locations.first(where: { $0.id == id }), other.id != location?.id else { return }
        location = other
        defaults.set(other.id, forKey: locationKey)
        read = [:]
        dayPlaces = [:]
        await load()
    }

    /// Shows the day a visit was just booked for or moved to, and reads it again.
    func saved(at dropOff: Date) async {
        day = TodayModel.serviceDate(at: dropOff, in: zone)
        await load()
    }

    var zone: TimeZone { location?.timeZone ?? .gmt }

    var today: String { TodayModel.serviceDate(at: now(), in: zone) }

    var days: [String] {
        guard let day else { return [] }
        return span == .week ? BookingDates.week(of: day) : BookingDates.month(of: day)
    }

    var showsToday: Bool { days.contains(today) }

    /// The visits of the week or month on screen. Nil until they are read.
    var visits: [CalendarVisit]? { day == nil ? nil : read[shown.key] }

    /// How many pets are booked on a day, or nil while that is not known. A cancelled visit does not count.
    func count(on day: String) -> Int? {
        visits?.count { $0.serviceDate == day && $0.visit.isBooked }
    }

    /// The chosen day's visits, in drop-off order.
    var booked: [DayVisit] { ofTheDay.filter(\.isBooked) }

    /// The chosen day's cancelled visits and no-shows.
    var notComing: [DayVisit] { ofTheDay.filter { !$0.isBooked } }

    private var ofTheDay: [DayVisit] {
        (visits ?? [])
            .filter { $0.serviceDate == day }
            .map(\.visit)
            .sorted { $0.dropOffFrom == $1.dropOffFrom ? $0.petName < $1.petName : $0.dropOffFrom < $1.dropOffFrom }
    }

    var places: DayPlaces? {
        guard let day, let location else { return nil }
        return dayPlaces["\(day)/\(location.id)"]
    }

    func isClosed(_ day: String) -> Bool {
        guard let hours = location?.hours, !hours.isEmpty else { return false }
        return hours.allSatisfy { $0.weekday != BookingDates.weekday(of: day) }
    }

    /// What an owner still has to set up before anything can be booked.
    var gaps: [BookingRules.Gap] {
        guard canBook, let rules, let location else { return [] }
        return rules.gaps(at: location)
    }

    var showsGroomers: Bool { canBook && (rules?.groomers.count ?? 0) > 1 }

    /// The days asked for in one question, and the name they are kept under.
    private var shown: (key: String, from: String, to: String) {
        let days = days
        let from = days.first ?? ""
        return ("\(span)/\(from)/\(location?.id ?? "")", from, days.last ?? "")
    }

    private var locationKey: String { "chosenLocationId.\(salon.businessId)" }
}

private extension DayVisit {
    var isBooked: Bool { status != .cancelled && status != .noShow }
}
