#if DEBUG
import Foundation

/// A salon that answers from a script instead of the server. Tests and the
/// debug scenes use it; a release build does not contain it.
final class ScriptedSalon: SalonAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case locations, staff, day, visit
    }

    private let lock = NSLock()
    private var allLocations: [SalonLocation]
    private var allStaff: [StaffMember]
    private var days: [String: SalonDay] = [:]
    private var anyDay: SalonDay?
    private var details: [String: VisitDetail] = [:]
    private var failures: [Call: APIFailure] = [:]
    private var made: [Call] = []
    private var asked: [String] = []

    init(locations: [SalonLocation], staff: [StaffMember] = [], day: SalonDay? = nil, visits: [VisitDetail] = []) {
        self.allLocations = locations
        self.allStaff = staff
        self.anyDay = day
        for detail in visits { details[detail.visit.id] = detail }
    }

    var calls: [Call] { lock.withLock { made } }
    /// The "location/date" of each day that was asked for, in order.
    var askedDays: [String] { lock.withLock { asked } }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// The day every location answers with, whatever the date.
    func set(_ day: SalonDay) {
        lock.withLock { anyDay = day }
    }

    func set(_ day: SalonDay, at locationId: String) {
        lock.withLock { days[locationId] = day }
    }

    private func run<Value>(_ call: Call, _ answer: () -> Value?) throws(APIFailure) -> Value {
        let result: Result<Value, APIFailure> = lock.withLock {
            made.append(call)
            if let failure = failures[call] { return .failure(failure) }
            guard let value = answer() else { return .failure(.notFound) }
            return .success(value)
        }
        return try result.get()
    }

    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation] {
        try run(.locations) { allLocations }
    }

    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember] {
        try run(.staff) { allStaff }
    }

    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay {
        try run(.day) {
            asked.append("\(locationId)/\(serviceDate)")
            guard var day = days[locationId] ?? anyDay else { return nil }
            day.serviceDate = serviceDate
            return day
        }
    }

    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail {
        try run(.visit) { details[id] }
    }
}
#endif
