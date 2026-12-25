import Foundation
import Observation

/// The money one location received on one day. It opens on today, goes back as far as the person wants, and never past today.
@MainActor
@Observable
final class DayMoneyModel {
    /// The day on screen. Nil until the salon's time zone is known, unless the start names one.
    private(set) var day: String?
    private(set) var locations: [SalonLocation] = []
    private(set) var location: SalonLocation?
    /// Why the latest read failed. Nil after a read that worked.
    private(set) var failure: APIFailure?

    /// What was read for each day, which stays on screen while it is read again.
    private var read: [String: DayMoney] = [:]
    @ObservationIgnored private let session: Session
    @ObservationIgnored private let salon: Membership
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date
    /// Counts the questions, so a late answer about another day changes nothing on screen.
    @ObservationIgnored private var asked = 0

    init(
        session: Session,
        salon: Membership,
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = Date.init,
        day: String? = nil
    ) {
        self.session = session
        self.salon = salon
        self.defaults = defaults
        self.now = now
        self.day = day
    }

    func load() async {
        asked += 1
        let mine = asked
        do {
            if location == nil {
                let found = try await session.salon.locations(of: salon.businessId)
                let wanted = defaults.string(forKey: locationKey)
                locations = found
                location = found.first { $0.id == wanted } ?? found.first
            }
            guard let location else {
                failure = .notFound
                return
            }
            let shown = day ?? today
            day = shown
            let money = try await session.desk.payments.dayMoney(on: shown, at: location.id, of: salon.businessId)
            let key = Self.key(shown, location)
            // An answer that left before the last question may be older than what is on screen.
            if mine == asked || read[key] == nil { read[key] = money }
            if mine == asked { failure = nil }
        } catch {
            if error == .signedOut {
                session.expire()
            } else if mine == asked {
                failure = error
            }
        }
    }

    /// The day before with -1, or the day after with 1. Tomorrow has no money yet.
    func move(by step: Int) async {
        guard let day, step < 0 || canGoForward else { return }
        await show(BookingDates.adding(days: step, to: day))
    }

    func show(_ other: String) async {
        day = other
        failure = nil
        await load()
    }

    func chooseLocation(_ id: String) async {
        guard let other = locations.first(where: { $0.id == id }), other.id != location?.id else { return }
        location = other
        defaults.set(other.id, forKey: locationKey)
        failure = nil
        await load()
    }

    var today: String { TodayModel.serviceDate(at: now(), in: location?.timeZone ?? .gmt) }

    var isToday: Bool { day == today }

    var canGoForward: Bool { day.map { $0 < today } ?? false }

    /// The money of the day on screen. Nil until it is read.
    var money: DayMoney? {
        guard let day, let location else { return nil }
        return read[Self.key(day, location)]
    }

    private static func key(_ day: String, _ location: SalonLocation) -> String { "\(day)/\(location.id)" }

    private var locationKey: String { "chosenLocationId.\(salon.businessId)" }
}
