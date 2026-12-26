import Foundation
import Observation

/// What Today shows and when it asks the server again.
///
/// The list on screen stays where it is while a reload runs. When a reload
/// fails, the last list stays too, with the time it was read, because an old
/// list a person can see is worth more than an empty screen.
@MainActor
@Observable
final class TodayModel {
    /// One group of the day with the visits in it, in drop-off order.
    struct Section: Equatable, Identifiable {
        let group: DayGroup
        let visits: [DayVisit]
        var id: Int { group.rawValue }
    }

    /// Everything of one kind that needs a person.
    struct Attention: Equatable, Identifiable {
        let kind: AttentionItem.Kind
        /// How many items the server listed, including those about no visit on this day.
        let count: Int
        /// The visits they are about, each once, in drop-off order. A visit whose groomer left can be on a later day.
        let visits: [DayVisit]
        var id: String { kind.rawValue }
        /// The names beside it say how many there are, until they are too many to count at a glance.
        var showsCount: Bool { count > max(1, visits.count) || count > 3 }
    }

    /// The day as it was last read, with the visits that moved since.
    private(set) var day: SalonDay?
    /// The day as the list shows it. It waits while the list is covered, so a row travels where the person can see it.
    private(set) var shown: SalonDay?
    /// The pets that just became ready in front of the person. Their rows get the combed line.
    private(set) var justReady: Set<String> = []
    /// True once the last pet left in front of the person.
    private(set) var sawLastLeave = false
    /// Why the latest load failed. Nil after a load that worked.
    private(set) var failure: APIFailure?
    /// When the list on screen was read.
    private(set) var loadedAt: Date?
    private(set) var isLoading = false
    private(set) var locations: [SalonLocation] = []
    private(set) var location: SalonLocation?
    private(set) var staff: [StaffMember] = []
    /// What is typed over the list, as typed. It filters what is on the day and asks the server nothing.
    var search = ""

    let salon: Membership

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var knowsStaff = false
    /// This model read the locations itself, and was not given one to start with.
    @ObservationIgnored private var hasReadSalon = false
    /// The locations and the staff are read again with the next load.
    @ObservationIgnored private var isSalonOld = false
    /// How many times a visit was put in the list by hand.
    @ObservationIgnored private var taken = 0
    @ObservationIgnored private var isCovered = false
    /// The pets whose line was combed already. Each gets it once.
    @ObservationIgnored private var combed: Set<String> = []
    /// How a change that moves rows is made. The screen says it, because only the screen can move them.
    @ObservationIgnored private var move: @MainActor (() -> Void) -> Void = { change in change() }

    /// How long a list may sit on screen before Today reads it again.
    static let refreshEvery: Duration = .seconds(30)
    /// After a longer break than this, in seconds, what changed meanwhile is
    /// news to nobody's eyes: it shows at once and nothing plays.
    static let longBreak: TimeInterval = 90

    init(
        session: Session,
        salon: Membership,
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = Date.init,
        location: SalonLocation? = nil,
        day: SalonDay? = nil,
        loadedAt: Date? = nil,
        failure: APIFailure? = nil,
        search: String = ""
    ) {
        self.session = session
        self.salon = salon
        self.defaults = defaults
        self.now = now
        self.location = location
        self.locations = location.map { [$0] } ?? []
        self.day = day
        self.shown = day
        self.loadedAt = loadedAt
        self.failure = failure
        self.search = search
    }

