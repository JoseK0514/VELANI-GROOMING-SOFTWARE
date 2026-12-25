#if DEBUG
import Foundation

/// Payments and pickups against a scripted salon, by the server's rules.
/// Tests and the debug scenes use it; a release build does not contain it.
final class ScriptedPayments: PaymentsAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case record, handOver, dayMoney
    }

    /// One request that reached the salon, with the try it came in.
    struct Received: Equatable, Sendable {
        enum What: Equatable, Sendable {
            case entry(NewEntry)
            case release(NewRelease)
        }

        let what: What
        let attempt: Attempt
    }

    private let salon: ScriptedSalon
    /// Who is signed in.
    private let me: String
    private let isOwner: Bool
    /// Owners and front desk see the day's money.
    private let isOffice: Bool

    private let lock = NSLock()
    private var got: [Received] = []
    private var asked: [String] = []
    private var failures: [Call: APIFailure] = [:]
    private var tipFailure: APIFailure?
    private var lost: [Call: Int] = [:]
    private var answered: [String: RecordedEntry] = [:]
    private var released: Set<String> = []
    private var isHeld = false

    init(_ salon: ScriptedSalon, me: String, isOwner: Bool = true, isOffice: Bool = true) {
        self.salon = salon
        self.me = me
        self.isOwner = isOwner
        self.isOffice = isOffice
    }

    /// Every request that arrived, in order, whether or not it was a repeat.
    var received: [Received] { lock.withLock { got } }

    /// The "location/date" of each day whose money was asked for, in order.
    var askedDays: [String] { lock.withLock { asked } }

    /// Makes every later call of this kind fail before it is saved, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    /// The same, for tips alone.
    func failTips(with failure: APIFailure) {
        lock.withLock { tipFailure = failure }
    }

    func succeed() {
        lock.withLock {
            failures = [:]
            tipFailure = nil
        }
    }

    /// Saves the next call of this kind and then loses the answer.
    func loseAnswer(_ call: Call) {
        lock.withLock { lost[call, default: 0] += 1 }
    }

    /// Keeps every answer back until `letGo`.
    func hold() {
        lock.withLock { isHeld = true }
    }

    func letGo() {
        lock.withLock { isHeld = false }
    }

    /// Money that somebody else at the salon recorded.
    func addFromElsewhere(_ entry: MoneyEntry, to visitId: String) {
        _ = salon.change(visitId) { .success($0.adding(entry)) }
    }

    private func arrive(_ what: Received.What, _ attempt: Attempt, as call: Call) async throws(APIFailure) {
        lock.withLock { got.append(Received(what: what, attempt: attempt)) }
        while lock.withLock({ isHeld }) { await Task.yield() }
        let failure = lock.withLock {
            if case .entry(let entry) = what, entry.kind == .tip, let tipFailure { return Optional(tipFailure) }
            return failures[call]
        }
        if let failure { throw failure }
    }

    private func maybeLose(_ call: Call) throws(APIFailure) {
        let isLost = lock.withLock {
            guard let left = lost[call], left > 0 else { return false }
            lost[call] = left - 1
            return true
        }
        if isLost { throw .noAnswer }
    }

    func record(_ entry: NewEntry, on visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> RecordedEntry {
        try await arrive(.entry(entry), attempt, as: .record)
        let answer: RecordedEntry
        if let before = lock.withLock({ answered[attempt.key] }) {
            answer = before
        } else {
            let saved = MoneyEntry(
                id: attempt.key,
                kind: entry.kind,
                cents: entry.cents,
                method: entry.method,
                reference: entry.reference,
                tipForId: entry.tipForId,
                answersId: entry.answersId,
                byId: me,
                at: attempt.at
            )
            let changed = try salon.change(visitId) { detail in
                if let refusal = refusal(of: entry, on: detail) { return .failure(refusal) }
                return .success(detail.adding(saved))
            }.get()
            answer = RecordedEntry(entry: saved, balance: changed.money?.balance ?? Balance())
            lock.withLock { answered[attempt.key] = answer }
        }
        try maybeLose(.record)
        return answer
    }

    private func refusal(of entry: NewEntry, on detail: VisitDetail) -> APIFailure? {
        if entry.kind == .payment || entry.kind == .deposit {
            // Before a price is accepted nobody knows what the visit will owe.
            let isAbove = detail.acceptedTotalCents != nil && entry.cents > detail.visit.dueCents
            return isAbove ? .invalid(fields: ["amountCents"]) : nil
        }
        guard entry.kind == .refund || entry.kind == .reversal else { return nil }
        let money = detail.money ?? VisitMoney()
        if entry.kind == .refund, !isOwner { return .refused(.notAllowed) }
        guard let answers = money.entries.first(where: { $0.id == entry.answersId }) else { return .invalid(fields: ["answersId"]) }
        if entry.kind == .refund { return entry.cents > money.refundable(answers) ? .invalid(fields: ["amountCents"]) : nil }
        if answers.kind == .refund, !isOwner { return .refused(.notAllowed) }
        return money.undoRule(answers, isOwner: isOwner) == .yes ? nil : .invalid(fields: ["answersId"])
    }

    func handOver(_ release: NewRelease, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        try await arrive(.release(release), attempt, as: .handOver)
        let isRepeat = lock.withLock { released.contains(attempt.key) }
        let changed = try salon.change(visitId) { detail in
            if isRepeat { return .success(detail) }
            guard detail.visit.status == .ready else {
                return .failure(.moved(StatusConflict(status: detail.visit.status, byName: nil, at: detail.visit.statusSince)))
            }
            var detail = detail
            detail.visit.status = .completed
            detail.visit.statusSince = attempt.at
            detail.visit.steps = []
            var money = detail.money ?? VisitMoney()
            money.release = Release(name: release.name, authorizedBy: release.authorizedBy)
            detail.money = money
            detail.events.append(VisitEvent(id: attempt.key, status: .completed, from: .ready, at: attempt.at, actorId: me))
            return .success(detail)
        }.get()
        lock.withLock { _ = released.insert(attempt.key) }
        try maybeLose(.handOver)
        return changed
    }

    func dayMoney(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayMoney {
        lock.withLock { asked.append("\(locationId)/\(serviceDate)") }
        while lock.withLock({ isHeld }) {
            do { try await Task.sleep(for: .milliseconds(5)) } catch { throw .noAnswer }
        }
        if let failure = lock.withLock({ failures[.dayMoney] }) { throw failure }
        guard isOffice else { throw .refused(.notAllowed) }
        guard let zone = salon.zone(of: locationId) else { throw .notFound }
        // An entry can be undone on a later day, so what stands is settled first.
        let standing = salon.everyVisit.flatMap { $0.money?.standing ?? [] }
        return DayMoney(standing.filter { TodayModel.serviceDate(at: $0.at, in: zone) == serviceDate })
    }
}

extension DayMoney {
    /// A day's totals by the server's own rules: deposits are payments, and what was undone is not among the entries.
    init(_ entries: [MoneyEntry]) {
        let methods = Dictionary(grouping: entries, by: \.method).map { method, used -> DayMethod in
            let sums = Balance(charge: 0, entries: used)
            return DayMethod(
                method: method,
                paymentCents: sums.paidCents,
                tipCents: sums.tipCents,
                refundCents: sums.refundedCents,
                netCents: sums.paidCents + sums.tipCents - sums.refundedCents
            )
        }
        self.init(methods: methods, netCents: methods.reduce(0) { $0 + $1.netCents })
    }
}

extension Balance {
    /// The totals by the server's own rules, for a visit whose price was accepted before any refund: money returned is not owed again.
    init(charge: Int, entries: [MoneyEntry]) {
        let standing = VisitMoney(entries: entries).standing
        func sum(_ kinds: PaymentKind...) -> Int {
            standing.filter { kinds.contains($0.kind) }.reduce(0) { $0 + $1.cents }
        }
        let paid = sum(.payment, .deposit)
        let refunded = sum(.refund)
        self.init(
            chargeCents: charge,
            paidCents: paid,
            tipCents: sum(.tip),
            refundedCents: refunded,
            dueCents: max(0, charge - paid)
        )
    }
}

extension VisitDetail {
    fileprivate func adding(_ entry: MoneyEntry) -> VisitDetail {
        var detail = self
        var money = detail.money ?? VisitMoney()
        money.entries.append(entry)
        money.balance = Balance(charge: detail.acceptedTotalCents ?? 0, entries: money.entries)
        detail.money = money
        detail.visit.dueCents = money.balance.dueCents
        return detail
    }
}
#endif
