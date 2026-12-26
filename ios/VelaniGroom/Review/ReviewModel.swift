import Foundation
import Observation

/// A change with what a person needs to understand it.
struct ReviewEntry: Equatable, Identifiable {
    let change: FlaggedChange
    /// Who took the step. Nil once they have left the salon.
    var by: String?
    /// The visit as it stands now. Nil when it could not be found.
    var detail: VisitDetail?
    var id: String { change.id }
}

/// The steps that were not applied and wait for the owner or the front desk.
///
/// An entry leaves the list once the server confirms that it was reviewed,
/// and the visit it was about stays as it is.
@MainActor
@Observable
final class ReviewModel {
    struct Day: Equatable, Identifiable {
        /// The salon's date, such as "2026-12-24".
        let date: String
        var entries: [ReviewEntry]
        var id: String { date }
    }

    struct Waiting: Equatable {
        let count: Int
        let hasMore: Bool
    }

    /// Each entry brings its visit, so a page stays small.
    private static let pageSize = 20
    private static let countedAtMost = 100

    private(set) var entries: [ReviewEntry]?
    private(set) var failure: APIFailure?
    /// An older page that could not be read.
    private(set) var moreFailure: APIFailure?
    private(set) var isLoading = false
    private(set) var isLoadingMore = false
    private(set) var zone = TimeZone.current
    private(set) var staff: [StaffMember] = []
    /// How many wait, for the row in More. The server is asked for a hundred at most.
    private(set) var waiting: Waiting?
    /// The last count did not work, so how many wait is not known. That is not the same as none.
    private(set) var countFailure: APIFailure?
    private var next: String?

    let session: Session
    let salon: Membership
    let sender: ClientsSender
    @ObservationIgnored let now: () -> Date
    @ObservationIgnored private var reads = 0
    @ObservationIgnored private var counts = 0

    /// - Parameter trouble: For a debug scene: why the last review was not saved.
    init(session: Session, salon: Membership, now: @escaping () -> Date = Date.init, trouble: APIFailure? = nil) {
        self.session = session
        self.salon = salon
        self.now = now
        self.sender = ClientsSender(session: session, now: now)
        sender.trouble = trouble.map { ClientsTrouble(work: .reviewing, failure: $0) }
    }

    var hasMore: Bool { next != nil }

    /// The entries by the day of the step, in the order the server gave them.
    var days: [Day] {
        var days: [Day] = []
        for entry in entries ?? [] {
            let date = TodayModel.serviceDate(at: entry.change.at, in: zone)
            if let index = days.firstIndex(where: { $0.date == date }) {
                days[index].entries.append(entry)
            } else {
                days.append(Day(date: date, entries: [entry]))
            }
        }
        return days
    }

    // MARK: Reading

    /// Counts the ones that wait, now and each time the person comes back.
    func count() async {
        counts += 1
        let mine = counts
        do {
            let page = try await session.desk.review.waiting(Self.countedAtMost, after: nil, of: salon.businessId)
            guard mine == counts else { return }
            countFailure = nil
            waiting = Waiting(count: page.items.count, hasMore: page.next != nil)
        } catch {
            guard mine == counts else { return }
            // The row says that it has to be checked, and the page it opens says what is wrong.
            countFailure = fell(error)
            waiting = nil
        }
    }

    func load() async {
        reads += 1
        let mine = reads
        isLoading = true
        do {
            let (page, staff, locations) = try await firstPage()
            let entries = try await entries(of: page.items, by: staff)
            guard mine == reads else { return }
            self.staff = staff
            zone = locations.first?.timeZone ?? zone
            self.entries = entries
            next = page.next
            failure = nil
            moreFailure = nil
        } catch {
            guard mine == reads else { return }
            failure = fell(error)
        }
        isLoading = false
    }

    func loadMore() async {
        guard let next, !isLoadingMore else { return }
        let mine = reads
        isLoadingMore = true
        moreFailure = nil
        do {
            let page = try await session.desk.review.waiting(Self.pageSize, after: next, of: salon.businessId)
            let older = try await entries(of: page.items, by: staff)
            if mine == reads {
                entries = (entries ?? []) + older
                self.next = page.next
            }
        } catch {
            if mine == reads { moreFailure = fell(error) }
        }
        isLoadingMore = false
    }

    private func firstPage() async throws(APIFailure) -> (ListPage<FlaggedChange>, [StaffMember], [SalonLocation]) {
        let (review, salonAPI, businessId) = (session.desk.review, session.salon, salon.businessId)
        do {
            async let page = review.waiting(Self.pageSize, after: nil, of: businessId)
            async let staff = salonAPI.staff(of: businessId)
            async let locations = salonAPI.locations(of: businessId)
            return try await (page, staff, locations)
        } catch {
            throw (error as? APIFailure) ?? APIFailure(thrown: error)
        }
    }

    /// The visits say why each step was not applied. One that is gone leaves its entry to say so in general.
    private func entries(of changes: [FlaggedChange], by staff: [StaffMember]) async throws(APIFailure) -> [ReviewEntry] {
        let visits = try await visits(Set(changes.compactMap(\.visitId)))
        return changes.map { change in
            ReviewEntry(
                change: change,
                by: staff.first { $0.id == change.memberId }?.name,
                detail: change.visitId.flatMap { visits[$0] }
            )
        }
    }

    private func visits(_ ids: Set<String>) async throws(APIFailure) -> [String: VisitDetail] {
        let (salonAPI, businessId) = (session.salon, salon.businessId)
        do {
            return try await withThrowingTaskGroup(of: (String, VisitDetail?).self) { group in
                for id in ids {
                    group.addTask {
                        do throws(APIFailure) {
                            return (id, try await salonAPI.visit(id, of: businessId))
                        } catch {
                            if error == .notFound { return (id, nil) }
                            throw error
                        }
                    }
                }
                var found: [String: VisitDetail] = [:]
                for try await (id, detail) in group { found[id] = detail }
                return found
            }
        } catch {
            throw (error as? APIFailure) ?? APIFailure(thrown: error)
        }
    }

    private func fell(_ error: APIFailure) -> APIFailure? {
        guard error == .signedOut else { return error }
        session.expire()
        return nil
    }

    /// The visit moved on while it was open over the list.
    func took(_ visit: DayVisit) {
        for index in entries?.indices ?? 0..<0 where entries?[index].detail?.visit.id == visit.id {
            entries?[index].detail?.visit = visit
        }
    }

    // MARK: Reviewing

    /// True once the server has confirmed it. The entry stays until `leave`, so what was saved can be read first.
    func finish(_ changeId: String, note: String) async -> Bool {
        struct Step: Hashable { let changeId: String, note: String? }

        let step = Step(changeId: changeId, note: ClientEntry.filled(note))
        let sent = await sender.send(.reviewing, step) { attempt async throws(APIFailure) in
            try await session.desk.review.finish(changeId, note: step.note, of: salon.businessId, attempt: attempt)
        }
        if case .saved = sent { return true }
        return false
    }

    /// A form about a change was closed.
    func settle() async {
        let wasOvertaken = sender.trouble?.isOvertaken ?? false
        sender.dismiss()
        // It is no longer waiting, so the list here is old.
        if wasOvertaken { await load() }
    }

    func leave(_ changeId: String) async {
        entries?.removeAll { $0.id == changeId }
        // What was on the screen is done, and more is waiting.
        if entries?.isEmpty == true, hasMore { await load() }
    }
}
