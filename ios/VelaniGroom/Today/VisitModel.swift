import Foundation
import Observation

/// One visit: read in full when its screen opens, then moved step by step.
///
/// The screen opens with what the row on Today already knew, so the pet's
/// name and status are there at once and the rest follows.
///
/// A step changes the screen only after the server confirms it. Until then
/// the screen says what is being saved. A step the server refused was not
/// saved, and one whose answer was lost is not confirmed: the person checks
/// the visit, or sends the same try again, which the server applies once
/// however often it arrives.
@MainActor
@Observable
final class VisitModel {
    /// What is on its way to the server.
    enum Work: Equatable, Codable, Sendable {
        case checkingIn
        case undoingCheckIn
        case savingPrice
        case loweringPrice
        case starting
        case markingReady
        case returning

        var isPrice: Bool { self == .savingPrice || self == .loweringPrice }

        /// Where a visit stands after a step that moves it.
        var end: VisitStatus? {
            switch self {
            case .checkingIn: .checkedIn
            case .undoingCheckIn: .scheduled
            case .starting, .returning: .inProgress
            case .markingReady: .ready
            case .savingPrice, .loweringPrice: nil
            }
        }
    }

    enum Step: Equatable, Codable, Sendable {
        case change(VisitChange)
        case price(AcceptedPrice)
    }

    /// A step as this phone keeps it until the server confirms it.
    struct KeptStep: Equatable, Codable, Sendable {
        let work: Work
        let step: Step
        let attempt: Attempt
        /// How the visit stood when it was sent.
        let statusThen: VisitStatus?
        let acceptedThen: Bool
        let totalThen: Int?
        let eventsThen: [String]?

        /// Whether the visit shows this very try: the price under its key, or a
        /// new entry in the history by this person or at its time.
        func wasSaved(in fresh: VisitDetail, by me: String) -> Bool {
            guard let end = work.end else { return fresh.acceptance?.id.lowercased() == attempt.key.lowercased() }
            return fresh.events.contains { event in
                guard event.status == end else { return false }
                // The time travels in thousandths of a second.
                if abs(event.at.timeIntervalSince(attempt.at)) < 0.002 { return true }
                return eventsThen.map { !$0.contains(event.id) && event.actorId == me } ?? false
            }
        }
    }

    /// How a step ended, for the sheet that asked for it.
    enum Outcome: Equatable, Sendable {
        /// The server confirmed it.
        case saved
        /// Not saved, or not confirmed. `trouble` says which and why, and the same step can be sent again.
        case notSaved
        /// The visit is no longer where the step started from. The screen shows where it stands.
        case overtaken
    }

    /// A step that did not go through.
    struct Trouble: Equatable, Sendable {
        let work: Work
        let failure: APIFailure
        /// The day the appointment is for, when that is why the pet was not checked in.
        var day: Date?
        /// What reading the visit afterwards said about a step that got no answer.
        var checked: Checked?

        enum Checked: Equatable, Sendable { case notThere, notRead }

        /// True while nobody knows whether the server saved it.
        var isUnconfirmed: Bool { failure.mayBeSaved && checked != .notThere }
    }

    private(set) var visit: DayVisit?
    private(set) var detail: VisitDetail?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false
    private(set) var working: Work?
    /// What the server just confirmed, for as long as the screen says so.
    private(set) var done: Work?
    private(set) var trouble: Trouble?
    /// The visit is being read to see whether a step was saved.
    private(set) var isChecking = false
    /// The salon's extra charges. Nil until they are read.
    private(set) var surcharges: [Surcharge]?
    private(set) var surchargesFailure: APIFailure?
    /// What this pet can have now, in the salon's order. Nil until someone changes the services.
    private(set) var offers: [BookedService]?
    private(set) var offersFailure: APIFailure?
    /// How many steps the server has confirmed from this screen.
    private(set) var saves = 0
    /// The money on this visit, and handing the pet over.
    @ObservationIgnored private(set) var payments: PaymentsModel!
    /// How many times a step, or another part of the screen, brought a newer visit.
    @ObservationIgnored private var taken = 0
    /// Goes up when a step leaves and when it ends, so that a read knows whether it began after one.
    @ObservationIgnored private var sends = 0

    let visitId: String
    let salon: Membership

