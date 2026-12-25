import Foundation
import Observation

/// Changes to a booked visit: another time, another groomer, a confirmation,
/// a cancellation or a no-show. Offered to owners and front desk, and only
/// where the server takes them.
///
/// The screen changes after the server confirms, and a change that got no
/// answer is sent again as the same try.
@MainActor
@Observable
final class ChangesModel {
    enum Work: Equatable, Sendable { case move, services, reassign, confirm, cancel, noShow }

    struct Trouble: Equatable, Sendable {
        let work: Work
        let failure: APIFailure
    }

    /// What a debug scene opens with.
    struct Start {
        var working: Work?
        var trouble: Trouble?
        var saved: Work?
        /// The time a move starts with.
        var choice: TimeChoice?
    }

    private(set) var working: Work?
    private(set) var trouble: Trouble?
    /// The last change the server confirmed, and where the visit stood after it.
    private var kept: (work: Work, status: VisitStatus?)?

    /// The visit as it stands, read when a move or another groomer is asked for.
    private(set) var booked: BookedVisit?
    private(set) var rules: BookingRules?
    /// The day looked at.
    private(set) var day: String?
    private(set) var open: OpenTimes?
    private(set) var choice: TimeChoice?
    private(set) var isReading = false
    private(set) var readFailure: APIFailure?

    @ObservationIgnored private let visit: VisitModel
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var unsent: (change: BookingChange, attempt: Attempt)?
    @ObservationIgnored private var questions = 0
    @ObservationIgnored private let firstChoice: TimeChoice?

    init(_ visit: VisitModel, start: Start = Start()) {
        self.visit = visit
        self.now = visit.now
        self.working = start.working
        self.trouble = start.trouble
        self.firstChoice = start.choice
        self.kept = start.saved.map { ($0, visit.visit?.status) }
    }

    // MARK: What is offered

    private var may: Bool { visit.salon.roles.owner || visit.salon.roles.frontDesk }

    var canMove: Bool { may && visit.visit?.steps.contains(.reschedule) == true }

    /// Before check-in the services change here. After it they change with the price.
    var canChangeServices: Bool { may && visit.visit?.steps.contains(.changeServices) == true }

    var canReassign: Bool {
        switch visit.visit?.status {
        case .scheduled, .checkedIn, .inProgress: may
        default: false
        }
    }

    var canConfirm: Bool { may && visit.visit?.status == .scheduled && visit.visit?.isConfirmed == false }

    var canCancel: Bool { may && visit.visit?.steps.contains(.cancel) == true }

    /// The server takes a no-show once the drop-off time has begun.
    var canMarkNoShow: Bool { may && visit.visit?.steps.contains(.markNoShow) == true }

    /// The last change saved, for the note that says so. The note goes once the visit moves on.
    var saved: Work? { kept?.status == visit.visit?.status ? kept?.work : nil }

    var offersAny: Bool { canMove || canChangeServices || canReassign || canConfirm || canCancel || canMarkNoShow }

    // MARK: Times for a move

    /// Reads where the visit stands and what is open on its day, or today when that has passed.
    func startOver() async {
        booked = nil
        open = nil
        choice = firstChoice
        day = nil
        kept = nil
        await read()
    }

    func chooseDay(_ other: String) async {
        guard other != day, other >= today, working == nil else { return }
        day = other
        choice = nil
        await read()
    }

    func chooseTime(_ other: TimeChoice) {
        guard working == nil else { return }
        choice = other
        trouble = nil
    }

    func read() async {
        questions += 1
        let mine = questions
        isReading = true
        readFailure = nil
        let businessId = visit.salon.businessId
        let booking = visit.session.desk.booking
        do {
            if rules == nil { rules = try await booking.rules(of: businessId) }
            let known: BookedVisit
            if let booked {
                known = booked
            } else {
                known = try await booking.booked(visit.visitId, of: businessId)
                booked = known
            }
            let asked = day ?? max(known.serviceDate, today)
            day = asked
            let question = TimesQuestion(
                locationId: known.locationId,
                serviceDate: asked,
                petId: known.petId,
                serviceIds: known.detail.services.map(\.id),
                batherId: known.detail.visit.bather?.id,
                movingVisitId: visit.visitId
            )
            let found = try await booking.openTimes(question, of: businessId).usualFirst(known.detail.visit.groomer?.id)
            guard mine == questions else { return }
            open = found
            if let choice, !found.contains(choice) { self.choice = nil }
        } catch {
            guard mine == questions else { return }
            if error == .signedOut { visit.session.expire() }
            open = nil
            readFailure = error
        }
        isReading = false
    }

