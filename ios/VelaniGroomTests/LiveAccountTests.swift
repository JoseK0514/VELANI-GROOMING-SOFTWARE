import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import VelaniGroom
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Checks that the server's real answers become the right result for the person.
@Suite("Account calls")
struct LiveAccountTests {
    private static let me = #"""
    {"id":"6f1c0f8e-0000-4000-8000-000000000001","email":"kiara@patitas.example","name":"Kiara Vega","language":"es","version":3,
     "memberships":[
       {"businessId":"b-1","businessName":"Salón Patitas","memberId":"m-1","status":"active","isOwner":false,"isFrontDesk":true,"isGroomer":true},
       {"businessId":"b-2","businessName":"Otro Salón","memberId":"m-2","status":"removed","isOwner":false,"isFrontDesk":false,"isGroomer":true}],
     "invitations":[
       {"businessId":"b-9","businessName":"Peluquería Luna","memberId":"m-9","isOwner":false,"isFrontDesk":false,"isGroomer":true,
        "invitedBy":{"name":"Sonia Rosario","email":"sonia@luna.example"},"invitedAt":"2026-12-20T14:03:22.512Z"}],
     "closedSalons":[{"businessId":"b-3","businessName":"Salón Viejo","erasedAfter":"2027-01-20T14:03:22.512Z"}],
     "session":{"id":"s-1","kind":"personal","businessId":null,"trustedUntil":"2027-03-26T12:00:00.000Z"}}
    """#

    private func account(_ answer: StubTransport.Answer) -> (LiveAccount, StubTransport) {
        let transport = StubTransport(answer)
        return (LiveAccount(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    private func failure(_ run: () async throws -> Void) async -> APIFailure? {
        do {
            try await run()
            return nil
        } catch {
            return error as? APIFailure
        }
    }

    @Test("Signing in returns the token and the person, without salons they were removed from")
    func signIn() async throws {
        let (account, transport) = account(.json(201, #"{"token":"abc","me":\#(Self.me)}"#))
        let result = try await account.signIn(email: "kiara@patitas.example", code: "12345678", stays: true)

        #expect(result.token == "abc")
        #expect(result.person.name == "Kiara Vega")
        #expect(result.person.language == .es)
        #expect(result.person.version == 3)
        #expect(result.person.salons.map(\.businessId) == ["b-1"])
        #expect(result.person.salons[0].roles == Roles(owner: false, frontDesk: true, groomer: true))
        #expect(result.person.invitations.map(\.inviterEmail) == ["sonia@luna.example"])

        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/auth/sessions")
        #expect(sent.request.headerFields[.authorization] == nil)
        #expect(sent.json["email"] as? String == "kiara@patitas.example")
        #expect(sent.json["code"] as? String == "12345678")
    }

    @Test("The server's reason for refusing a code reaches the person", arguments: [
        ("invalid_code", APIFailure.wrongCode),
        ("code_attempts_exceeded", APIFailure.tooManyTries),
    ])
    func refusedCode(code: String, expected: APIFailure) async {
        let (account, _) = account(.problem(401, code))
        let result = await failure { _ = try await account.signIn(email: "k@p.example", code: "00000000", stays: true) }
        #expect(result == expected)
    }

    @Test("Too many requests carries how long the server said to wait")
    func rateLimited() async {
        let (account, _) = account(.problem(429, "rate_limited", headers: [.retryAfter: "120"]))
        let result = await failure { try await account.sendCode(to: "k@p.example", language: .es) }
        #expect(result == .wait(seconds: 120))
    }

    @Test("Asking for a code sends the email and the language")
    func sendCode() async throws {
        let (account, transport) = account(.empty(202))
        try await account.sendCode(to: "kiara@patitas.example", language: .es)
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/auth/codes")
        #expect(sent.json["language"] as? String == "es")
    }

    @Test("An email the server refuses is reported with its field")
    func refusedEmail() async {
        let (account, _) = account(.json(422, #"{"code":"validation_failed","status":422,"fields":[{"path":"email","code":"invalid"}]}"#, type: "application/problem+json"))
        let result = await failure { try await account.sendCode(to: "nope", language: .en) }
        #expect(result == .invalid(fields: ["email"]))
    }

    @Test("A token the server no longer accepts reads as signed out")
    func expiredToken() async {
        let (account, _) = account(.problem(401, "unauthorized"))
        let result = await failure { _ = try await account.me() }
        #expect(result == .signedOut)
    }

    @Test("No connection and no answer are told apart", arguments: [
        (URLError.Code.notConnectedToInternet, APIFailure.offline),
        (URLError.Code.networkConnectionLost, APIFailure.offline),
        (URLError.Code.timedOut, APIFailure.noAnswer),
        (URLError.Code.cannotFindHost, APIFailure.noAnswer),
    ])
    func transportErrors(code: URLError.Code, expected: APIFailure) async {
        let (account, _) = account(.error(URLError(code)))
        let result = await failure { _ = try await account.me() }
        #expect(result == expected)
    }

    @Test("A server error is reported with its status")
    func serverError() async {
        let (account, _) = account(.problem(503, "service_unavailable"))
        let result = await failure { _ = try await account.me() }
        #expect(result == .unexpected(status: 503))
    }

    @Test("Creating a salon sends its ids, its place count and a key that makes a retry safe")
    func createSalon() async throws {
        let (account, transport) = account(.empty(599))
        let draft = SalonDraft(
            id: "11111111-1111-4111-8111-111111111111",
            memberId: "22222222-2222-4222-8222-222222222222",
            locationId: "33333333-3333-4333-8333-333333333333",
            idempotencyKey: "44444444-4444-4444-8444-444444444444",
            name: "Salón Patitas",
            language: .es,
            timeZone: "America/Puerto_Rico",
            places: 6
        )
        let result = await failure { try await account.createSalon(draft) }
        #expect(result == .unexpected(status: 599))

        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/businesses")
        #expect(sent.request.headerFields[.authorization] == "Bearer token-123")
        #expect(sent.request.headerFields[HTTPField.Name("Idempotency-Key")!] == draft.idempotencyKey)
        #expect(sent.json["id"] as? String == draft.id)
        #expect(sent.json["name"] as? String == "Salón Patitas")
        #expect(sent.json["language"] as? String == "es")
        #expect(sent.json["memberId"] as? String == draft.memberId)
        let location = try #require(sent.json["location"] as? [String: Any])
        #expect(location["id"] as? String == draft.locationId)
        #expect(location["timeZone"] as? String == "America/Puerto_Rico")
        #expect(location["holdingPlaces"] as? Int == 6)
    }

    @Test("Accepting an invitation names the salon in the path")
    func accept() async throws {
        let (account, transport) = account(.json(200, Self.me))
        let person = try await account.accept(invitationFrom: "b-9")
        #expect(person.email == "kiara@patitas.example")
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/me/invitations/b-9/accept")
        #expect(sent.request.method == .post)
    }

    @Test("Signing out with a token that already stopped counts as signed out")
    func signOut() async throws {
        let (account, _) = account(.problem(401, "unauthorized"))
        try await account.signOut(token: "token-123")
    }
}

/// Answers every request the same way and remembers what was sent.
actor StubTransport: ClientTransport {
    enum Answer: Sendable {
        case response(Int, String?, String, [HTTPField.Name: String])
        case error(URLError)

        static func json(_ status: Int, _ body: String, type: String = "application/json") -> Answer {
            .response(status, type, body, [:])
        }

        static func problem(_ status: Int, _ code: String, headers: [HTTPField.Name: String] = [:]) -> Answer {
            .response(status, "application/problem+json", #"{"code":"\#(code)","status":\#(status)}"#, headers)
        }

        static func empty(_ status: Int) -> Answer {
            .response(status, nil, "", [:])
        }
    }

    struct Sent: @unchecked Sendable {
        let request: HTTPRequest
        let json: [String: Any]
    }

    private let answer: Answer
    private(set) var sent: [Sent] = []

    init(_ answer: Answer) {
        self.answer = answer
    }

    func send(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String
    ) async throws -> (HTTPResponse, HTTPBody?) {
        var json: [String: Any] = [:]
        if let body {
            let data = try await Data(collecting: body, upTo: 1_000_000)
            json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        }
        sent.append(Sent(request: request, json: json))

        switch answer {
        case .error(let error):
            throw error
        case .response(let status, let type, let text, let headers):
            var response = HTTPResponse(status: .init(code: status))
            if let type { response.headerFields[.contentType] = type }
            for (name, value) in headers { response.headerFields[name] = value }
            return (response, text.isEmpty ? nil : HTTPBody(text))
        }
    }
}
