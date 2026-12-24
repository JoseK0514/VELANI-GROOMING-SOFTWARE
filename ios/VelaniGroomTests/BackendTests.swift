import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import VelaniGroom

struct BackendTests {
    @Test func aSignedInRequestCarriesTheToken() async throws {
        let transport = RecordingTransport(status: .unauthorized, type: "application/problem+json", body: #"{"code":"unauthorized","status":401}"#)
        let client = Backend.client(token: { "token-123" }, transport: transport)

        let answer = try await client.getMe()

        let sent = try #require(await transport.requests.last)
        #expect(sent.headerFields[.authorization] == "Bearer token-123")
        #expect(sent.path == "/api/v1/me")
        guard case .unauthorized = answer else {
            Issue.record("a 401 should arrive as the contract's unauthorized answer")
            return
        }
    }

    @Test func anOpenOperationNeverCarriesTheToken() async throws {
        let transport = RecordingTransport(status: .ok, type: "application/json", body: #"{"status":"ok"}"#)
        let client = Backend.client(token: { "token-123" }, transport: transport)

        let answer = try await client.getHealth()

        let sent = try #require(await transport.requests.last)
        #expect(sent.headerFields[.authorization] == nil)
        #expect(try answer.ok.body.json.status == .ok)
    }

    @Test func nothingIsAddedWhenNobodyIsSignedIn() async throws {
        let transport = RecordingTransport(status: .unauthorized, type: "application/problem+json", body: #"{"code":"unauthorized","status":401}"#)
        let client = Backend.client(token: { nil }, transport: transport)

        _ = try await client.getMe()

        let sent = try #require(await transport.requests.last)
        #expect(sent.headerFields[.authorization] == nil)
    }
}

/// Answers every request with one fixed response and keeps what was sent.
private actor RecordingTransport: ClientTransport {
    private(set) var requests: [HTTPRequest] = []
    private let status: HTTPResponse.Status
    private let type: String
    private let body: String

    init(status: HTTPResponse.Status, type: String, body: String) {
        self.status = status
        self.type = type
        self.body = body
    }

    func send(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String
    ) async throws -> (HTTPResponse, HTTPBody?) {
        requests.append(request)
        return (HTTPResponse(status: status, headerFields: [.contentType: type]), HTTPBody(self.body))
    }
}
