import Foundation

/// Makes a new id. Tests pass their own.
typealias NewId = () -> String

/// Times of day the way the server writes them, "HH:MM".
enum ClockTime {
    static func minutes(_ time: String) -> Int {
        (Int(time.prefix(2)) ?? 0) * 60 + (Int(time.suffix(2)) ?? 0)
    }

    static func text(_ minutes: Int) -> String {
        String(format: "%02d:%02d", minutes / 60, minutes % 60)
    }
}

/// From one time to another on one day. The id names a shift; hours have no use for it.
struct Span: Equatable, Identifiable, Sendable {
    let id: String
    var from: String
    var to: String
}

struct WeekDay: Equatable, Identifiable, Sendable {
    let weekday: Int
    var isOn: Bool
    /// Kept while the day is off, so turning it back on brings its times back.
    var spans: [Span]

    var id: Int { weekday }
}

/// A week of hours or shifts to change.
struct Week: Equatable, Sendable {
    /// Monday first, the way a salon talks about its week. 0 is Sunday.
    static let order = [1, 2, 3, 4, 5, 6, 0]

    var days: [WeekDay]

    /// One stretch of time on a weekday, as hours and shifts both have.
    private struct Stretch {
        var weekday: Int
        var id: String?
        var from: String
        var to: String
    }

    /// The hours of a location, or a start for one that has not said its hours: Monday to Saturday, 9 to 5.
    init(hoursOf location: SetupLocation, newId: NewId) {
        self.init(location.hours.map { Stretch(weekday: $0.weekday, id: nil, from: $0.opensAt, to: $0.closesAt) }, newId: newId)
    }

    /// A person's shifts at one location. Someone without any starts from the salon's hours.
    init(shiftsOf member: TeamMember, at location: SetupLocation, newId: NewId) {
        let own = member.shifts.filter { $0.locationId == location.id }
        guard !own.isEmpty else {
            self.init(hoursOf: location, newId: newId)
            return
        }
        self.init(own.map { Stretch(weekday: $0.weekday, id: $0.id, from: $0.startsAt, to: $0.endsAt) }, newId: newId)
    }

    private init(_ stretches: [Stretch], newId: NewId) {
        let from = stretches.first?.from ?? "09:00"
        let to = stretches.first?.to ?? "17:00"
        days = Self.order.map { weekday in
            let own = stretches.filter { $0.weekday == weekday }
            guard !own.isEmpty else {
                return WeekDay(weekday: weekday, isOn: stretches.isEmpty && weekday != 0, spans: [Span(id: newId(), from: from, to: to)])
            }
            return WeekDay(weekday: weekday, isOn: true, spans: own.map { Span(id: $0.id ?? newId(), from: $0.from, to: $0.to) })
        }
    }

    /// The days whose end is not after their start.
    var faults: [Int] {
        days.filter { day in day.isOn && day.spans.contains { $0.to <= $0.from } }.map(\.weekday)
    }

    var hasADay: Bool { days.contains(where: \.isOn) }
    var isReady: Bool { hasADay && faults.isEmpty }

    /// True when the days that are on do not all have the same times.
    var varies: Bool {
        let times = days.filter(\.isOn).map { day in day.spans.map { "\($0.from)-\($0.to)" } }
        return times.contains { $0 != times.first }
    }

    /// Gives every other day that is on the times of the first one.
    mutating func copyFirstDay(newId: NewId) {
        guard let first = days.first(where: \.isOn) else { return }
        for index in days.indices where days[index].isOn && days[index].weekday != first.weekday {
            days[index].spans = first.spans.map { Span(id: newId(), from: $0.from, to: $0.to) }
        }
    }

    mutating func toggle(_ weekday: Int) {
        for index in days.indices where days[index].weekday == weekday { days[index].isOn.toggle() }
    }

    mutating func set(_ spanId: String, from: String? = nil, to: String? = nil) {
        for day in days.indices {
            for span in days[day].spans.indices where days[day].spans[span].id == spanId {
                if let from { days[day].spans[span].from = from }
                if let to { days[day].spans[span].to = to }
            }
        }
    }

