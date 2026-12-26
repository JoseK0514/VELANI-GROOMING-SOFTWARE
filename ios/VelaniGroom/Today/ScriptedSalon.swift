#if DEBUG
import Foundation

/// A salon that answers from a script instead of the server. Tests and the
/// debug scenes use it; a release build does not contain it.
final class ScriptedSalon: SalonAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case locations, staff, day, visit, surcharges, apply, accept
    }

    /// One change that reached the salon, with the try it came in.
    struct Received: Equatable, Sendable {
        enum What: Equatable, Sendable {
            case change(VisitChange)
            case price(AcceptedPrice)
        }

        let what: What
        let visitId: String
        let attempt: Attempt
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
    private var allSurcharges: [Surcharge] = []
    /// What the salon offers besides what is on the visits.
    private var allServices: [BookedService] = []
    private var got: [Received] = []
    private var applied: Set<String> = []
    /// The visits a step changed here.
    private var moved: Set<String> = []
    private var lostAnswers = 0
    private var isDayHeld = false
    private var isVisitHeld = false
    private var slowness: Duration?

    init(
        locations: [SalonLocation],
        staff: [StaffMember] = [],
        day: SalonDay? = nil,
        visits: [VisitDetail] = [],
        surcharges: [Surcharge] = [],
        services: [BookedService] = []
    ) {
        self.allLocations = locations
        self.allStaff = staff
        self.anyDay = day
        self.allSurcharges = surcharges
        self.allServices = services
        for detail in visits { details[detail.visit.id] = detail }
    }

    var calls: [Call] { lock.withLock { made } }
    /// The "location/date" of each day that was asked for, in order.
    var askedDays: [String] { lock.withLock { asked } }

    /// Every change that arrived, in order, whether or not it was a repeat.
    var received: [Received] { lock.withLock { got } }

    /// Applies the next changes and then loses the answer, as a connection that drops on the way back does.
    func loseAnswers(_ count: Int) {
        lock.withLock { lostAnswers = count }
    }

    /// Keeps back the answers to the day that are asked for from now on, as they stand when asked, until `releaseDay`.
    func holdDay() {
        lock.withLock { isDayHeld = true }
    }

    func releaseDay() {
        lock.withLock { isDayHeld = false }
    }

    /// Keeps back the answers to a visit that are asked for from now on, as they stand when asked, until `releaseVisit`.
    func holdVisit() {
        lock.withLock { isVisitHeld = true }
    }

    func releaseVisit() {
        lock.withLock { isVisitHeld = false }
    }

    /// How long the salon thinks about a step, so a film shows the work.
    func takes(_ time: Duration) {
        lock.withLock { slowness = time }
    }

    private var isHoldingDay: Bool { lock.withLock { isDayHeld } }
    private var isHoldingVisit: Bool { lock.withLock { isVisitHeld } }
    private var thinks: Duration? { lock.withLock { slowness } }

    /// Every visit as it stands.
    var everyVisit: [VisitDetail] { lock.withLock { Array(details.values) } }

    /// The time zone a location keeps its days in.
    func zone(of locationId: String) -> TimeZone? {
        lock.withLock { allLocations.first { $0.id == locationId }?.timeZone }
    }

    /// These visits with what each still owes, after the money recorded here since.
    func stillUnpaid(_ visits: [UnpaidVisit]?) -> [UnpaidVisit]? {
        lock.withLock {
            visits?.compactMap { visit -> UnpaidVisit? in
                var visit = visit
                visit.dueCents = details[visit.id]?.visit.dueCents ?? visit.dueCents
                return visit.dueCents > 0 ? visit : nil
            }
        }
    }

    /// Replaces a visit, as when someone else at the salon moved it.
    func set(_ detail: VisitDetail) {
        lock.withLock { details[detail.visit.id] = detail }
    }

    /// Changes a visit the way a step does, so the day shows it too.
    func change(_ visitId: String, _ work: (VisitDetail) -> Result<VisitDetail, APIFailure>) -> Result<VisitDetail, APIFailure> {
        lock.withLock {
            guard let detail = details[visitId] else { return .failure(.notFound) }
            let result = work(detail)
            if case .success(let changed) = result {
                details[visitId] = changed
                moved.insert(visitId)
            }
            return result
        }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// Someone changes the salon's settings on another page.
    func set(locations: [SalonLocation], staff: [StaffMember]) {
        lock.withLock {
            allLocations = locations
            allStaff = staff
        }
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
        let answer: SalonDay = try run(.day) {
            asked.append("\(locationId)/\(serviceDate)")
            guard var day = days[locationId] ?? anyDay else { return nil }
            day.serviceDate = serviceDate
            // A visit that was moved here shows as moved in the day too, as it would at a real salon.
            day.visits = day.visits.map { visit in moved.contains(visit.id) ? details[visit.id]?.visit ?? visit : visit }
            return day
        }
        while isHoldingDay { await Task.yield() }
        return answer
    }

    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail {
        let answer: VisitDetail = try run(.visit) { details[id] }
        while isHoldingVisit { await Task.yield() }
        return answer
    }

    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge] {
        try run(.surcharges) { allSurcharges }
    }

    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        if let thinks { try? await Task.sleep(for: thinks) }
        let result: Result<VisitDetail, APIFailure> = lock.withLock {
            made.append(.apply)
            if let failure = failures[.apply] { return .failure(failure) }
            got.append(Received(what: .change(change), visitId: visitId, attempt: attempt))
            guard var detail = details[visitId] else { return .failure(.notFound) }
            // A try the salon has seen before changes nothing: it gets the visit as it stands.
            let isRepeat = applied.contains(attempt.key)
            if !isRepeat, change == .checkIn, detail.visit.status == .scheduled, !isSameDay(attempt.at, detail.visit.dropOffFrom) {
                return .failure(.refused(.notToday))
            }
            if applied.insert(attempt.key).inserted {
                guard let moved = Self.moved(detail, by: change, at: attempt.at) else {
                    return .failure(.moved(StatusConflict(status: detail.visit.status, byName: nil, at: detail.visit.statusSince)))
                }
                detail = moved
                details[visitId] = detail
                self.moved.insert(visitId)
            }
            if lostAnswers > 0 {
                lostAnswers -= 1
                return .failure(.noAnswer)
            }
            return .success(detail)
        }
        return try result.get()
    }

    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int {
        let result: Result<Int, APIFailure> = lock.withLock {
            made.append(.accept)
            if let failure = failures[.accept] { return .failure(failure) }
            got.append(Received(what: .price(price), visitId: visitId, attempt: attempt))
            guard var detail = details[visitId] else { return .failure(.notFound) }
            let total = price.lines.reduce(0) { $0 + $1.cents }
            if applied.insert(attempt.key).inserted {
                // Once the pet is ready the price can only go down.
                let before = detail.visit.status == .ready ? detail.acceptedTotalCents : nil
                if let before, total > before { return .failure(.invalid(fields: ["lines"])) }
                guard detail.visit.status == .checkedIn || detail.visit.status == .inProgress || before != nil else {
                    return .failure(.moved(StatusConflict(status: detail.visit.status, byName: nil, at: detail.visit.statusSince)))
                }
                detail.visit.isPriceAccepted = true
                let known = detail.services + allServices
                detail.services = price.lines.compactMap { line in
                    guard case .service(let id, _) = line else { return nil }
                    return known.first { $0.id == id }
                }
                detail.visit.services = detail.services.map(\.name)
                detail.visit.quotedFromCents = detail.services.reduce(0) { $0 + $1.fromCents }
                detail.visit.quotedToCents = detail.services.reduce(0) { $0 + $1.toCents }
                if let entries = detail.money?.entries { detail.money?.balance = Balance(charge: total, entries: entries) }
                detail.visit.dueCents = detail.money?.balance.dueCents ?? total
                detail.acceptedTotalCents = total
                detail.acceptedLines = price.lines
                detail.acceptance = Acceptance(id: attempt.key, by: price.acceptedBy, method: price.method, at: attempt.at)
                details[visitId] = detail
                moved.insert(visitId)
            }
            if lostAnswers > 0 {
                lostAnswers -= 1
                return .failure(.noAnswer)
            }
            return .success(total)
        }
        return try result.get()
    }

    /// The lock is held.
    private func isSameDay(_ one: Date, _ other: Date) -> Bool {
        let zone = allLocations.first?.timeZone ?? .current
        return TodayModel.serviceDate(at: one, in: zone) == TodayModel.serviceDate(at: other, in: zone)
    }

    /// The visit after one step, by the server's own rules. Nil when the step does not start from where the visit stands.
    private static func moved(_ detail: VisitDetail, by change: VisitChange, at moment: Date) -> VisitDetail? {
        var detail = detail
        let before = detail.visit.status
        let after: VisitStatus
        var correction: String?
        switch change {
        case .checkIn:
            guard before == .scheduled else { return nil }
            after = .checkedIn
        case .undoCheckIn(let reason):
            guard before == .checkedIn else { return nil }
            after = .scheduled
            correction = reason
        case .start:
            guard before == .checkedIn else { return nil }
            after = .inProgress
        case .markReady:
            guard before == .checkedIn || before == .inProgress else { return nil }
            after = .ready
        case .returnToGrooming(let reason):
            guard before == .ready else { return nil }
            after = .inProgress
            correction = reason
        }
        detail.visit.status = after
        detail.visit.statusSince = moment
        detail.visit.steps = steps(after)
        detail.events.append(VisitEvent(
            id: "event-\(detail.events.count + 1)",
            status: after,
            from: before,
            at: moment,
            actorId: detail.events.last?.actorId ?? "",
            correctionReason: correction
        ))
        return detail
    }

    /// The steps the server offers from each status to a person who may take them all. A pet is checked in only on its day.
    static func steps(_ status: VisitStatus, isToday: Bool = true) -> Set<VisitStep> {
        switch status {
        case .scheduled: isToday ? [.checkIn, .cancel, .markNoShow, .reschedule, .changeServices] : [.cancel, .reschedule, .changeServices]
        case .checkedIn: [.acceptPrice, .start, .markReady]
        case .inProgress: [.acceptPrice, .markReady]
        case .ready: [.pickUp, .returnToGrooming, .lowerPrice]
        case .completed, .cancelled, .noShow: []
        }
    }
}
#endif
