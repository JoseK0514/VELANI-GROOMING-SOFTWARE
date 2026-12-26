import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import VelaniGroom

/// Checks what the app sends about a person's access, and how the server's refusals reach them.
@Suite("Access calls")
struct LiveAccessTests {
    private static let me = #"""
    {"id":"p-1","email":"kiara@patitas.example","name":"Kiara Vega","language":"es","version":3,"memberships":[],"invitations":[],
     "closedSalons":[{"businessId":"b-3","businessName":"Salón Viejo","erasedAfter":"2027-01-20T14:03:22.512Z"}],
     "session":{"id":"s-1","kind":"staff","businessId":"b-1","trustedUntil":null}}
    """#

    private func account(
        _ answer: StubTransport.Answer,
        deviceToken: String? = nil,
        requests: Requests = Requests()
    ) -> (LiveAccount, StubTransport) {
        let transport = StubTransport(answer)
        let client = Backend.client(token: { "token-123" }, device: { deviceToken }, requests: requests, transport: transport)
        return (LiveAccount(client: client, device: ThisDevice(kind: .iphone, name: "iPhone de Kiara")), transport)
    }

    private func failure(_ run: () async throws -> Void) async -> APIFailure? {
        do {
            try await run()
            return nil
        } catch {
            return error as? APIFailure
        }
    }

    @Test("A password signs in with this phone's name and the choice to stay, and no token")
    func password() async throws {
        let (account, transport) = account(.json(201, #"{"token":"abc","me":\#(Self.me)}"#))
        let result = try await account.signIn(email: "kiara@patitas.example", password: "tres perros azules", stays: false)
        #expect(result.token == "abc")
        #expect(result.person.session == OpenSession(id: "s-1", isStaff: true, businessId: "b-1"))
        #expect(result.person.closedSalons.map(\.businessName) == ["Salón Viejo"])

        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/auth/password-sessions")
        #expect(sent.request.headerFields[.authorization] == nil)
        #expect(sent.json["password"] as? String == "tres perros azules")
        #expect(sent.json["stay"] as? Bool == false)
        let device = try #require(sent.json["device"] as? [String: Any])
        #expect(device["kind"] as? String == "iphone")
        #expect(device["name"] as? String == "iPhone de Kiara")
    }

    @Test("A shared phone says which one it is with every request")
    func sharedDevice() async throws {
        let (account, transport) = account(.json(201, #"{"token":"abc","me":\#(Self.me)}"#), deviceToken: "device-7")
        _ = try await account.signIn(memberId: "m-1", pin: "4826")
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.headerFields[.sharedDevice] == "device-7")
        #expect(sent.request.headerFields[.authorization] == nil)
        #expect(sent.json["pin"] as? String == "4826")
    }

    @Test("Signing out names the session that ended, not the one that is open now")
    func signOutToken() async throws {
        let (account, transport) = account(.empty(204))
        try await account.signOut(token: "the-old-one")
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.headerFields[.authorization] == "Bearer the-old-one")
    }

    @Test("None of the new refusals signs anybody out by mistake", arguments: [
        (401, "invalid_credentials", APIFailure.account(.wrongPassword)),
        (401, "invalid_recovery_code", .account(.wrongRecoveryCode)),
        (401, "invalid_pin", .account(.wrongPin)),
        (401, "device_not_authorized", .account(.deviceNotShared)),
        (403, "identity_required", .account(.identityNeeded)),
        (403, "salon_closed", .refused(.salonClosed)),
        (403, "personal_sign_in_required", .refused(.personalNeeded)),
        (401, "unauthorized", .signedOut),
    ])
    func refusals(status: Int, code: String, expected: APIFailure) async {
        let (account, _) = account(.problem(status, code))
        #expect(await failure { try await account.confirmIdentity(.password("x")) } == expected)
    }

    @Test("Deleting the account says which try it is, and the only owner is told so")
    func deleting() async throws {
        let (account, transport) = account(.problem(409, "only_owner"))
        #expect(await failure { try await account.deleteAccount(idempotencyKey: "k-1") } == .account(.onlyOwner))
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.headerFields[HTTPField.Name("Idempotency-Key")!] == "k-1")
    }

    @Test("Any screen that hears its salon is closed lets the session know")
    func salonClosed() async {
        let requests = Requests()
        let heard = Heard()
        requests.whenSalonCloses { heard.count() }
        let (account, _) = account(.problem(403, "salon_closed"), requests: requests)
        _ = await failure { try await account.sendIdentityCode() }
        #expect(heard.times == 1)
    }

    @Test("An answer that comes after the person left is dropped")
    func lateAnswer() async throws {
        let requests = Requests()
        let transport = SlowTransport(body: Self.me) { requests.leaveBehind() }
        let account = LiveAccount(client: Backend.client(token: { "token-123" }, requests: requests, transport: transport))
        #expect(await failure { _ = try await account.me() } == .noAnswer)
        // Ending the session of somebody who left goes on without them.
        try await account.signOut(token: "the-old-one")
    }
}

private final class Heard: @unchecked Sendable {
    private let lock = NSLock()
    private var number = 0

    var times: Int { lock.withLock { number } }
    func count() { lock.withLock { number += 1 } }
}

/// Answers, but something happens on the phone first.
private struct SlowTransport: ClientTransport {
    let body: String
    let meanwhile: @Sendable () -> Void

    func send(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String
    ) async throws -> (HTTPResponse, HTTPBody?) {
        meanwhile()
        if operationID == "signOut" { return (HTTPResponse(status: .noContent), nil) }
        return (HTTPResponse(status: .ok, headerFields: [.contentType: "application/json"]), HTTPBody(self.body))
    }
}