    var location: BookingLocation? { rules?.locations.first { $0.id == booked?.locationId } }

    var today: String { TodayModel.serviceDate(at: now(), in: location?.timeZone ?? .gmt) }

    func isClosed(_ day: String) -> Bool {
        location?.hours.allSatisfy { $0.weekday != BookingDates.weekday(of: day) } ?? false
    }

    /// True when the time chosen is the one the visit already has, with the same groomer.
    var staysAsItIs: Bool {
        guard let choice, let visit = booked?.detail.visit else { return false }
        return choice.groomer.id == visit.groomer?.id && isNow(choice.dropOff)
    }

    private func isNow(_ dropOff: DropOff) -> Bool {
        guard let visit = booked?.detail.visit else { return false }
        return dropOff.start == visit.dropOffFrom && dropOff.end == visit.dropOffTo
    }

    // MARK: Another groomer

    /// Who else does these services and works that day. The server says who has
    /// a place at the visit's time only while that time is still ahead, so
    /// someone full is left out only then.
    var otherGroomers: (free: [PersonRef], full: [PersonRef]) {
        let current = booked?.detail.visit.groomer?.id
        let entries = open?.groomers ?? []
        func hasTime(_ entry: GroomerTimes) -> Bool { entry.times.contains { isNow($0.dropOff) } }
        let isKnown = entries.contains { $0.groomer.id == current && hasTime($0) }
        let others = entries.filter { $0.groomer.id != current }
        return (
            others.filter { !isKnown || hasTime($0) }.map(\.groomer),
            others.filter { isKnown && !hasTime($0) }.map(\.groomer)
        )
    }

    // MARK: Saving

    func move() async -> VisitModel.Outcome {
        guard let day, let choice else { return .notSaved }
        return await send(.move(serviceDate: day, dropOff: choice.dropOff, groomerId: choice.groomer.id), as: .move)
    }

    func changeServices(_ ids: [String]) async -> VisitModel.Outcome {
        await send(.services(ids), as: .services)
    }

    func reassign(to groomerId: String) async -> VisitModel.Outcome {
        await send(.reassign(groomerId: groomerId), as: .reassign)
    }

    @discardableResult
    func confirm() async -> VisitModel.Outcome {
        await send(.confirm, as: .confirm)
    }

    func cancel(reason: String) async -> VisitModel.Outcome {
        await send(.cancel(reason: reason), as: .cancel)
    }

    func markNoShow() async -> VisitModel.Outcome {
        await send(.noShow, as: .noShow)
    }

    func dismissTrouble() {
        trouble = nil
    }

    private func send(_ change: BookingChange, as work: Work) async -> VisitModel.Outcome {
        guard working == nil else { return .notSaved }
        // The same change after a failure is the same try. Anything else is a new one.
        let attempt = unsent.flatMap { $0.change == change ? $0.attempt : nil } ?? Attempt(at: now())
        working = work
        trouble = nil
        kept = nil
        defer { working = nil }
        do {
            let fresh = try await visit.session.desk.booking.change(change, visit: visit.visitId, of: visit.salon.businessId, attempt: attempt)
            unsent = nil
            kept = (work, fresh.visit.status)
            visit.take(fresh)
            return .saved
        } catch {
            unsent = nil
            if error == .signedOut {
                visit.session.expire()
                return .notSaved
            }
            trouble = Trouble(work: work, failure: error)
            switch error {
            case .moved, .conflict, .notFound:
                await visit.loadAfterChange()
                return .overtaken
            case .booking:
                if work == .move {
                    // That time will not do. Show what is still open.
                    choice = nil
                    await read()
                }
            default:
                unsent = (change, attempt)
            }
            return .notSaved
        }
    }
}
