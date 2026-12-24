import Foundation
import HTTPTypes
import OpenAPIRuntime
import OpenAPIURLSession

/// How the app reaches the API. `Client` and every request and answer type are
/// generated from the contract at build time, so the app cannot call an
/// operation the server does not have.
enum Backend {
    /// The staging server. Production does not exist yet.
    static let staging = URL(string: "https://api-staging.velanigroom.com")!

    /// The three operations a person can call before they are signed in.
    static let openOperations: Set<String> = ["getHealth", "requestSignInCode", "signIn"]

    /// - Parameters:
    ///   - token: Returns the signed-in person's session token, or nil.
    ///   - transport: What sends the request. Tests pass their own.
    static func client(
        server: URL = staging,
        token: @escaping @Sendable () async -> String?,
        transport: any ClientTransport = URLSessionTransport()
    ) -> Client {
        Client(
            serverURL: server,
            // The server writes times with milliseconds.
            configuration: Configuration(dateTranscoder: .iso8601WithFractionalSeconds),
            transport: transport,
            middlewares: [SessionTokenMiddleware(token: token)]
        )
    }
}

/// Adds the session token to every request except the open operations.
struct SessionTokenMiddleware: ClientMiddleware {
    let token: @Sendable () async -> String?

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        var request = request
        if !Backend.openOperations.contains(operationID), let token = await token() {
            request.headerFields[.authorization] = "Bearer \(token)"
        }
        return try await next(request, body, baseURL)
    }
}
