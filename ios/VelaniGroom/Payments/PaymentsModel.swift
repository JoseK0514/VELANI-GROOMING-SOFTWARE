import Foundation
import Observation

/// The money of one visit, and handing the pet over.
///
/// Money goes first, then the tip, then the pet. A completed visit cannot go
/// back, while money can be recorded at any time, so what the client paid is
/// on the books before the pet leaves.
///
/// Each part keeps its own try until the server confirms it. When one part
/// fails, the parts before it are saved and never sent again, and the rest
/// waits in `stuck` to be sent as it was. This phone keeps that until it is
/// finished, so closing the app halfway neither loses it nor repeats it.
@MainActor
@Observable
final class PaymentsModel {
    enum PartKind: Equatable, Sendable {
        case payment, tip, undo, refund, handOver
    }

    /// One thing the server is asked to save.
    enum Part: Equatable, Codable, Sendable {
        case payment(NewEntry)
        case tip(NewEntry)
        case undo(NewEntry)
        case refund(NewEntry)
        case handOver(NewRelease)

        var kind: PartKind {
            switch self {
            case .payment: .payment
            case .tip: .tip
            case .undo: .undo
            case .refund: .refund
            case .handOver: .handOver
            }
        }

        var entry: NewEntry? {
            switch self {
            case .payment(let entry), .tip(let entry), .undo(let entry), .refund(let entry): entry
            case .handOver: nil
            }
        }
    }

    struct PlannedPart: Equatable, Codable, Sendable, Identifiable {
        enum State: Equatable, Codable, Sendable {
            case waiting, notConfirmed, saved
        }

        let part: Part
        let attempt: Attempt
        var state: State = .waiting

        var id: String { attempt.key }
    }

    /// What one press of the button asks for.
    enum Job: Equatable, Codable, Sendable {
        case pickUp, takePayment, addPayment, undo, refund
    }

    /// The parts of one press, in the order they are sent.
    struct Plan: Equatable, Codable, Sendable {
        let job: Job
        var parts: [PlannedPart]

        var next: PlannedPart? { parts.first { $0.state != .saved } }
        var saved: [Part] { parts.filter { $0.state == .saved }.map(\.part) }

        mutating func mark(_ id: String, _ state: PlannedPart.State) {
            guard let index = parts.firstIndex(where: { $0.id == id }) else { return }
            parts[index].state = state
        }
    }

    /// A part that did not go through.
    struct Trouble: Equatable, Sendable {
        enum Cause: Equatable, Sendable {
            case failure(APIFailure)
            /// Someone recorded or undid money while this screen was open.
            case paymentsChanged
            /// The app was closed before the press ended.
            case interrupted
            /// The visit was read after the answer was lost, and it does not show it.
            case notThere
        }

        var part: PartKind
        var cause: Cause
        /// It was sent and no answer came back, so it may have been saved.
        var isUnconfirmed = false
        /// What the same press had already saved.
        var saved: [Part] = []

        /// True when someone else changed the visit first, so there is nothing to send again.
        var isPast: Bool {
            switch cause {
            case .failure(.moved), .failure(.conflict), .failure(.notFound): true
            default: false
            }
        }
    }

    /// What the server confirmed, for the words that say so.
    struct Confirmation: Equatable, Sendable {
        var parts: [Part]
        /// The entries it added, so the screen can show where they went.
        var entryIds: [String]
        var dueCents: Int
    }

    enum Sheet: Equatable, Sendable {
        case pickUp
        case takePayment
        case entry(String)
        case refund(String)
    }

    /// Where a debug scene starts.
    struct Start {
        var sheet: Sheet?
        var draft: PaymentDraft?
        var refund: RefundDraft?
        var working: PartKind?
        var trouble: Trouble?
        var stuck: Plan?
        var done: Confirmation?
        var earlier: [UnpaidVisit]?
    }

    private(set) var sheet: Sheet?
    /// True from the moment a sheet opens until it has left the screen, a little after `sheet` is gone.
    private(set) var isCovered = false
    private(set) var draft: PaymentDraft?
    private(set) var refund: RefundDraft?
    /// What is on its way to the server.
    private(set) var working: PartKind?
    private(set) var trouble: Trouble?
    /// A press that was saved in part, or that got no answer. It is finished or checked before anything new is sent.
    private(set) var stuck: Plan?
    /// What was saved last. It stays on screen until the next press.
    private(set) var done: Confirmation?
    /// What this client owes from other visits. Nil until it is read, and for a person who may not see it.
    private(set) var earlier: [UnpaidVisit]?
    /// What the client owes from other visits could not be read.
    private(set) var earlierFailed = false
    /// The visit is being read to see what was saved.
    private(set) var isChecking = false
    /// How many presses the server has confirmed.
    private(set) var saves = 0

