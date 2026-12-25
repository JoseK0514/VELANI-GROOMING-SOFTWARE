import Foundation
import OpenAPIRuntime

/// The steps that were not applied, through the generated client.
struct LiveReview: ReviewAPI {
    let client: Client

    func waiting(_ limit: Int, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<FlaggedChange> {
        let output = try await APIFailure.guarding {
            try await client.listFlaggedChanges(
                path: .init(businessId: businessId),
                query: .init(outcome: .flagged, cursor: cursor, limit: limit)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ListPage(items: body.items.map(FlaggedChange.init), next: body.nextCursor)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func finish(_ changeId: String, note: String?, of businessId: String, attempt: Attempt) async throws(APIFailure) {
        let output = try await APIFailure.guarding {
            try await client.resolveChange(
                path: .init(businessId: businessId, changeId: changeId),
                headers: .init(idempotencyKey: attempt.key),
                body: .json(.init(note: note))
            )
        }
        switch output {
        case .ok: return
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }
}

extension FlaggedChange {
    init(_ change: Components.Schemas.Change) {
        self.init(
            id: change.id,
            memberId: change.memberId,
            step: FlaggedStep(rawValue: change.operation),
            visitId: change.appointmentId,
            at: change.deviceTime ?? change.receivedAt,
            receivedAt: change.receivedAt,
            written: change.request?.body.map(WrittenStep.init) ?? WrittenStep()
        )
    }
}

private extension WrittenStep {
    /// The parts of the step's own body that a person wrote. The contract leaves the body open.
    struct Body: Decodable {
        struct Line: Decodable { let amountCents: Int }

        let lines: [Line]?
        let acceptedByName: String?
        let releasedToName: String?
        let releaseAuthorizedBy: String?
        let outcome: String?
        let outcomeReason: String?
        let exceptionReason: String?
    }

    init(_ sent: OpenAPIValueContainer) {
        guard let data = try? JSONEncoder().encode(sent), let body = try? JSONDecoder().decode(Body.self, from: data) else {
            self.init()
            return
        }
        self.init(
            totalCents: body.lines.map { $0.reduce(0) { $0 + $1.amountCents } },
            acceptedBy: body.acceptedByName,
            pickedUpBy: body.releasedToName,
            authorizedBy: body.releaseAuthorizedBy,
            outcome: body.outcome.flatMap(Components.Schemas.ServiceOutcome.init(rawValue:)).map(ServiceOutcome.init),
            reason: body.outcomeReason ?? body.exceptionReason
        )
    }
}
