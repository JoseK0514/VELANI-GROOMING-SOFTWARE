import Foundation

/// How long after the last visit the next one is looked for.
enum WeekChoice: Int, Codable, Equatable, Hashable, Sendable {
    /// Stands in for the weeks that have already gone by.
    case soon = 0
    case four = 4, six = 6, eight = 8

    private static let offered: [WeekChoice] = [.four, .six, .eight]

    /// The day to look from. The weeks count from the last visit.
    func day(after last: String, today: String) -> String {
        self == .soon ? BookingDates.adding(days: 1, to: today) : BookingDates.adding(days: 7 * rawValue, to: last)
    }

    /// 4, 6 and 8 weeks after the last visit. The ones that have gone by become one choice: soon.
    static func choices(after last: String, today: String) -> [WeekChoice] {
        let ahead = offered.filter { $0.day(after: last, today: today) > today }
        return ahead.count == offered.count ? ahead : [.soon] + ahead
    }

    /// The choice nearest to how often the pet comes, or six weeks when nobody noted it. The longer one of two that are as near.
    static func usual(among choices: [WeekChoice], weeks: Int?) -> WeekChoice {
        let usual = weeks ?? 6
        let nearest = offered.reversed().min { abs($0.rawValue - usual) < abs($1.rawValue - usual) } ?? .six
        return choices.contains(nearest) ? nearest : choices.first ?? .soon
    }
}

/// What is different from the last visit, so the person decides and nothing changes unseen.
enum SinceLast: Equatable, Sendable {
    case retired(TwoNames)
    case noPrice(TwoNames)
    case price(TwoNames, was: PriceRange, now: PriceRange)

    var isPrice: Bool {
        if case .price = self { true } else { false }
    }
}

/// The groomer of the last visit, and why the next one cannot be with them.
struct LastGroomer: Equatable, Sendable {
    enum Problem: Equatable, Sendable { case gone, otherServices }

    let id: String
    let name: String
    var problem: Problem?
}

extension BookingRules {
    /// The services of the last visit that the salon still offers with a price for this pet.
    func stillOffered(_ last: BookedVisit, for pet: HouseholdPet, file: PetFile) -> [String] {
        last.detail.services.map(\.id).filter { id in
            services.first { $0.id == id }?.price(for: pet.size, file: file) != nil
        }
    }

    func sinceLast(_ last: BookedVisit, for pet: HouseholdPet, file: PetFile) -> [SinceLast] {
        last.detail.services.compactMap { was in
            guard let service = services.first(where: { $0.id == was.id }) else { return .retired(was.name) }
            guard let price = service.price(for: pet.size, file: file) else { return .noPrice(service.name) }
            let before = PriceRange(fromCents: was.fromCents, toCents: was.toCents)
            return price == before ? nil : .price(service.name, was: before, now: price)
        }
    }

    func groomer(of last: BookedVisit, for services: [String]) -> LastGroomer? {
        guard let groomer = last.detail.visit.groomer else { return nil }
        guard let now = groomers.first(where: { $0.id == groomer.id }) else {
            return LastGroomer(id: groomer.id, name: groomer.name, problem: .gone)
        }
        return LastGroomer(id: now.id, name: now.name, problem: services.allSatisfy(now.serviceIds.contains) ? nil : .otherServices)
    }
}

extension BookedVisit {
    /// The clock time of the drop-off, and whether it was a window.
    func near(in zone: TimeZone) -> DaysQuestion.Near {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let parts = calendar.dateComponents([.hour, .minute], from: detail.visit.dropOffFrom)
        return .init(
            time: String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0),
            isWindow: detail.visit.dropOffFrom != detail.visit.dropOffTo
        )
    }
}

extension SuitableDay {
    /// True when the day still offers each pet the place that was chosen.
    func holds(_ chosen: [Place]) -> Bool {
        chosen.allSatisfy { one in
            places.contains { $0.petId == one.petId && $0.groomer.id == one.groomer.id && $0.dropOff.isSameTime(as: one.dropOff) }
        }
    }
}