    let salon: Membership
    @ObservationIgnored private let session: Session
    @ObservationIgnored private weak var visit: VisitModel?
    @ObservationIgnored private let now: () -> Date
    /// Where a press that is not finished is kept on this phone.
    @ObservationIgnored private let unfinished: Unfinished?
    /// Why what stopped is held against the next reading of the visit. Nil when nothing waits for one.
    @ObservationIgnored private var awaits: Trouble.Cause?
    @ObservationIgnored private var staff: [StaffMember] = []

    init(
        session: Session, salon: Membership, visit: VisitModel, start: Start = Start(), unfinished: Unfinished? = nil,
        now: @escaping () -> Date
    ) {
        self.session = session
        self.salon = salon
        self.visit = visit
        self.now = now
        sheet = start.sheet
        isCovered = start.sheet != nil
        draft = start.draft
        refund = start.refund
        working = start.working
        trouble = start.trouble
        stuck = start.stuck
        done = start.done
        earlier = start.earlier
        self.unfinished = unfinished
        guard stuck == nil, let kept = unfinished?.read(visit.visitId).money, let first = kept.next else { return }
        awaits = .interrupted
        stuck = kept
        trouble = Trouble(part: first.part.kind, cause: .interrupted, isUnconfirmed: first.state == .notConfirmed, saved: kept.saved)
    }

    /// The visit was read. A press nobody knows the end of is held against it
    /// once: what the visit shows is saved, and the rest was not.
    func seen(_ detail: VisitDetail) {
        guard var plan = stuck, let cause = awaits, working == nil else { return }
        awaits = nil
        settle(&plan)
        guard let next = plan.next else { return confirm(plan) }
        for one in plan.parts where one.state == .notConfirmed { plan.mark(one.id, .waiting) }
        if plan.parts.contains(where: { $0.state == .waiting && $0.part.kind == .handOver }), detail.visit.status != .ready {
            // Someone else handed the pet over since. The visit shows who took it and what was paid.
            stuck = nil
            trouble = nil
        } else {
            stuck = plan
            trouble = Trouble(part: next.part.kind, cause: cause, saved: plan.saved)
        }
        keep(stuck)
    }

    private func keep(_ plan: Plan?) {
        guard let visit else { return }
        unfinished?.change(visit.visitId) { $0.money = plan }
    }

    // MARK: What the screen offers

    private var detail: VisitDetail? { visit?.detail }

    var money: VisitMoney { detail?.money ?? VisitMoney() }

    var dueCents: Int { visit?.visit?.dueCents ?? 0 }

    enum Step: Equatable, Sendable {
        case pickUp
        case takePayment
    }

    /// The main step money gives a visit: handing the pet over, or collecting what a pet that left still owes.
    var step: Step? {
        guard let detail else { return nil }
        switch detail.visit.status {
        case .ready: return detail.visit.steps.contains(.pickUp) ? .pickUp : nil
        case .completed: return detail.visit.dueCents > 0 ? .takePayment : nil
        default: return nil
        }
    }

    enum QuietStep: Equatable, Sendable {
        case takePayment
        case addTip
    }

    /// The server takes money at any status, so what is owed can be paid before pickup, and a tip can come after it.
    var quietStep: QuietStep? {
        guard let detail, step == nil else { return nil }
        if detail.visit.status == .completed { return .addTip }
        return detail.visit.status != .ready && detail.visit.dueCents > 0 ? .takePayment : nil
    }

    func undoRule(_ entry: MoneyEntry) -> VisitMoney.UndoRule {
        money.undoRule(entry, isOwner: salon.roles.owner)
    }

    /// What an owner may still return from an entry. Nobody else records a refund.
    func refundableCents(_ entry: MoneyEntry) -> Int {
        salon.roles.owner ? money.refundable(entry) : 0
    }

    /// What the client should get back after the price went down.
    var giveBackCents: Int { visit?.visit?.isPriceAccepted == true ? money.overpaidCents : 0 }

    /// Where an owner gives it back from: the last payment that still has money to return.
    var giveBackFrom: MoneyEntry? {
        giveBackCents > 0 ? money.entries.last { refundableCents($0) > 0 } : nil
    }

    /// Starts at what the client should get back, or at all of it when nothing says less.
    private func newRefund(for entry: MoneyEntry) -> RefundDraft {
        let most = refundableCents(entry)
        return RefundDraft(entry, mostCents: most, startCents: giveBackCents > 0 ? min(most, giveBackCents) : most)
    }

