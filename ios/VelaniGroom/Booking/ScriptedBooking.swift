#if DEBUG
import Foundation

/// A calendar that answers from a script and keeps the server's rules: one pet
/// in each place, and never the same visit twice. Tests and the debug scenes
/// use it; a release build does not contain it.
final class ScriptedBooking: BookingAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case rules, visits, places, households, household, petFile, lastVisit, openTimes, suitableDays, book, booked, change
    }

    struct Script: Sendable {
        var rules: BookingRules
        var households: [Household] = []
        var files: [String: PetFile] = [:]
        /// The visits already on the calendar.
        var visits: [CalendarVisit] = []
        /// Each of them in full, for the ones a test opens.
        var details: [BookedVisit] = []
        /// The latest completed visit of each pet that has one.
        var lastVisits: [String: BookedVisit] = [:]
        var places = DayPlaces(holdingPlaces: 8, plannedPlaces: 0)
        /// The drop-offs a day offers. Each groomer who does the services and works that day has them all.
        var dropOffs: @Sendable (String) -> [DropOff] = { _ in [] }
        /// The visits kept by the salon's own script, so a check-in after a booking finds the visit.
        var salon: ScriptedSalon?
    }

    struct Sent: Equatable, Sendable {
        let visit: NewVisit
        let attempt: Attempt
    }

    struct Changed: Equatable, Sendable {
        let change: BookingChange
        let visitId: String
        let attempt: Attempt
    }

    private let lock = NSLock()
    private var script: Script
    private var made: [Call] = []
    private var sent: [Sent] = []
    private var changed: [Changed] = []
    private var asked: [TimesQuestion] = []
    private var askedDays: [DaysQuestion] = []
    private var read: [String] = []
    private var searched: [String] = []
    private var saved: [String: BookedVisit] = [:]
    private var order: [String] = []
    private var failures: [Call: APIFailure] = [:]
    private var refusals: [String: BookingRefusal] = [:]
    private var applied: Set<String> = []
    /// What each booking was answered. The same request again gets the same answer, however the visit stands by then.
    private var answers: [String: VisitDetail] = [:]
    private var taken: Set<String> = []
    private var held: Set<Call> = []
    private var lostAnswers = 0
    private var answersFirst = 0
    private var isCalendarHeld = false
    private var isAnsweringCalendar = true

    init(_ script: Script) {
        self.script = script
        for entry in script.details + script.lastVisits.values { store(entry) }
    }

    var calls: [Call] { lock.withLock { made } }
    /// Every booking and change that arrived, in order, whether or not it was a repeat.
    var bookings: [Sent] { lock.withLock { sent } }
    var changes: [Changed] { lock.withLock { changed } }
    var questions: [TimesQuestion] { lock.withLock { asked } }
    var dayQuestions: [DaysQuestion] { lock.withLock { askedDays } }
    /// The first and last day of each reading of the calendar.
    var ranges: [String] { lock.withLock { read } }
    var searches: [String] { lock.withLock { searched } }

    func set(_ rules: BookingRules) {
        lock.withLock { script.rules = rules }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// Refuses this pet's bookings and moves, until `accept` undoes it.
    func refuse(_ petId: String, _ reason: BookingRefusal) {
        lock.withLock { refusals[petId] = reason }
    }

    func accept(_ petId: String) {
        lock.withLock { refusals[petId] = nil }
    }

    /// Somebody else takes a groomer's place at a time.
    func take(_ groomerId: String, _ dropOff: DropOff) {
        lock.withLock { _ = taken.insert(Self.place(groomerId, dropOff)) }
    }

    /// Someone else at the salon moves a visit on.
    func setStatus(_ visitId: String, _ status: VisitStatus) {
        lock.withLock {
            guard var entry = saved[visitId] else { return }
            // Its place is free for somebody else.
            if !status.isBooking, let groomer = entry.detail.visit.groomer {
                taken.remove(Self.place(groomer.id, .exact(entry.detail.visit.dropOffFrom)))
            }
            entry.detail.visit.status = status
            entry.detail.visit.steps = ScriptedSalon.steps(status)
            store(entry)
        }
    }

    /// Saves the next bookings or changes and then loses the answer, as a connection that drops on the way back does.
    /// - Parameter after: How many answers still come first.
    func loseAnswers(_ count: Int, after: Int = 0) {
        lock.withLock { (lostAnswers, answersFirst) = (count, after) }
    }

    /// Keeps these answers back until `release`.
    func hold(_ call: Call) {
        lock.withLock { _ = held.insert(call) }
    }

    func release() {
        lock.withLock { held = [] }
    }

    /// Keeps back the calendar's answers that are asked for from now on, as they stand when asked, until `releaseCalendar`.
    /// Those asked for after `answerCalendarAgain` come at once.
    func holdCalendar() {
        lock.withLock {
            isCalendarHeld = true
            isAnsweringCalendar = false
        }
    }

    func answerCalendarAgain() {
        lock.withLock { isAnsweringCalendar = true }
    }

    func releaseCalendar() {
        lock.withLock { isCalendarHeld = false }
    }

    private func run<Value: Sendable>(_ call: Call, _ answer: () throws(APIFailure) -> Value) async throws(APIFailure) -> Value {
        await Task.yield()
        while lock.withLock({ held.contains(call) }) {
            do { try await Task.sleep(for: .milliseconds(5)) } catch { throw .noAnswer }
        }
        let result: Result<Value, APIFailure> = lock.withLock {
            made.append(call)
            if let failure = failures[call] { return .failure(failure) }
            do throws(APIFailure) { return .success(try answer()) } catch { return .failure(error) }
        }
        return try result.get()
    }

    func rules(of businessId: String) async throws(APIFailure) -> BookingRules {
        try await run(.rules) { () throws(APIFailure) in script.rules }
    }

    func visits(from: String, to: String, at locationId: String, of businessId: String) async throws(APIFailure) -> [CalendarVisit] {
        let waits = lock.withLock { isCalendarHeld && !isAnsweringCalendar }
        let found: [CalendarVisit] = try await run(.visits) { () throws(APIFailure) in
            read.append("\(from)/\(to)")
            let known = script.visits.filter { saved[$0.visit.id] == nil }
            let mine = order.compactMap { saved[$0] }.map { CalendarVisit(serviceDate: $0.serviceDate, visit: $0.detail.visit) }
            return (known + mine).filter { from <= $0.serviceDate && $0.serviceDate <= to }
        }
        while waits, lock.withLock({ isCalendarHeld }) {
            do { try await Task.sleep(for: .milliseconds(5)) } catch { throw .noAnswer }
        }
        return found
    }

    func places(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayPlaces {
        try await run(.places) { () throws(APIFailure) in script.places }
    }

    func households(matching search: String, of businessId: String) async throws(APIFailure) -> HouseholdPage {
        try await run(.households) { () throws(APIFailure) in
            searched.append(search)
            let text = search.lowercased()
            let found = script.households.filter { one in
                text.isEmpty || ([one.name, one.phone ?? ""] + one.pets.map(\.name)).contains { $0.lowercased().contains(text) }
            }
            // The list does not say what a household owes.
            let rows = found.map { one in
                var one = one
                one.unpaid = nil
                return one
            }
            return HouseholdPage(households: rows, hasMore: false)
        }
    }

    func household(_ customerId: String, of businessId: String) async throws(APIFailure) -> Household {
        try await run(.household) { () throws(APIFailure) in
            guard var found = script.households.first(where: { $0.id == customerId }) else { throw .notFound }
            found.unpaid = script.salon?.stillUnpaid(found.unpaid) ?? found.unpaid ?? []
            return found
        }
    }

    func petFile(_ petId: String, of businessId: String) async throws(APIFailure) -> PetFile {
        try await run(.petFile) { () throws(APIFailure) in script.files[petId] ?? PetFile() }
    }

    func openTimes(_ question: TimesQuestion, of businessId: String) async throws(APIFailure) -> OpenTimes {
        try await run(.openTimes) { () throws(APIFailure) in
            asked.append(question)
            let weekday = BookingDates.weekday(of: question.serviceDate)
            let moving = question.movingVisitId.flatMap { saved[$0]?.detail.visit }
            let groomers = script.rules.groomers
                .filter { groomer in question.serviceIds.allSatisfy(groomer.serviceIds.contains) }
                .filter { $0.shifts.contains { $0.weekday == weekday } }
            return OpenTimes(
                price: quote(question.petId, question.serviceIds),
                minutes: 90,
                groomers: groomers.map { groomer in
                    let free = script.dropOffs(question.serviceDate).filter { dropOff in
                        let isItsOwn = moving?.groomer?.id == groomer.id && moving?.dropOffFrom == dropOff.start
                        return isItsOwn || !taken.contains(Self.place(groomer.id, dropOff))
                    }
                    return GroomerTimes(
                        groomer: PersonRef(id: groomer.id, name: groomer.name),
                        times: free.map { OpenTime(dropOff: $0, placesLeft: 1) }
                    )
                }
            )
        }
    }

    func lastVisit(_ petId: String, of businessId: String) async throws(APIFailure) -> BookedVisit? {
        try await run(.lastVisit) { () throws(APIFailure) in script.lastVisits[petId] }
    }

    func suitableDays(_ question: DaysQuestion, of businessId: String) async throws(APIFailure) -> SuitableDays {
        try await run(.suitableDays) { () throws(APIFailure) in
            askedDays.append(question)
            // Someone who left the salon takes no appointments.
            for pet in question.pets {
                if let id = pet.groomerId, !script.rules.groomers.contains(where: { $0.id == id }) { throw .booking(.groomerGone) }
            }
            var days: [SuitableDay] = []
            var until = question.from
            for ahead in 0..<28 where days.count < 3 {
                until = BookingDates.adding(days: ahead, to: question.from)
                if let places = places(on: until, for: question) { days.append(SuitableDay(serviceDate: until, places: places)) }
            }
            return SuitableDays(
                from: question.from,
                until: until,
                quotes: question.pets.map { SuitableDays.Quote(petId: $0.petId, price: quote($0.petId, $0.serviceIds), minutes: 90) },
                days: days
            )
        }
    }

    func book(_ visit: NewVisit, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        try await run(.book) { () throws(APIFailure) in
            sent.append(Sent(visit: visit, attempt: attempt))
            if !applied.contains(attempt.key) {
                // The server checks the visit's own id before anything else.
                if saved[visit.id] != nil { throw .invalid(fields: ["id"]) }
                try mustFit(visit.petId, visit.groomerId, visit.dropOff)
                applied.insert(attempt.key)
                answers[attempt.key] = detail(of: visit, attempt)
                store(BookedVisit(detail: detail(of: visit, attempt), locationId: visit.locationId, serviceDate: visit.serviceDate, petId: visit.petId))
                taken.insert(Self.place(visit.groomerId, visit.dropOff))
            }
            let now = try answer(visit.id)
            return answers[attempt.key] ?? now
        }
    }

    func booked(_ visitId: String, of businessId: String) async throws(APIFailure) -> BookedVisit {
        try await run(.booked) { () throws(APIFailure) in
            guard var found = saved[visitId] else { throw .notFound }
            // The salon may have moved it on since.
            if let now = script.salon?.everyVisit.first(where: { $0.visit.id == visitId }) { found.detail = now }
            return found
        }
    }

    func change(_ change: BookingChange, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        try await run(.change) { () throws(APIFailure) in
            changed.append(Changed(change: change, visitId: visitId, attempt: attempt))
            guard let entry = saved[visitId] else { throw .notFound }
            if !applied.contains(attempt.key) {
                let visit = entry.detail.visit
                var mayChange = visit.status == .scheduled
                if case .reassign = change, visit.status == .checkedIn || visit.status == .inProgress { mayChange = true }
                guard mayChange else { throw .moved(StatusConflict(status: visit.status, byName: nil, at: visit.statusSince)) }
                store(try after(change, entry, attempt))
                applied.insert(attempt.key)
            }
            return try answer(visitId)
        }
    }

    // MARK: The server's side of it. The lock is held.

    /// A place for each pet, with one pet in each. Nothing when one of them is left out.
    private func places(on day: String, for question: DaysQuestion) -> [SuitableDay.Place]? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = script.rules.locations.first?.timeZone ?? .gmt
        var places: [SuitableDay.Place] = []
        for pet in question.pets {
            func away(_ dropOff: DropOff) -> Int {
                guard let near = pet.near else { return 0 }
                let asked = (Int(near.time.prefix(2)) ?? 0) * 60 + (Int(near.time.suffix(2)) ?? 0)
                let parts = calendar.dateComponents([.hour, .minute], from: dropOff.start)
                return abs((parts.hour ?? 0) * 60 + (parts.minute ?? 0) - asked) + (dropOff.isWindow == near.isWindow ? 0 : 10_000)
            }
            let free = script.rules.groomers
                .filter { pet.groomerId == nil || $0.id == pet.groomerId }
                .filter { groomer in
                    pet.serviceIds.allSatisfy(groomer.serviceIds.contains) && groomer.shifts.contains { $0.weekday == BookingDates.weekday(of: day) }
                }
                .flatMap { groomer in
                    script.dropOffs(day).map { SuitableDay.Place(petId: pet.petId, groomer: PersonRef(id: groomer.id, name: groomer.name), dropOff: $0) }
                }
                .filter { one in
                    !taken.contains(Self.place(one.groomer.id, one.dropOff))
                        && !places.contains { $0.groomer.id == one.groomer.id && $0.dropOff.isSameTime(as: one.dropOff) }
                }
            // The first of those that are as near.
            guard let best = free.enumerated().min(by: { (away($0.element.dropOff), $0.offset) < (away($1.element.dropOff), $1.offset) }) else { return nil }
            places.append(best.element)
        }
        return places
    }

    private func after(_ change: BookingChange, _ entry: BookedVisit, _ attempt: Attempt) throws(APIFailure) -> BookedVisit {
        var entry = entry
        let visit = entry.detail.visit
        switch change {
        case .confirm:
            entry.detail.visit.isConfirmed = true
        case .cancel(let reason):
            end(&entry, as: .cancelled, attempt)
            entry.detail.cancellationReason = reason
        case .noShow:
            end(&entry, as: .noShow, attempt)
        case .services(let ids):
            if let refusal = refusals[entry.petId] { throw .booking(refusal) }
            let price = quote(entry.petId, ids)
            entry.detail.services = script.rules.services.filter { ids.contains($0.id) }.map { service in
                let one = quote(entry.petId, [service.id])
                return BookedService(id: service.id, name: service.name, fromCents: one.fromCents, toCents: one.toCents, isAddOn: service.isAddOn)
            }
            entry.detail.visit.services = entry.detail.services.map(\.name)
            entry.detail.visit.quotedFromCents = price.fromCents
            entry.detail.visit.quotedToCents = price.toCents
        case .reassign(let groomerId):
            try mustFit(entry.petId, groomerId, .window(id: "", from: visit.dropOffFrom, to: visit.dropOffTo))
            entry.detail.visit.groomer = groomer(groomerId)
        case .move(let serviceDate, let dropOff, let groomerId):
            try mustFit(entry.petId, groomerId, dropOff)
            entry.serviceDate = serviceDate
            entry.detail.visit.groomer = groomer(groomerId)
            entry.detail.visit.dropOffFrom = dropOff.start
            entry.detail.visit.dropOffTo = dropOff.end
            entry.detail.visit.expectedPickupAt = dropOff.start.addingTimeInterval(visit.expectedPickupAt.timeIntervalSince(visit.dropOffFrom))
            entry.detail.visit.isConfirmed = false
            entry.detail.visit.steps = ScriptedSalon.steps(.scheduled, isToday: serviceDate == day(of: attempt))
        }
        return entry
    }

    private func end(_ entry: inout BookedVisit, as status: VisitStatus, _ attempt: Attempt) {
        let before = entry.detail.visit.status
        entry.detail.visit.status = status
        entry.detail.visit.statusSince = attempt.at
        entry.detail.visit.steps = []
        entry.detail.events.append(VisitEvent(
            id: "event-\(entry.detail.events.count + 1)",
            status: status,
            from: before,
            at: attempt.at,
            actorId: entry.detail.events.last?.actorId ?? ""
        ))
    }

    private func mustFit(_ petId: String, _ groomerId: String, _ dropOff: DropOff) throws(APIFailure) {
        if let refusal = refusals[petId] { throw .booking(refusal) }
        if taken.contains(Self.place(groomerId, dropOff)) { throw .booking(.full) }
    }

    private func answer(_ visitId: String) throws(APIFailure) -> VisitDetail {
        if answersFirst > 0 {
            answersFirst -= 1
        } else if lostAnswers > 0 {
            lostAnswers -= 1
            throw .noAnswer
        }
        guard let entry = saved[visitId] else { throw .notFound }
        return entry.detail
    }

    private func store(_ entry: BookedVisit) {
        let id = entry.detail.visit.id
        if saved.updateValue(entry, forKey: id) == nil { order.append(id) }
        script.salon?.set(entry.detail)
    }

    private func day(of attempt: Attempt) -> String {
        TodayModel.serviceDate(at: attempt.at, in: script.rules.locations.first?.timeZone ?? .gmt)
    }

    private func groomer(_ id: String) -> PersonRef? {
        script.rules.groomers.first { $0.id == id }.map { PersonRef(id: $0.id, name: $0.name) }
    }

    private func quote(_ petId: String, _ serviceIds: [String]) -> PriceRange {
        let size = script.households.flatMap(\.pets).first { $0.id == petId }?.size ?? .small
        return script.rules.services
            .filter { serviceIds.contains($0.id) }
            .compactMap { $0.price(for: size, file: script.files[petId]) }
            .reduce(PriceRange(fromCents: 0, toCents: 0)) { PriceRange(fromCents: $0.fromCents + $1.fromCents, toCents: $0.toCents + $1.toCents) }
    }

    private func detail(of visit: NewVisit, _ attempt: Attempt) -> VisitDetail {
        let household = script.households.first { $0.pets.contains { $0.id == visit.petId } }
        let pet = household?.pets.first { $0.id == visit.petId }
        let price = quote(visit.petId, visit.serviceIds)
        let services = script.rules.services.filter { visit.serviceIds.contains($0.id) }
        return VisitDetail(
            visit: DayVisit(
                id: visit.id,
                status: .scheduled,
                statusSince: attempt.at,
                dropOffFrom: visit.dropOff.start,
                dropOffTo: visit.dropOff.end,
                expectedPickupAt: visit.dropOff.start.addingTimeInterval(90 * 60),
                petId: visit.petId,
                petName: pet?.name ?? "",
                petSize: pet?.size ?? .small,
                customerId: household?.id ?? "",
                customerName: household?.name ?? "",
                groomer: groomer(visit.groomerId),
                services: services.map(\.name),
                quotedFromCents: price.fromCents,
                quotedToCents: price.toCents,
                isConfirmed: false,
                isPriceAccepted: false,
                dueCents: 0,
                steps: ScriptedSalon.steps(.scheduled, isToday: visit.serviceDate == day(of: attempt))
            ),
            contacts: [],
            events: [VisitEvent(id: "event-1", status: .scheduled, from: nil, at: attempt.at, actorId: "")],
            acceptedTotalCents: nil,
            missingAgreements: [],
            missingDocuments: [],
            services: services.map { service in
                let range = pet.flatMap { service.price(for: $0.size, file: script.files[visit.petId]) } ?? price
                return BookedService(
                    id: service.id, name: service.name, fromCents: range.fromCents, toCents: range.toCents, isAddOn: service.isAddOn
                )
            }
        )
    }

    private static func place(_ groomerId: String, _ dropOff: DropOff) -> String {
        "\(groomerId)/\(Int(dropOff.start.timeIntervalSince1970))"
    }
}
#endif