    @ObservationIgnored let session: Session
    @ObservationIgnored let now: () -> Date
    /// Tells Today that the visit moved, so its list is right the moment the person goes back.
    @ObservationIgnored private let onChange: (DayVisit) -> Void
    /// The last try that did not go through, kept to send again as it was.
    private var unsent: KeptStep?
    /// The price as it was left when its sheet closed.
    @ObservationIgnored private var keptPrice: PriceDraft.Kept?
    /// The same things on this phone, for when the visit or the app is closed before they end.
    @ObservationIgnored private let unfinished: Unfinished?

    init(
        session: Session,
        salon: Membership,
        visitId: String,
        known: DayVisit? = nil,
        detail: VisitDetail? = nil,
        failure: APIFailure? = nil,
        working: Work? = nil,
        done: Work? = nil,
        trouble: Trouble? = nil,
        isChecking: Bool = false,
        surcharges: [Surcharge]? = nil,
        offers: [BookedService]? = nil,
        payments: PaymentsModel.Start = PaymentsModel.Start(),
        now: @escaping () -> Date = Date.init,
        onChange: @escaping (DayVisit) -> Void = { _ in }
    ) {
        self.session = session
        self.salon = salon
        self.visitId = visitId
        self.visit = detail?.visit ?? known
        self.detail = detail
        self.failure = failure
        self.working = working
        self.done = done
        self.trouble = trouble
        self.isChecking = isChecking
        self.surcharges = surcharges
        self.offers = offers
        self.now = now
        self.onChange = onChange
        unfinished = session.person.map { person in
            Unfinished(defaults: session.defaults, person: person.id, businessId: salon.businessId, now: now) { [weak session] in
                session?.person?.id == person.id
            }
        }
        self.payments = PaymentsModel(session: session, salon: salon, visit: self, start: payments, unfinished: unfinished, now: now)
        if trouble == nil, let step = unfinished?.read(visitId).step {
            unsent = step
            self.trouble = Trouble(work: step.work, failure: .noAnswer)
        }
    }

    // MARK: The price while it is agreed

    /// The price as it was left, or a new one when the visit changed since.
    func openPrice() -> PriceDraft? {
        guard let detail else { return nil }
        var price = PriceDraft(detail, kept: keptPrice ?? unfinished?.read(visitId).price)
        if let surcharges { price.list(surcharges) }
        if let offers { price.offer(offers) }
        return price
    }

    /// Call after each change to the price, so this phone keeps it. One nobody touched is not kept.
    func priceEdited(_ price: PriceDraft) {
        guard let detail, working == nil, done == nil else { return }
        let kept = price.kept == PriceDraft(detail).kept ? nil : price.kept
        keptPrice = kept
        unfinished?.change(visitId) { $0.price = kept }
    }