    /// The entry the open screen is about.
    var entry: MoneyEntry? {
        switch sheet {
        case .entry(let id), .refund(let id): money.entries.first { $0.id == id }
        default: nil
        }
    }

    // MARK: Opening, answering and closing

    func open(_ sheet: Sheet, staff: [StaffMember]) {
        guard let detail, working == nil else { return }
        self.staff = staff
        done = nil
        isCovered = true
        if let stuck {
            // Something may have been saved without an answer. That is settled first.
            self.sheet = Self.sheet(for: stuck)
            return
        }
        trouble = nil
        self.sheet = sheet
        switch sheet {
        case .pickUp, .takePayment:
            draft = PaymentDraft(detail, staff: staff, handsOver: sheet == .pickUp)
            Task { await loadEarlier() }
        case .refund:
            if let entry { refund = newRefund(for: entry) }
        case .entry:
            break
        }
    }

    /// Owners and front desk see what a client owes from other visits. The server tells nobody else.
    func loadEarlier() async {
        guard earlier == nil, salon.roles.owner || salon.roles.frontDesk, let visit, let client = visit.visit?.customerId else { return }
        earlierFailed = false
        do {
            let unpaid = try await session.desk.clients.client(client, of: salon.businessId).unpaid ?? []
            earlier = unpaid.filter { $0.id != visit.visitId }
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                earlierFailed = true
            }
        }
    }

    private static func sheet(for plan: Plan) -> Sheet {
        let answers = plan.parts.first?.part.entry?.answersId ?? ""
        switch plan.job {
        case .pickUp, .addPayment: return .pickUp
        case .takePayment: return .takePayment
        case .undo: return .entry(answers)
        case .refund: return .refund(answers)
        }
    }

    /// Changes the answers. What was wrong with the last press says nothing about the new answer.
    func change(_ work: (inout PaymentDraft) -> Void) {
        guard var next = draft else { return }
        work(&next)
        guard next != draft else { return }
        draft = next
        if stuck == nil { trouble = nil }
    }

    func changeRefund(_ work: (inout RefundDraft) -> Void) {
        guard var next = refund else { return }
        work(&next)
        guard next != refund else { return }
        refund = next
        if stuck == nil { trouble = nil }
    }

    /// Closes the screen. A press that is not settled is checked against the visit, so nothing saved stays hidden.
    func close() async {
        guard working == nil, !isChecking, sheet != nil else { return }
        let owner = visit
        defer { withExtendedLifetime(owner) {} }
        sheet = nil
        // The sheet said it already. The visit behind it shows the entry and does not say it again.
        done = nil
        guard stuck != nil else {
            if trouble?.isPast == false { trouble = nil }
            return
        }
        if await read() == nil, sheet == nil { settled() }
    }

    /// The sheet has left the screen.
    func uncover() {
        if sheet == nil { isCovered = false }
    }

    // MARK: Saving

    /// The one button: the money, the tip, and the pet when it is a pickup.
    @discardableResult
    func finish() async -> VisitModel.Outcome {
        guard let draft else { return .notSaved }
        guard draft.need == nil else {
            self.draft?.asks += 1
            return .notSaved
        }
        var parts: [Part] = []
        if let payment = draft.payment { parts.append(.payment(payment)) }
        if let tip = draft.tipEntry { parts.append(.tip(tip)) }
        if let release = draft.release { parts.append(.handOver(release)) }
        return await begin(draft.handsOver ? .pickUp : .takePayment, parts)
    }

    /// Saves this payment now and leaves the screen ready for the next one.
    @discardableResult
    func addAnother() async -> VisitModel.Outcome {
        guard let draft, draft.canAddAnother, let payment = draft.payment else { return .notSaved }
        return await begin(.addPayment, [.payment(payment)])
    }

    @discardableResult
    func undo(_ entry: MoneyEntry) async -> VisitModel.Outcome {
        guard undoRule(entry) == .yes else { return .notSaved }
        return await begin(.undo, [.undo(NewEntry(kind: .reversal, cents: entry.cents, method: entry.method, answersId: entry.id))])
    }

    @discardableResult
    func giveRefund() async -> VisitModel.Outcome {
        guard let refund else { return .notSaved }
        guard refund.problem == nil else {
            self.refund?.asks += 1
            return .notSaved
        }
        return await begin(.refund, [.refund(refund.refund)])
    }

    /// Sends what is left of a press that stopped, each part as it was.
    @discardableResult
    func retry() async -> VisitModel.Outcome {
        guard let stuck else { return .notSaved }
        return await run(stuck, isNew: false)
    }

    /// Reads the visit to see which parts were saved, and sends nothing.
    func check() async {
        guard stuck != nil, working == nil, !isChecking else { return }
        let owner = visit
        defer { withExtendedLifetime(owner) {} }
        isChecking = true
        awaits = .notThere
        let failure = await read()
        isChecking = false
        if let failure, let plan = stuck, let first = plan.next {
            awaits = nil
            trouble = Self.trouble(in: plan, at: first, failure)
        }
    }

    /// Goes back to the answers. The visit is read first: a part that got no
    /// answer may be saved, and only what is not on the visit can be changed.
    func edit() async {
        guard let plan = stuck, working == nil, !isChecking, let first = plan.next ?? plan.parts.first else { return }
        awaits = nil
        let owner = visit
        defer { withExtendedLifetime(owner) {} }
        working = first.part.kind
        let failure = await read()
        working = nil
        if let failure {
            trouble = Self.trouble(in: plan, at: first, failure)
        } else {
            settled()
        }
    }

    private func begin(_ job: Job, _ parts: [Part]) async -> VisitModel.Outcome {
        guard stuck == nil, working == nil, !isChecking else { return .notSaved }
        let at = now()
        return await run(Plan(job: job, parts: parts.map { PlannedPart(part: $0, attempt: Attempt(at: at)) }), isNew: true)
    }

    private func run(_ planned: Plan, isNew: Bool) async -> VisitModel.Outcome {
        guard working == nil, !isChecking else { return .notSaved }
        guard let first = planned.next else { return .saved }
        awaits = nil
        var plan = planned
        let owner = visit
        defer { withExtendedLifetime(owner) {} }
        let seen = mark
        working = first.part.kind
        trouble = nil
        done = nil
        defer { working = nil }

        // Two people can have the same visit open. Reading it first keeps one from taking money the other already took.
        if let failure = await read() { return await stopped(plan, at: first.id, failure, wasSent: false) }
        settle(&plan)
        let pending = plan.parts.filter { $0.state != .saved }
        if let last = pending.last, last.part.kind == .handOver, let now = visit?.visit, now.status != .ready {
            let conflict = StatusConflict(status: now.status, byName: nil, at: nil)
            return await stopped(plan, at: last.id, .moved(conflict), wasSent: false)
        }
        if isNew, mark != seen {
            startOver(first.part.kind)
            return .notSaved
        }
        for one in pending {
            working = one.part.kind
            // Written down before it leaves: closing the app now must not lose that it may have arrived.
            var leaving = plan
            leaving.mark(one.id, .notConfirmed)
            keep(leaving)
            if let failure = await send(one) { return await stopped(plan, at: one.id, failure, wasSent: true) }
            plan.mark(one.id, .saved)
            if stuck != nil { stuck = plan }
        }
        confirm(plan)
        return .saved
    }

    /// Someone else's money is on the visit, so the amounts start again from what it owes now.
    private func startOver(_ part: PartKind) {
        trouble = Trouble(part: part, cause: .paymentsChanged)
        if let detail, let draft { self.draft = draft.over(detail) }
        if let entry, refund != nil { refund = newRefund(for: entry) }
    }

    private func confirm(_ plan: Plan) {
        keep(nil)
        stuck = nil
        trouble = nil
        saves += 1
        done = Confirmation(parts: plan.parts.map(\.part), entryIds: plan.parts.map(\.id), dueCents: dueCents)
        if plan.job == .addPayment, let draft, let detail {
            self.draft = draft.over(detail)
        } else {
            sheet = nil
        }
    }

    /// Answers with why it was not saved.
    private func send(_ one: PlannedPart) async -> APIFailure? {
        guard let visit else { return .noAnswer }
        do {
            if case .handOver(let release) = one.part {
                visit.take(try await session.desk.payments.handOver(release, visit: visit.visitId, of: salon.businessId, attempt: one.attempt))
            } else if let entry = one.part.entry {
                let saved = try await session.desk.payments.record(entry, on: visit.visitId, of: salon.businessId, attempt: one.attempt)
                if var fresh = visit.detail {
                    var money = fresh.money ?? VisitMoney()
                    money.entries.removeAll { $0.id == saved.entry.id }
                    money.entries.append(saved.entry)
                    money.balance = saved.balance
                    fresh.money = money
                    fresh.visit.dueCents = saved.balance.dueCents
                    visit.take(fresh)
                }
            }
            return nil
        } catch {
            return error
        }
    }

    private func stopped(_ stoppedPlan: Plan, at id: String, _ failure: APIFailure, wasSent: Bool) async -> VisitModel.Outcome {
        if failure == .signedOut {
            session.expire()
            return .notSaved
        }
        var plan = stoppedPlan
        if wasSent { plan.mark(id, failure.mayBeSaved ? .notConfirmed : .waiting) }
        guard let one = plan.parts.first(where: { $0.id == id }) else { return .notSaved }
        let trouble = Self.trouble(in: plan, at: one, failure)
        self.trouble = trouble
        if trouble.isPast {
            // Someone else got there first. The visit shows where it stands, with the money that was saved.
            if wasSent { _ = await read() }
            stuck = nil
            keep(nil)
            sheet = nil
            return .overtaken
        }
        let seen = mark
        if wasSent, case .invalid = failure { _ = await read() }
        stuck = plan.parts.contains { $0.state != .waiting } ? plan : nil
        keep(stuck)
        if stuck == nil, mark != seen { startOver(one.part.kind) }
        return .notSaved
    }

    private static func trouble(in plan: Plan, at one: PlannedPart, _ failure: APIFailure) -> Trouble {
        Trouble(part: one.part.kind, cause: .failure(failure), isUnconfirmed: one.state == .notConfirmed, saved: plan.saved)
    }

    // MARK: Settling what got no answer

    /// Reads the visit again and shows it. Answers with why it could not be read.
    private func read() async -> APIFailure? {
        guard let visit else { return .noAnswer }
        do {
            visit.take(try await session.salon.visit(visit.visitId, of: salon.businessId))
            return nil
        } catch {
            if error == .signedOut { session.expire() }
            return error
        }
    }

    /// After a fresh read, what is on the visit is saved and what is not was never saved.
    private func settled() {
        guard var plan = stuck, let detail else { return }
        settle(&plan)
        if plan.next == nil { return confirm(plan) }
        stuck = nil
        keep(nil)
        trouble = nil
        if plan.job == .undo || plan.job == .refund {
            if plan.job == .refund, refund == nil, let entry { refund = newRefund(for: entry) }
            return
        }
        let before = draft ?? draftOf(plan, detail)
        var next = before.over(detail)
        let payment = plan.parts.first { $0.part.kind == .payment }
        if payment?.state == .saved {
            if next.dueCents > 0, next.handsOver { next.choice = .later }
        } else if next.dueCents == before.dueCents {
            next.choice = before.choice
            next.amount = before.amount
            next.reference = before.reference
        }
        if let tip = plan.parts.first(where: { $0.part.kind == .tip }) {
            if tip.state == .saved {
                next.tip = ""
                next.tipMethod = nil
            } else {
                next.tipMethod = tip.part.entry?.method
            }
        }
        draft = next
    }

    /// The answers a press was made with, for one that was found on this phone.
    private func draftOf(_ plan: Plan, _ detail: VisitDetail) -> PaymentDraft {
        var draft = PaymentDraft(detail, staff: staff, handsOver: plan.job != .takePayment)
        var isPaid = false
        for one in plan.parts {
            switch one.part {
            case .payment(let entry):
                isPaid = true
                draft.choice = .paid(entry.method)
                draft.amount = MoneyText.amount(entry.cents)
                draft.reference = entry.reference ?? ""
            case .tip(let entry):
                draft.tip = MoneyText.amount(entry.cents)
                draft.tipMethod = entry.method
                draft.tipFor = entry.tipForId
            case .handOver(let release):
                if let contactId = release.contactId {
                    draft.taker = .contact(contactId)
                } else {
                    draft.taker = .someoneElse
                    draft.takerName = release.name
                    draft.authorizedBy = release.authorizedBy ?? ""
                }
            case .undo, .refund:
                break
            }
        }
        if !isPaid, draft.handsOver, draft.dueCents > 0 { draft.choice = .later }
        return draft
    }

    /// Marks the parts the visit shows as saved. An entry carries the id of its try.
    private func settle(_ plan: inout Plan) {
        for one in plan.parts where one.state != .saved {
            let isThere: Bool
            if case .handOver(let release) = one.part {
                isThere = one.state == .notConfirmed && detail?.visit.status == .completed && detail?.money?.release?.name == release.name
            } else {
                isThere = money.entries.contains { $0.id.lowercased() == one.id.lowercased() }
            }
            if isThere { plan.mark(one.id, .saved) }
        }
    }

    /// Changes whenever the money on the visit does.
    private var mark: [String] { [String(dueCents)] + money.entries.map(\.id) }
}
