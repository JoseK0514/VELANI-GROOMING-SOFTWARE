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
        /// The visits they are about, each once, in drop-off order.
        let visits: [DayVisit]
        var id: String { kind.rawValue }
    }

    private(set) var day: SalonDay?
    /// Why the latest load failed. Nil after a load that worked.
    private(set) var failure: APIFailure?
    /// When the list on screen was read.
    private(set) var loadedAt: Date?
    private(set) var isLoading = false
    private(set) var locations: [SalonLocation] = []
    private(set) var location: SalonLocation?
    private(set) var staff: [StaffMember] = []

    let salon: Membership

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var knowsStaff = false

    /// How long a list may sit on screen before Today reads it again.
    static let refreshEvery: Duration = .seconds(30)

    init(
        session: Session,
        salon: Membership,
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = Date.init,
        location: SalonLocation? = nil,
        day: SalonDay? = nil,
        loadedAt: Date? = nil,
        failure: APIFailure? = nil
    ) {
        self.session = session
        self.salon = salon
        self.defaults = defaults
        self.now = now
        self.location = location
        self.locations = location.map { [$0] } ?? []
        self.day = day
        self.loadedAt = loadedAt
        self.failure = failure
    }

    /// Reads the day again. The first call also reads the locations and the staff.
    func load() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            if locations.isEmpty {
                let found = try await session.salon.locations(of: salon.businessId)
                guard !found.isEmpty else {
                    failure = .notFound
                    return
                }
                locations = found
                let remembered = defaults.string(forKey: locationKey)
                location = found.first { $0.id == remembered } ?? found[0]
            }
            guard let location else { return }
            if !knowsStaff {
                staff = try await session.salon.staff(of: salon.businessId)
                knowsStaff = true
            }
            let fresh = try await session.salon.day(
                Self.serviceDate(at: now(), in: location.timeZone),
                at: location.id,
                of: salon.businessId
            )
            // The person may have switched location while the answer travelled.
            guard location.id == self.location?.id else { return }
            day = fresh
            loadedAt = now()
            failure = nil
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                failure = error
            }
        }
    }

    /// Puts a visit that just moved into the list at once, then reads the day
    /// again: the places taken and what needs attention are the server's to say.
    func took(_ visit: DayVisit) {
        guard day != nil else { return }
        // A visit that was just booked is not in the list yet. The read below brings it if it is for today.
        if let index = day?.visits.firstIndex(where: { $0.id == visit.id }) {
            day?.visits[index] = visit
        }
        reading = Task { await readAfterChange() }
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
        day = nil
        loadedAt = nil
        failure = nil
        // A load for the old location may be on its way. Wait for it, then read the new one.
        while isLoading { await Task.yield() }
        await load()
    }

    var sections: [Section] {
        guard let day else { return [] }
        return DayGroup.allCases.compactMap { group in
            let visits = day.visits.filter { DayGroup($0.status) == group }
            return visits.isEmpty ? nil : Section(group: group, visits: visits)
        }
    }

    var attention: [Attention] {
        guard let day else { return [] }
        return AttentionItem.Kind.allCases.compactMap { kind in
            let items = day.attention.filter { $0.kind == kind }
            guard !items.isEmpty else { return nil }
            let ids = Set(items.compactMap(\.visitId))
            return Attention(kind: kind, count: items.count, visits: day.visits.filter { ids.contains($0.id) })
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
