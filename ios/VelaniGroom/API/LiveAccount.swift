import Foundation
import HTTPTypes
import OpenAPIRuntime
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The account operations, sent to the server through the generated client.
struct LiveAccount: AccountAPI {
    let client: Client
    var device = ThisDevice()

    private var wireDevice: Components.Schemas.Device {
        let kind: Components.Schemas.DeviceKind = switch device.kind {
        case .iphone: .iphone
        case .ipad: .ipad
        case .browser: .browser
        }
        return .init(kind: kind, name: device.name)
    }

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

    func signIn(email: String, code: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.signIn(body: .json(.init(email: email, code: code, stay: stays, device: wireDevice)))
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

    func signIn(email: String, password: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.signInWithPassword(body: .json(.init(email: email, password: password, stay: stays, device: wireDevice)))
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

    func sendPasswordCode(to email: String, language: AppLanguage) async throws(APIFailure) {
        let output = try await send {
            try await client.requestPasswordCode(body: .json(.init(email: email, language: language.wire)))
        }
        switch output {
        case .accepted: return
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func resetPassword(email: String, code: String, to password: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.resetPassword(
                body: .json(.init(email: email, code: code, newPassword: password, stay: stays, device: wireDevice))
            )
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

    func signIn(email: String, recoveryCode: String, stays: Bool) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.signInWithRecoveryCode(
                body: .json(.init(email: email, recoveryCode: recoveryCode, stay: stays, device: wireDevice))
            )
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

    func signIn(memberId: String, pin: String) async throws(APIFailure) -> SignedIn {
        let output = try await send {
            try await client.signInWithPin(body: .json(.init(memberId: memberId, pin: pin)))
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
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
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

    func signOut(token: String) async throws(APIFailure) {
        let output = try await send {
            try await Backend.$givenToken.withValue(token) { try await client.signOut() }
        }
        switch output {
        case .noContent, .unauthorized: return
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: The person's own access

    func security() async throws(APIFailure) -> Security {
        let output = try await send { try await client.getAccountSecurity() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Security(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func sendIdentityCode() async throws(APIFailure) {
        let output = try await send { try await client.requestIdentityCode() }
        switch output {
        case .accepted: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func confirmIdentity(_ proof: IdentityProof) async throws(APIFailure) {
        let sent: Components.Schemas.ConfirmIdentityBody = switch proof {
        case .password(let password): .init(password: password)
        case .code(let code): .init(code: code)
        }
        let output = try await send { try await client.confirmIdentity(body: .json(sent)) }
        switch output {
        case .ok: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func setPassword(_ password: String) async throws(APIFailure) -> Security {
        let output = try await send { try await client.setPassword(body: .json(.init(newPassword: password))) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Security(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func createRecoveryCode() async throws(APIFailure) -> NewRecoveryCode {
        let output = try await send { try await client.createRecoveryCode() }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return NewRecoveryCode(code: body.recoveryCode, at: body.createdAt)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func sendEmailCode(to email: String) async throws(APIFailure) {
        let output = try await send { try await client.requestEmailChange(body: .json(.init(email: email))) }
        switch output {
        case .accepted: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func changeEmail(to email: String, code: String) async throws(APIFailure) -> Person {
        let output = try await send { try await client.changeEmail(body: .json(.init(email: email, code: code))) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func devices() async throws(APIFailure) -> [SignedInDevice] {
        let output = try await send { try await client.listSignedInDevices() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(SignedInDevice.init)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func signOutDevice(_ id: String) async throws(APIFailure) {
        let output = try await send { try await client.signOutDevice(path: .init(deviceId: id)) }
        switch output {
        case .noContent: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func signOutOthers() async throws(APIFailure) -> Int {
        let output = try await send { try await client.signOutOtherDevices() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.signedOut
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Devices the staff share

    func sharedDevices(of businessId: String) async throws(APIFailure) -> [SharedDevice] {
        let output = try await send { try await client.listSharedDevices(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(SharedDevice.init)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func shareThisDevice(with businessId: String, id: String, name: String) async throws(APIFailure) -> String {
        let output = try await send {
            try await client.authorizeSharedDevice(
                path: .init(businessId: businessId),
                body: .json(.init(id: id, name: name, device: wireDevice))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return body.deviceToken
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func removeSharedDevice(_ id: String, of businessId: String) async throws(APIFailure) {
        let output = try await send { try await client.removeSharedDevice(path: .init(businessId: businessId, sharedDeviceId: id)) }
        switch output {
        case .noContent: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func sharedPlace() async throws(APIFailure) -> SharedPlace {
        let output = try await send { try await client.getSharedDevice() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return SharedPlace(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .tooManyRequests: throw .wait(seconds: nil)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func hasPin(at businessId: String) async throws(APIFailure) -> Bool {
        let output = try await send { try await client.getMyPin(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.hasPin
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func setPin(_ pin: String, at businessId: String) async throws(APIFailure) {
        let output = try await send {
            try await client.setMyPin(path: .init(businessId: businessId), body: .json(.init(pin: pin)))
        }
        switch output {
        case .ok: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Leaving

    func leaveSalon(_ businessId: String) async throws(APIFailure) -> Person {
        let output = try await send { try await client.leaveSalon(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func reopenSalon(_ businessId: String) async throws(APIFailure) -> Person {
        let output = try await send { try await client.reopenSalon(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return Person(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func deletionPreview() async throws(APIFailure) -> [DeletionSalon] {
        let output = try await send { try await client.previewAccountDeletion() }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.salons.map(DeletionSalon.init)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func closurePreview(of businessId: String) async throws(APIFailure) -> ClosurePreview {
        let output = try await send { try await client.previewSalonClosure(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ClosurePreview(body)
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func closeSalon(_ businessId: String, name: String, idempotencyKey: String) async throws(APIFailure) -> Date {
        let output = try await send {
            try await client.closeSalon(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: idempotencyKey),
                body: .json(.init(businessName: name))
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.erasedAfter
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func deleteAccount(idempotencyKey: String) async throws(APIFailure) {
        let output = try await send { try await client.deleteAccount(headers: .init(idempotencyKey: idempotencyKey)) }
        switch output {
        case .noContent: return
        case .unauthorized(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 401)
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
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
        case .invalidCredentials: self = .account(.wrongPassword)
        case .invalidRecoveryCode: self = .account(.wrongRecoveryCode)
        case .invalidPin: self = .account(.wrongPin)
        case .deviceNotAuthorized: self = .account(.deviceNotShared)
        case .identityRequired: self = .account(.identityNeeded)
        case .onlyOwner: self = .account(.onlyOwner)
        case .validationFailed where problem?.fields?.contains { $0.code == "too_common" } == true:
            self = .account(.tooCommon)
        case .validationFailed where problem?.fields?.contains { $0.path == "email" && $0.code == "taken" } == true:
            self = .account(.emailTaken)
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
        case .salonClosed: self = .refused(.salonClosed)
        case .personalSignInRequired: self = .refused(.personalNeeded)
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
            // Null only in a staff session, whose pages never show it.
            email: me.email ?? "",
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
            },
            closedSalons: me.closedSalons.map {
                ClosedSalon(businessId: $0.businessId, businessName: $0.businessName, erasedAfter: $0.erasedAfter)
            },
            session: OpenSession(id: me.session.id, isStaff: me.session.kind == .staff, businessId: me.session.businessId)
        )
    }
}

extension Security {
    init(_ wire: Components.Schemas.AccountSecurity) {
        self.init(hasPassword: wire.hasPassword, recoveryCodeAt: wire.recoveryCodeCreatedAt)
    }
}

extension SignedInDevice {
    init(_ wire: Components.Schemas.SignedInDevice) {
        self.init(
            id: wire.id,
            kind: DeviceKind(rawValue: wire.device.kind.rawValue) ?? .browser,
            name: wire.device.name,
            signedInAt: wire.signedInAt,
            lastUsedAt: wire.lastUsedAt,
            staysUntil: wire.trustedUntil,
            isCurrent: wire.isCurrent,
            isShared: wire.isShared
        )
    }
}

extension SharedDevice {
    init(_ wire: Components.Schemas.SharedDevice) {
        self.init(
            id: wire.id,
            name: wire.name,
            authorizedBy: wire.authorizedBy,
            authorizedAt: wire.authorizedAt,
            lastUsedAt: wire.lastUsedAt
        )
    }
}

extension SharedPlace {
    init(_ wire: Components.Schemas.SharedDeviceStaff) {
        self.init(
            businessId: wire.businessId,
            businessName: wire.businessName,
            staff: wire.staff.map {
                StaffName(memberId: $0.memberId, name: $0.name, hasPin: $0.hasPin, lockedUntil: $0.lockedUntil)
            }
        )
    }
}

extension DeletionSalon {
    init(_ wire: Components.Schemas.DeletionSalon) {
        self.init(
            businessId: wire.businessId,
            businessName: wire.businessName,
            isOwner: wire.isOwner,
            isOnlyOwner: wire.isOnlyOwner,
            otherMembers: wire.otherMembers,
            openAppointments: wire.openAppointments,
            nextDay: wire.nextServiceDate
        )
    }
}

extension ClosurePreview {
    init(_ wire: Components.Schemas.SalonClosurePreview) {
        self.init(
            openAppointments: wire.openAppointments,
            nextDay: wire.nextServiceDate,
            owedCents: wire.balanceDueCents,
            clients: wire.clients,
            pets: wire.pets,
            otherMembers: wire.otherMembers
        )
    }
}