    /// The week as the server keeps hours: one entry a day, Sunday first.
    var hours: [DayHours] {
        days.filter(\.isOn)
            .compactMap { day in day.spans.first.map { DayHours(weekday: day.weekday, opensAt: $0.from, closesAt: $0.to) } }
            .sorted { $0.weekday < $1.weekday }
    }

    /// The week as shifts at one location.
    func shifts(at locationId: String) -> [Shift] {
        days.filter(\.isOn).flatMap { day in
            day.spans.map { Shift(id: $0.id, locationId: locationId, weekday: day.weekday, startsAt: $0.from, endsAt: $0.to) }
        }
    }
}

// MARK: Opening hours

/// Someone whose shifts are the salon's hours, so a change to the hours can move them too.
struct Follower: Equatable, Sendable {
    let memberId: String
    let name: String
    /// An id for a shift on each weekday, made once so that sending again sends the same shifts.
    let shiftIds: [String]
}

struct HoursDraft: Equatable, Sendable {
    let locationId: String
    var week: Week
    let followers: [Follower]
    /// Whether the followers' shifts change with the hours.
    var movesShifts = true

    init(_ book: SetupBook, at location: SetupLocation, newId: NewId) {
        locationId = location.id
        week = Week(hoursOf: location, newId: newId)
        let hours = location.hours.map { "\($0.weekday) \($0.opensAt) \($0.closesAt)" }.sorted()
        followers = SetupPlans.onTeam(book).compactMap { member in
            let shifts = member.shifts.filter { $0.locationId == location.id }
            // Before the salon has hours, any shifts were only a guess at them.
            let follows = hours.isEmpty || shifts.map { "\($0.weekday) \($0.startsAt) \($0.endsAt)" }.sorted() == hours
            guard !shifts.isEmpty, follows else { return nil }
            let ids = (0...6).map { weekday in shifts.first { $0.weekday == weekday }?.id ?? newId() }
            return Follower(memberId: member.id, name: member.name, shiftIds: ids)
        }
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        guard let location = book.locations.first(where: { $0.id == locationId }) else { return [] }
        let hours = week.hours
        var plan: [SetupChange] = []
        if location.hours != hours {
            plan.append(.hours(locationId: locationId, version: location.version, hours))
        }
        guard movesShifts else { return plan }
        for follower in followers {
            guard let member = book.members.first(where: { $0.id == follower.memberId }) else { continue }
            let shifts = hours.map {
                Shift(id: follower.shiftIds[$0.weekday], locationId: locationId, weekday: $0.weekday, startsAt: $0.opensAt, endsAt: $0.closesAt)
            }
            plan += SetupPlans.shiftChange(member, at: locationId, to: shifts)
        }
        return plan
    }
}

// MARK: How clients arrive

enum ArrivalWay: String, Equatable, Sendable, CaseIterable {
    case windows, exact, both
}

extension DropOffWindow {
    /// The days this window is offered: the ones the salon is open for all of it.
    func days(_ hours: [DayHours]) -> [Int] {
        Week.order.filter { weekday in
            hours.contains { $0.weekday == weekday && $0.opensAt <= opensAt && closesAt <= $0.closesAt }
        }
    }

    /// True when clients can be offered this window on some day.
    func isOffered(_ hours: [DayHours]) -> Bool { !days(hours).isEmpty }
}

extension SetupLocation {
    /// True when the salon has a window to offer at this location.
    var hasWindows: Bool { windows.contains { $0.isOffered(hours) } }
}

struct ArrivalDraft: Equatable, Sendable {
    let locationId: String
    var way: ArrivalWay
    private(set) var windows: [DropOffWindow]
    /// The windows are the app's suggestion. The salon has none yet.
    private(set) var isSuggestion: Bool

    init(_ book: SetupBook, at location: SetupLocation, newId: NewId) {
        locationId = location.id
        isSuggestion = location.windows.isEmpty
        windows = location.windows.isEmpty ? Self.suggestedWindows(location.hours, newId: newId) : location.windows
        // A salon that has no windows yet starts from windows alone. The owner can add exact times.
        if !book.salon.offersWindows {
            way = .exact
        } else {
            way = location.windows.isEmpty || !book.salon.offersExactTimes ? .windows : .both
        }
    }