    private func forgetPrice() {
        keptPrice = nil
        unfinished?.change(visitId) { $0.price = nil }
    }

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            let (before, left) = (taken, sends)
            let fresh = try await session.salon.visit(visitId, of: salon.businessId)
            // An answer that left before a step or newer money was saved would take it back on the screen.
            if before == taken { show(fresh, isAfter: left == sends) }
            failure = nil
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                failure = error
            }
        }
    }

    /// A read already on its way may have left before the change, so this one starts after it.
    func loadAfterChange() async {
        while isLoading { await Task.yield() }
        await load()
    }

    /// Reads the salon's extra charges for the price. A failure leaves the price usable without them.
    func loadSurcharges() async {
        guard surcharges == nil else { return }
        do {
            surcharges = try await session.salon.surcharges(of: salon.businessId)
            surchargesFailure = nil
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                surchargesFailure = error
            }
        }
    }

    /// Reads the services this pet can have. One the salon has no price for is left out.
    func loadOffers() async {
        guard let visit, offers == nil else { return }
        offersFailure = nil
        let booking = session.desk.booking
        let businessId = salon.businessId
        do {
            async let rules = booking.rules(of: businessId)
            async let file = booking.petFile(visit.petId, of: businessId)
            let (services, pet) = try await (rules.services, file)
            offers = services.compactMap { service in
                service.price(for: visit.petSize, file: pet).map { price in
                    BookedService(
                        id: service.id, name: service.name, fromCents: price.fromCents, toCents: price.toCents, isAddOn: service.isAddOn
                    )
                }
            }
        } catch {
            let failure = (error as? APIFailure) ?? APIFailure(thrown: error)
            if failure == .signedOut {
                session.expire()
            } else {
                offersFailure = failure
            }
        }
    }

    // MARK: Steps

    @discardableResult
    func checkIn() async -> Outcome {
        await send(.change(.checkIn), as: .checkingIn)
    }

    func undoCheckIn(reason: String) async -> Outcome {
        await send(.change(.undoCheckIn(reason: reason)), as: .undoingCheckIn)
    }

    /// - Parameter exceptionReason: An owner's reason for starting while something required is missing.
    @discardableResult
    func start(exceptionReason: String? = nil) async -> Outcome {
        await send(.change(.start(exceptionReason: exceptionReason)), as: .starting)
    }

    func markReady(_ outcome: ServiceOutcome, reason: String?) async -> Outcome {
        await send(.change(.markReady(outcome: outcome, reason: reason)), as: .markingReady)
    }

    func returnToGrooming(reason: String) async -> Outcome {
        await send(.change(.returnToGrooming(reason: reason)), as: .returning)
    }

    /// Nothing is sent while something is missing. The screen then says what.
    func accept(_ price: AcceptedPrice?) async -> Outcome {
        guard let price else { return .notSaved }
        return await send(.price(price), as: visit?.status == .ready ? .loweringPrice : .savingPrice)
    }

    /// Sends the step that got no answer again, exactly as it was and under the same key.
    @discardableResult
    func sendAgain() async -> Outcome {
        guard let unsent else { return .notSaved }
        return await send(unsent.step, as: unsent.work)
    }

    /// The last step can go out again as it was.
    var canSendAgain: Bool { unsent != nil && trouble != nil }

    /// Reads the visit to see whether the step that got no answer was saved.
    /// The screen then says what the salon really has.
    @discardableResult
    func check() async -> Outcome {
        guard unsent != nil, working == nil, !isChecking else { return .notSaved }
        isChecking = true
        await loadAfterChange()
        isChecking = false
        guard unsent != nil else { return trouble == nil ? .saved : .overtaken }
        if failure != nil { trouble?.checked = .notRead }
        return .notSaved
    }

    /// Forgets a step that did not go through, when the person closes the sheet
    /// it came from. One that may be saved stays said.
    func dismissTrouble() {
        if trouble?.isUnconfirmed == true { return }
        trouble = nil
    }

    /// The confirmation has been read.
    func settle() {
        done = nil
    }

    private func send(_ step: Step, as work: Work) async -> Outcome {
        // A second tap while the first is on its way does nothing.
        guard working == nil, !isChecking else { return .notSaved }
        // The same step after a failure is the same try. Anything else is a new one.
        let attempt = unsent.flatMap { $0.step == step ? $0.attempt : nil } ?? Attempt(at: now())
        working = work
        done = nil
        trouble = nil
        let sent = KeptStep(
            work: work, step: step, attempt: attempt, statusThen: visit?.status, acceptedThen: visit?.isPriceAccepted ?? false,
            totalThen: detail?.acceptedTotalCents, eventsThen: detail?.events.map(\.id)
        )
        // Written down before it leaves, so that closing the app does not lose what became of it.
        unfinished?.change(visitId) { $0.step = sent }
        sends += 1
        defer {
            sends += 1
            working = nil
        }
        do {
            switch step {
            case .change(let change):
                let fresh = try await session.salon.apply(change, to: visitId, of: salon.businessId, attempt: attempt)
                forgetStep()
                taken += 1
                show(fresh)
                failure = nil
            case .price(let price):
                let total = try await session.salon.accept(price, for: visitId, of: salon.businessId, attempt: attempt)
                forgetStep()
                forgetPrice()
                taken += 1
                // The price is saved. Show it at once, then read the balance that follows from it.
                visit?.isPriceAccepted = true
                detail?.visit.isPriceAccepted = true
                detail?.acceptedTotalCents = total
                detail?.acceptedLines = price.lines
                detail?.acceptance = Acceptance(id: attempt.key, by: price.acceptedBy, method: price.method, at: attempt.at)
                if let visit { onChange(visit) }
                await loadAfterChange()
            }
            saves += 1
            done = work
            return .saved
        } catch {
            switch error {
            case .signedOut:
                session.expire()
                return .notSaved
            case .refused(.notToday):
                // The day passed, or someone moved the appointment, since this screen read it.
                forgetStep()
                await loadAfterChange()
                trouble = Trouble(work: work, failure: error, day: visit?.dropOffFrom)
                return .overtaken
            case .moved, .conflict, .notFound:
                // Someone else got there first. Show where the visit stands now.
                forgetStep()
                trouble = Trouble(work: work, failure: error)
                await loadAfterChange()
                return .overtaken
            default:
                unsent = sent
                // The server refused it, so there is nothing to find out later.
                if !error.mayBeSaved { unfinished?.change(visitId) { $0.step = nil } }
                trouble = Trouble(work: work, failure: error)
                return .notSaved
            }
        }
    }

    private func forgetStep() {
        unsent = nil
        unfinished?.change(visitId) { $0.step = nil }
    }

    /// Shows a visit that another part of the screen read or changed, and tells Today.
    func take(_ fresh: VisitDetail) {
        taken += 1
        failure = nil
        show(fresh)
    }

    /// - Parameter isAfter: The visit was read after the last step ended, so what it does not show was not saved.
    private func show(_ fresh: VisitDetail, isAfter: Bool = false) {
        let moved = fresh.visit != visit
        detail = fresh
        visit = fresh.visit
        settleStep(fresh, isAfter: isAfter)
        payments.seen(fresh)
        // Once it is on another day, the note about the old one is wrong too.
        if let day = trouble?.day, day != fresh.visit.dropOffFrom { trouble = nil }
        if moved { onChange(fresh.visit) }
    }

    /// A step that got no answer may have been saved all the same. A visit read after it says which.
    private func settleStep(_ fresh: VisitDetail, isAfter: Bool) {
        guard let then = unsent, let trouble, working == nil else { return }
        let work = then.work
        if then.wasSaved(in: fresh, by: salon.memberId) {
            forgetStep()
            self.trouble = nil
            saves += 1
            if work.isPrice { forgetPrice() }
            // Said as any other step that was saved, unless the visit is already past it.
            if work.isPrice || fresh.visit.status == work.end { done = work }
        } else if fresh.visit.status != then.statusThen || fresh.visit.isPriceAccepted != then.acceptedThen
            || fresh.acceptedTotalCents != then.totalThen {
            forgetStep()
            self.trouble = Trouble(work: work, failure: .conflict)
        } else if isAfter, trouble.isUnconfirmed {
            self.trouble?.checked = .notThere
            unfinished?.change(visitId) { $0.step = nil }
        }
    }

    // MARK: What the screen offers

    /// The one main step for this person now, when the server allows one that the phone can do.
    var mainStep: MainStep? {
        guard let visit else { return nil }
        switch visit.status {
        case .scheduled:
            // A check-in that got no answer keeps the time it was made at, so it can still be sent after its day has passed.
            let isUnsent = trouble?.work == .checkingIn && unsent != nil
            return visit.steps.contains(.checkIn) || isUnsent ? .checkIn : nil
        case .checkedIn:
            if !visit.isPriceAccepted {
                return visit.steps.contains(.acceptPrice) && detail != nil ? .confirmPrice : nil
            }
            guard visit.steps.contains(.start), let detail else { return nil }
            if detail.missingAgreements.isEmpty && detail.missingDocuments.isEmpty { return .start }
            return salon.roles.owner ? .startAnyway : nil
        case .inProgress:
            return visit.steps.contains(.markReady) ? .markReady : nil
        case .ready, .completed, .cancelled, .noShow:
            return nil
        }
    }

    enum MainStep: Equatable, Sendable {
        case checkIn
        case confirmPrice
        case start
        /// An owner starts while something required is missing, and says why.
        case startAnyway
        case markReady
    }

    /// Owners and front desk may take back a check-in made by mistake.
    var canUndoCheckIn: Bool {
        visit?.status == .checkedIn && (salon.roles.owner || salon.roles.frontDesk)
    }

    /// The price can be agreed again while the pet is in the salon, when the work turns out different.
    var canChangePrice: Bool {
        guard let visit, detail != nil else { return false }
        return visit.isPriceAccepted && visit.steps.contains(.acceptPrice)
    }

    /// Owners and front desk may send a ready pet back when it needs more work.
    var canReturnToGrooming: Bool { visit?.steps.contains(.returnToGrooming) == true }

    /// An owner may take something off until the pet leaves.
    var canLowerPrice: Bool { detail != nil && visit?.steps.contains(.lowerPrice) == true }
}
