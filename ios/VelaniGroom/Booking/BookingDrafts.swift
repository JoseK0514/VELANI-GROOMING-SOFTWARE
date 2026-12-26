import Foundation

/// A booking a person left before it was finished. It holds ids and times, and
/// nothing that names a client or a pet.
struct BookingDraft: Codable, Equatable, Sendable {
    struct Time: Codable, Equatable, Sendable {
        var locationId: String
        var serviceDate: String
        var groomerId: String
        var dropOff: DropOff
    }

    /// The visit it would have become. Used again, so the server can never save it twice.
    var visitId: String
    /// It was sent and no answer said whether it was saved.
    var isSent = false
    var services: [String]
    /// It started from the pet's last visit.
    var isAgain = false
    var weeks: WeekChoice?
    /// The day the person chose, also while no time on it is.
    var day: String?
    var time: Time?
}

/// The unfinished bookings of one person at one salon, one for each pet, kept on this device for a week.
struct BookingDrafts {
    private struct Kept: Codable {
        var petId: String
        var draft: BookingDraft
        var at: Date
    }

    /// What every key starts with. The session forgets them all when the person leaves.
    static let name = "bookingDrafts"
    private static let timeKept: TimeInterval = 7 * 86_400
    private static let mostKept = 20

    private let defaults: UserDefaults
    private let key: String
    private let now: () -> Date

    init(defaults: UserDefaults, businessId: String, memberId: String, now: @escaping () -> Date) {
        self.defaults = defaults
        self.now = now
        key = "\(Self.name).\(businessId).\(memberId)"
    }

    func read(_ petId: String) -> BookingDraft? {
        all().first { $0.petId == petId }?.draft
    }

    func keep(_ petId: String, _ draft: BookingDraft) {
        write(all().filter { $0.petId != petId } + [Kept(petId: petId, draft: draft, at: now())])
    }

    func forget(_ petId: String) {
        let kept = all()
        if kept.contains(where: { $0.petId == petId }) { write(kept.filter { $0.petId != petId }) }
    }

    private func write(_ kept: [Kept]) {
        if kept.isEmpty {
            defaults.removeObject(forKey: key)
        } else if let data = try? JSONEncoder().encode(Self.latest(kept)) {
            defaults.set(data, forKey: key)
        }
    }

    /// One that may be saved stays, or its pet could be booked twice.
    private static func latest(_ kept: [Kept]) -> [Kept] {
        let left = Set(kept.filter { !$0.draft.isSent }.suffix(mostKept).map(\.petId))
        return kept.filter { $0.draft.isSent || left.contains($0.petId) }
    }

    /// What cannot be read, such as a draft of an older version of the app, is as good as gone.
    private func all() -> [Kept] {
        guard let data = defaults.data(forKey: key), let kept = try? JSONDecoder().decode([Kept].self, from: data) else { return [] }
        let oldest = now().addingTimeInterval(-Self.timeKept)
        return kept.filter { $0.at > oldest }
    }
}