    /// Reads the day again. The first call also reads the locations and the staff.
    func load() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        let isAgain = isSalonOld
        isSalonOld = false
        do {
            if locations.isEmpty || isAgain {
                let found = try await session.salon.locations(of: salon.businessId)
                guard !found.isEmpty else {
                    failure = .notFound
                    return
                }
                hasReadSalon = true
                locations = found
                let wanted = location?.id ?? defaults.string(forKey: locationKey)
                let current = found.first { $0.id == wanted } ?? found[0]
                // The location on screen is no longer in use, and its day goes with it.
                if let location, location.id != current.id { clearDay() }
                location = current
            }
            guard let location else { return }
            if !knowsStaff || isAgain {
                staff = try await session.salon.staff(of: salon.businessId)
                knowsStaff = true
            }
            let before = taken
            let fresh = try await session.salon.day(
                Self.serviceDate(at: now(), in: location.timeZone),
                at: location.id,
                of: salon.businessId
            )
            // The person may have switched location while the answer travelled.
            guard location.id == self.location?.id else { return }
            // An answer that left before a visit moved here would send its row back. A newer read is on its way.
            guard before == taken else { return }
            let moment = now()
            let isLate = loadedAt.map { moment.timeIntervalSince($0) > Self.longBreak } ?? false
            day = fresh
            loadedAt = moment
            show(isLate: isLate)
            failure = nil
        } catch {
            if isAgain { isSalonOld = true }
            if error == .signedOut {
                session.expire()
            } else {
                failure = error
            }
        }
    }

    /// Reads the day as the list comes on screen. Someone may have changed the
    /// locations or the staff on another page, so those are read again with it.
    func refresh() async {
        if hasReadSalon { isSalonOld = true }
        await load()
    }

    /// Puts a visit that just moved into the list at once, then reads the day
    /// again: the places taken and what needs attention are the server's to say.
    func took(_ visit: DayVisit) {
        guard day != nil else { return }
        taken += 1
        // A visit that was just booked is not in the list yet. The read below brings it if it is for today.
        if let index = day?.visits.firstIndex(where: { $0.id == visit.id }) {
            day?.visits[index] = visit
            show()
        }
        reading = Task { await readAfterChange() }
    }

    /// The list is on the screen, and `move` is how it moves its rows.
    func uncover(_ move: @escaping @MainActor (() -> Void) -> Void) {
        self.move = move
        isCovered = false
        show()
    }

    /// Something else is over the list, such as an open visit. What changes meanwhile shows when it is seen again.
    func cover() {
        isCovered = true
        endCombing()
    }

    /// The lines have been combed.
    func endCombing() {
        if !justReady.isEmpty { justReady = [] }
    }

    /// Brings the list up to date. Rows travel only when a pet changed group in
    /// front of the person. A first look, another day or location, and a list
    /// read after a long break are in their place at once.
    private func show(isLate: Bool = false) {
        guard shown != day else { return }
        guard let shown, let day, shown.serviceDate == day.serviceDate, !isLate else {
            if self.shown?.serviceDate != self.day?.serviceDate { sawLastLeave = false }
            self.shown = self.day
            return
        }
        guard !isCovered else { return }
        let groups = Dictionary(shown.visits.map { ($0.id, DayGroup($0.status)) }) { first, _ in first }
        let travels = day.visits.contains { visit in groups[visit.id].map { $0 != DayGroup(visit.status) } ?? false }
        if travels {
            move { place() }
        } else {
            place()
        }
    }

    /// Shows the day as it stands, and notes what the person just saw happen.
    private func place() {
        guard let shown, let day else { return }
        let waited = Set(shown.visits.filter { $0.status != .ready }.map(\.id))
        let fresh = Set(day.visits.filter { $0.status == .ready && waited.contains($0.id) }.map(\.id)).subtracting(combed)
        if !fresh.isEmpty { justReady = fresh }
        combed.formUnion(fresh)
        if !day.everyoneHasGone {
            sawLastLeave = false
        } else if !shown.everyoneHasGone, shown.occupancy.occupiedPlaces > 0 {
            sawLastLeave = true
        }
        self.shown = day
    }

    /// The read that follows the last change. A test waits for it.
    @ObservationIgnored private(set) var reading: Task<Void, Never>?

    /// A read already on its way may have left before the change, so this one starts after it.
    private func readAfterChange() async {
        while isLoading { await Task.yield() }
        await load()
    }

    /// Shows another location's day. The phone remembers the choice for this salon.
    func choose(_ other: SalonLocation) async {
        guard other.id != location?.id else { return }
        location = other
        defaults.set(other.id, forKey: locationKey)
        clearDay()
        failure = nil
        // A load for the old location may be on its way. Wait for it, then read the new one.
        while isLoading { await Task.yield() }
        await load()
    }

    private func clearDay() {
        search = ""
        day = nil
        shown = nil
        justReady = []
        sawLastLeave = false
        loadedAt = nil
    }

    var isSearching: Bool { !search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    /// The groups of the list on screen, with only what matches while someone looks for a pet.
    var sections: [Section] {
        guard let day = shown else { return [] }
        let found = day.visits.filter { $0.matches(search) }
        return DayGroup.allCases.compactMap { group in
            let visits = found.filter { DayGroup($0.status) == group }
            return visits.isEmpty ? nil : Section(group: group, visits: visits)
        }
    }

    /// What needs a person now. The list itself passes the day it shows to `attention(in:)`.
    var attention: [Attention] { attention(in: day) }

    func attention(in day: SalonDay?) -> [Attention] {
        guard let day else { return [] }
        return AttentionItem.Kind.allCases.compactMap { kind in
            let items = day.attention.filter { $0.kind == kind }
            guard !items.isEmpty else { return nil }
            let ids = Set(items.compactMap(\.visitId))
            // A visit on a later day comes with its item.
            let elsewhere = items.compactMap(\.visit)
            return Attention(kind: kind, count: items.count, visits: elsewhere.isEmpty ? day.visits.filter { ids.contains($0.id) } : elsewhere)
        }
    }

    /// Owners and front desk see every groomer's pets, so each row says whose
    /// it is, once the salon has more than one groomer. A groomer sees only
    /// their own.
    var showsGroomers: Bool {
        (salon.roles.owner || salon.roles.frontDesk) && staff.filter(\.isGroomer).count > 1
    }

    var hasSeveralLocations: Bool { locations.count > 1 }

    /// The name of a person at the salon, for the history of a visit.
    func name(of memberId: String) -> String? {
        staff.first { $0.id == memberId }?.name
    }

    /// The day on screen, as a moment inside it, for the line above the title.
    var shownDate: Date {
        guard let location, let day else { return now() }
        return Self.noon(of: day.serviceDate, in: location.timeZone) ?? now()
    }

    /// Noon of a date the server named, in the salon's time zone.
    nonisolated static func noon(of serviceDate: String, in timeZone: TimeZone) -> Date? {
        let parts = serviceDate.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }

    /// The salon's date at this moment, the way the server names dates.
    nonisolated static func serviceDate(at moment: Date, in timeZone: TimeZone) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let parts = calendar.dateComponents([.year, .month, .day], from: moment)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    private var locationKey: String { "chosenLocationId.\(salon.businessId)" }
}

extension DayVisit {
    /// True when the pet, the client or the breed has every word of the search
    /// at the start of one of its words. Accents and capitals make no difference.
    func matches(_ search: String) -> Bool {
        func words(_ text: String) -> [String] {
            text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).split(whereSeparator: \.isWhitespace).map(String.init)
        }
        let said = words([petName, customerName, breed ?? ""].joined(separator: " "))
        return words(search).allSatisfy { word in said.contains { $0.hasPrefix(word) } }
    }
}

extension SalonDay {
    /// True when pets came today and the last one has left. The places taken are
    /// the whole salon's, so a groomer who sees only their own pets is not told
    /// so while others still wait.
    var everyoneHasGone: Bool {
        occupancy.occupiedPlaces == 0
            && visits.contains { $0.status == .completed }
            && visits.allSatisfy { ![DayGroup.arriving, .inSalon, .ready].contains(DayGroup($0.status)) }
    }
}
