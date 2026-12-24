import Foundation
import Observation

/// Answering a salon's invitation.
@MainActor
@Observable
final class InvitationModel {
    enum Work: Equatable, Sendable {
        case joining
        case declining
    }

    enum Problem: Equatable, Sendable {
        case offline
        case noAnswer
        /// The salon withdrew the invitation, or it was already answered.
        case closed
    }

    private(set) var work: Work?
    private(set) var problem: Problem?
    /// What the person was doing when the problem happened.
    private(set) var failed: Work?

    @ObservationIgnored private let session: Session

    init(session: Session, work: Work? = nil, problem: Problem? = nil, failed: Work? = nil) {
        self.session = session
        self.work = work
        self.problem = problem
        self.failed = failed
    }

    func accept(_ invitation: Invitation) async {
        await answer(invitation, .joining)
    }

    func decline(_ invitation: Invitation) async {
        await answer(invitation, .declining)
    }

    private func answer(_ invitation: Invitation, _ kind: Work) async {
        guard work == nil else { return }
        work = kind
        problem = nil
        failed = nil
        defer { work = nil }
        do {
            let person: Person
            switch kind {
            case .joining:
                person = try await session.account.accept(invitationFrom: invitation.businessId)
            case .declining:
                person = try await session.account.decline(invitationFrom: invitation.businessId)
                session.noteDeclined(invitation)
            }
            session.update(person)
        } catch {
            switch error {
            case .signedOut:
                session.expire()
            case .notFound:
                // The invitation is gone. Show what the server has now.
                if let person = try? await session.account.me() {
                    session.update(person)
                } else {
                    problem = .closed
                    failed = kind
                }
            case .offline:
                problem = .offline
                failed = kind
            default:
                problem = .noAnswer
                failed = kind
            }
        }
    }
}
