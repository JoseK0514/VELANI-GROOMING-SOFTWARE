import Foundation
import Observation

/// One visit, read in full when its screen opens.
///
/// The screen opens with what the row on Today already knew, so the pet's
/// name and status are there at once and the rest follows.
@MainActor
@Observable
final class VisitModel {
    private(set) var visit: DayVisit?
    private(set) var detail: VisitDetail?
    private(set) var failure: APIFailure?
    private(set) var isLoading = false

    let visitId: String
    let salon: Membership

    @ObservationIgnored private let session: Session

    init(session: Session, salon: Membership, visitId: String, known: DayVisit? = nil, detail: VisitDetail? = nil, failure: APIFailure? = nil) {
        self.session = session
        self.salon = salon
        self.visitId = visitId
        self.visit = detail?.visit ?? known
        self.detail = detail
        self.failure = failure
    }

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            let fresh = try await session.salon.visit(visitId, of: salon.businessId)
            detail = fresh
            visit = fresh.visit
            failure = nil
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                failure = error
            }
        }
    }
}
