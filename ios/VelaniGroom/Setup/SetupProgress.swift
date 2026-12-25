import Foundation

/// The three things a new salon needs before it can take a booking.
enum SetupStep: String, Equatable, Sendable, CaseIterable, Identifiable {
    case hours, services, team

    var id: String { rawValue }
}

/// What a step still lacks.
enum SetupGap: Equatable, Sendable {
    case noHours
    /// The salon offers drop-off windows and has none that fits its hours.
    case noWindows
    case noServices
    case noGroomer
    /// Groomers exist, but none works while the salon is open.
    case noShifts
    /// Groomers work, but none does a service the salon offers.
    case noServicesDone
    /// Everything the groomers can say is said. They need a service to do.
    case waitsForServices
}

/// Reads from what the server has whether the salon can take a booking.
///
/// A booking needs a location with hours and a way to arrive, a service with a
/// price, and a groomer who works while it is open and does that service. One
/// location that has all of it is enough.
struct SetupProgress: Equatable, Sendable {
    private(set) var hours: SetupGap?
    private(set) var services: SetupGap?
    private(set) var team: SetupGap?

    /// What a step lacks. A step that lacks nothing is done.
    func gap(_ step: SetupStep) -> SetupGap? {
        switch step {
        case .hours: hours
        case .services: services
        case .team: team
        }
    }

    /// True when a booking can be made: every step is done.
    var isDone: Bool { hours == nil && services == nil && team == nil }

    init(_ book: SetupBook) {
        let locations = book.locations.filter { !$0.isArchived }
        let open = locations.filter { !$0.hours.isEmpty }
        let ready = open.filter { !book.salon.offersWindows || $0.hasWindows }
        if open.isEmpty {
            hours = .noHours
        } else if ready.isEmpty {
            hours = .noWindows
        }

        let offered = SetupPlans.servicesInUse(book).filter { $0.kind == .main && !$0.prices.isEmpty }.map(\.id)
        if offered.isEmpty { services = .noServices }

        let groomers = SetupPlans.groomers(book)
        // While no location is ready, any location in use counts, so the steps can be done in any order.
        let working = groomers.filter { Self.worksWhileOpen($0, at: ready.isEmpty ? locations : ready) }
        if groomers.isEmpty {
            team = .noGroomer
        } else if working.isEmpty {
            team = .noShifts
        } else if offered.isEmpty {
            team = .waitsForServices
        } else if !working.contains(where: { $0.serviceIds.contains(where: offered.contains) }) {
            team = .noServicesDone
        }
    }

    /// True when a person has a shift that overlaps the hours of a location that is in use.
    private static func worksWhileOpen(_ member: TeamMember, at locations: [SetupLocation]) -> Bool {
        member.shifts.contains { shift in
            guard let location = locations.first(where: { $0.id == shift.locationId }) else { return false }
            if location.hours.isEmpty { return true }
            guard let day = location.hours.first(where: { $0.weekday == shift.weekday }) else { return false }
            return shift.startsAt < day.closesAt && shift.endsAt > day.opensAt
        }
    }
}