    /// Two-hour windows that fit every day the salon opens. The last one ends at
    /// least an hour before the earliest closing, so there is time left to groom.
    static func suggestedWindows(_ hours: [DayHours], newId: NewId) -> [DropOffWindow] {
        guard let opens = hours.map({ ClockTime.minutes($0.opensAt) }).max(),
              let closes = hours.map({ ClockTime.minutes($0.closesAt) }).min()
        else { return [] }
        var windows: [DropOffWindow] = []
        var at = opens
        while at + 180 <= closes {
            windows.append(DropOffWindow(id: newId(), opensAt: ClockTime.text(at), closesAt: ClockTime.text(at + 120)))
            at += 120
        }
        // A short day still gets one window.
        if windows.isEmpty, closes > opens {
            windows.append(DropOffWindow(id: newId(), opensAt: ClockTime.text(opens), closesAt: ClockTime.text(closes)))
        }
        return windows
    }

    static func inOrder(_ windows: [DropOffWindow]) -> [DropOffWindow] {
        windows.sorted { ($0.opensAt, $0.id) < ($1.opensAt, $1.id) }
    }

    func isReady(_ hours: [DayHours]) -> Bool {
        way == .exact || (!windows.isEmpty && windows.allSatisfy { $0.closesAt > $0.opensAt && $0.isOffered(hours) })
    }

    /// Fits the suggestion to new hours. The owner's own windows stay.
    mutating func follow(_ hours: [DayHours], newId: NewId) {
        guard isSuggestion else { return }
        // A window keeps its place in the list and only its times change.
        let kept = windows.map(\.id)
        windows = Self.suggestedWindows(hours, newId: newId).enumerated().map { index, window in
            DropOffWindow(id: index < kept.count ? kept[index] : window.id, opensAt: window.opensAt, closesAt: window.closesAt)
        }
    }

    /// From here on the list is the owner's own. It no longer follows the hours.
    mutating func set(_ id: String, opensAt: String? = nil, closesAt: String? = nil) {
        isSuggestion = false
        for index in windows.indices where windows[index].id == id {
            if let opensAt { windows[index].opensAt = opensAt }
            if let closesAt { windows[index].closesAt = closesAt }
        }
    }

    mutating func remove(_ id: String) {
        isSuggestion = false
        windows.removeAll { $0.id == id }
    }

    mutating func addWindow(newId: NewId) {
        let last = windows.map { ClockTime.minutes($0.closesAt) }.max() ?? 0
        let from = min(last == 0 ? 9 * 60 : last, 22 * 60 - 1)
        isSuggestion = false
        windows.append(DropOffWindow(id: newId(), opensAt: ClockTime.text(from), closesAt: ClockTime.text(from + 120)))
    }

    func plan(_ book: SetupBook) -> [SetupChange] {
        guard let location = book.locations.first(where: { $0.id == locationId }) else { return [] }
        let sorted = Self.inOrder(windows)
        var plan: [SetupChange] = []
        // The windows go first, so clients are never offered windows that are not there.
        if way != .exact, location.windows != sorted {
            plan.append(.windows(locationId: locationId, version: location.version, sorted))
        }
        var salon = book.salon
        salon.offersWindows = way != .exact
        salon.offersExactTimes = way != .windows
        return plan + SetupPlans.settings(salon, book)
    }
}

/// Hours and the way clients arrive in one go, for a salon that has said neither.
struct OpeningDraft: Equatable, Sendable {
    private(set) var hours: HoursDraft
    var arrival: ArrivalDraft

    init(_ book: SetupBook, at location: SetupLocation, newId: NewId) {
        hours = HoursDraft(book, at: location, newId: newId)
        arrival = ArrivalDraft(book, at: location, newId: newId)
        arrival.follow(hours.week.hours, newId: newId)
    }

    /// Changes the week. Suggested windows follow it until the owner changes one.
    mutating func setWeek(_ week: Week, newId: NewId) {
        hours.week = week
        if week.isReady { arrival.follow(week.hours, newId: newId) }
    }

    var isReady: Bool { hours.week.isReady && arrival.isReady(hours.week.hours) }

    func plan(_ book: SetupBook) -> [SetupChange] {
        hours.plan(book) + arrival.plan(book)
    }
}
