import Foundation
import HTTPTypes
import OpenAPIRuntime
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The account operations, sent to the server through the generated client.
struct LiveAccount: AccountAPI {
    let client: Client

    func sendCode(to email: String, language: AppLanguage) async throws(APIFailure) {
        let output = try await send {
            try await client.requestSignInCode(body: .json(.init(email: email, language: language.wire)))
        }
        switch output {
        case .accepted: return
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func signIn(email: String, code: String) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.signIn(body: .json(.init(email: email, code: code)))
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return SignedIn(token: body.token, person: Person(body.me))
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func me() async throws(APIFailure) -> Person {
        let output = try await send { try await client.getMe() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized: throw .signedOut
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func setName(_ name: String, version: Int, idempotencyKey: String) async throws(APIFailure) -> Person {
        let output = try await send {
            try await client.updateMe(
                headers: .init(idempotencyKey: idempotencyKey),
                body: .json(.init(version: version, name: name))
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized: throw .signedOut
        case .conflict: throw .conflict
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func accept(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        let output = try await send { try await client.acceptInvitation(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func decline(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        let output = try await send { try await client.declineInvitation(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func createSalon(_ draft: SalonDraft) async throws(APIFailure) {
        let output = try await send {
            try await client.createBusiness(
                headers: .init(idempotencyKey: draft.idempotencyKey),
                body: .json(.init(
                    id: draft.id,
                    name: draft.name,
                    language: .init(value1: draft.language.wire, value2: .init(stringLiteral: draft.language.rawValue)),
                    memberId: draft.memberId,
                    location: .init(
                        id: draft.locationId,
                        name: draft.name,
                        timeZone: draft.timeZone,
                        holdingPlaces: draft.places
                    )
                ))
            )
        }
        switch output {
        case .created: return
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict: throw .conflict
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func signOut() async throws(APIFailure) {
        let output = try await send { try await client.signOut() }
        switch output {
        case .noContent, .unauthorized: return
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    /// Runs one call and turns anything it throws into the reason the person sees.
    private func send<Output: Sendable>(
        _ call: @Sendable () async throws -> Output
    ) async throws(APIFailure) -> Output {
        try await APIFailure.guarding(call)
    }
}

extension APIFailure {
    /// From a refusal the server described.
    init(_ problem: Components.Schemas.Problem?, status: Int) {
        if let booking = BookingRefusal(problem) {
            self = .booking(booking)
            return
        }
        switch problem?.code {
        case .invalidCode: self = .wrongCode
        case .codeAttemptsExceeded: self = .tooManyTries
        case .unauthorized: self = .signedOut
        case .validationFailed: self = .invalid(fields: (problem?.fields ?? []).map(\.path))
        case .notFound: self = .notFound
        case .versionConflict, .idempotencyKeyReused: self = .conflict
        case .rateLimited: self = .wait(seconds: nil)
        case .invalidTransition, .correctionNotAllowed:
            self = StatusConflict(problem).map(APIFailure.moved) ?? .conflict
        case .priceNotAccepted: self = .refused(.priceNotAccepted)
        case .agreementMissing: self = .refused(.agreementMissing)
        case .documentMissing: self = .refused(.documentMissing)
        case .ownerApprovalRequired: self = .refused(.ownerNeeded)
        case .forbidden: self = .refused(.notAllowed)
        case .subscriptionSuspended: self = .refused(.salonSuspended)
        case .notToday: self = .refused(.notToday)
        default: self = status == 401 ? .signedOut : .unexpected(status: status)
        }
    }

    /// From an error thrown before an answer could be read.
    init(thrown error: any Error) {
        let client = error as? ClientError
        let cause = client?.underlyingError ?? error
        if let limited = cause as? RateLimited {
            self = .wait(seconds: limited.seconds)
        } else if let url = cause as? URLError {
            switch url.code {
            case .notConnectedToInternet, .dataNotAllowed: self = .offline
            // A change that left before the connection was lost may have arrived. A reading changes nothing.
            case .networkConnectionLost: self = client?.request.map { $0.method != .get } == true ? .noAnswer : .offline
            default: self = .noAnswer
            }
        } else if let status = client?.response?.status.code {
            self = .unexpected(status: status)
        } else {
            self = .noAnswer
        }
    }
}

extension AppLanguage {
    var wire: Components.Schemas.Language {
        switch self {
        case .en: .en
        case .es: .es
        }
    }

    init(_ wire: Components.Schemas.Language) {
        switch wire {
        case .en: self = .en
        case .es: self = .es
        }
    }
}

extension Person {
    init(_ me: Components.Schemas.Me) {
        self.init(
            id: me.id,
            email: me.email,
            name: me.name,
            language: AppLanguage(me.language),
            version: me.version,
            salons: me.memberships.filter { $0.status == .active }.map {
                Membership(
                    businessId: $0.businessId,
                    businessName: $0.businessName,
                    memberId: $0.memberId,
                    roles: Roles(owner: $0.isOwner, frontDesk: $0.isFrontDesk, groomer: $0.isGroomer)
                )
            },
            invitations: me.invitations.map {
                Invitation(
                    businessId: $0.businessId,
                    businessName: $0.businessName,
                    roles: Roles(owner: $0.isOwner, frontDesk: $0.isFrontDesk, groomer: $0.isGroomer),
                    inviterName: $0.invitedBy.name,
                    inviterEmail: $0.invitedBy.email,
                    invitedAt: $0.invitedAt
                )
            }
        )
    }
}
