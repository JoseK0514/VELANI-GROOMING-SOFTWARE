import Foundation
import HTTPTypes
import OpenAPIRuntime
import OpenAPIURLSession

/// How the app reaches the API. `Client` and every request and answer type are
/// generated from the contract at build time, so the app cannot call an
/// operation the server does not have.
enum Backend {
    /// The server this build talks to. `POMBOP_API_HOST` in `project.yml` names it for each configuration.
    static let server = Address.of("PomBopAPIHost")

    /// The three operations a person can call before they are signed in.
    static let openOperations: Set<String> = ["getHealth", "requestSignInCode", "signIn"]

    /// - Parameters:
    ///   - token: Returns the signed-in person's session token, or nil.
    ///   - transport: What sends the request. Tests pass their own.
    static func client(
        server: URL = server,
        token: @escaping @Sendable () async -> String?,
        transport: any ClientTransport = URLSessionTransport()
    ) -> Client {
        Client(
            serverURL: server,
            // The server writes times with milliseconds.
            configuration: Configuration(dateTranscoder: .iso8601WithFractionalSeconds),
            transport: transport,
            middlewares: [
                SessionTokenMiddleware(token: token),
                ExplicitNullsMiddleware(),
                RateLimitMiddleware(),
            ]
        )
    }
}

/// The addresses a build was made with. They come from its settings, through
/// `Config/Info.plist`, so no address is written in the code and a build for
/// the App Store cannot carry a test address by accident.
enum Address {
    static func of(_ key: String, in info: [String: Any]? = Bundle.main.infoDictionary) -> URL {
        guard let address = read(key, in: info) else {
            // `scripts/check_addresses.sh` stops such a build before it exists.
            fatalError("This build has no address in \(key). See project.yml.")
        }
        return address
    }

    static func read(_ key: String, in info: [String: Any]?) -> URL? {
        guard let host = info?[key] as? String, !host.isEmpty, !host.contains("/") else { return nil }
        return URL(string: "https://\(host)")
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

/// The server asked the app to slow down.
struct RateLimited: Error, Equatable {
    /// How long the server said to wait, when it said.
    let seconds: Int?
}

/// Reads how long to wait from a "too many requests" answer, which the
/// generated client would otherwise drop with the rest of the headers.
struct RateLimitMiddleware: ClientMiddleware {
    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        let (response, responseBody) = try await next(request, body, baseURL)
        if response.status.code == 429 {
            throw RateLimited(seconds: response.headerFields[.retryAfter].flatMap { Int($0) })
        }
        return (response, responseBody)
    }
}
