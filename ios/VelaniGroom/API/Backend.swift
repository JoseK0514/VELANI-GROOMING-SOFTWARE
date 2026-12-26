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

    /// What can be called before anybody is signed in.
    static let openOperations: Set<String> = [
        "getHealth", "requestSignInCode", "signIn",
        "signInWithPassword", "requestPasswordCode", "resetPassword", "signInWithRecoveryCode",
        "getSharedDevice", "signInWithPin",
    ]

    /// The token of a session that is not, or no longer, the one of this phone.
    /// A session that ends has left the phone already, so only the request that ends it carries it.
    @TaskLocal static var givenToken: String?

    /// - Parameters:
    ///   - token: Returns the signed-in person's session token, or nil.
    ///   - device: Returns what opens this phone's list of staff, when it is a shared one.
    ///   - requests: Lets go of the answers that belong to somebody who left.
    ///   - transport: What sends the request. Tests pass their own.
    static func client(
        server: URL = server,
        token: @escaping @Sendable () async -> String?,
        device: @escaping @Sendable () -> String? = { nil },
        requests: Requests = Requests(),
        transport: any ClientTransport = URLSessionTransport()
    ) -> Client {
        Client(
            serverURL: server,
            // The server writes times with milliseconds.
            configuration: Configuration(dateTranscoder: .iso8601WithFractionalSeconds),
            transport: transport,
            middlewares: [
                PersonMiddleware(requests: requests),
                SessionTokenMiddleware(token: token, device: device),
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

/// What all requests of the app have to know about whoever is using it.
///
/// A person can leave while one of their requests is on its way. Its answer
/// belongs to nobody then, and a longer task of theirs must not go on in the
/// name of the next person.
final class Requests: @unchecked Sendable {
    private let lock = NSLock()
    private var turn = 0
    private var closed: (@Sendable () -> Void)?

    /// Raised each time somebody leaves.
    var person: Int { lock.withLock { turn } }

    func leaveBehind() {
        lock.withLock { turn += 1 }
    }

    /// Says when the server answers that the salon is closed, whichever screen asked.
    func whenSalonCloses(_ listener: @escaping @Sendable () -> Void) {
        lock.withLock { closed = listener }
    }

    fileprivate func salonClosed() {
        lock.withLock { closed }?()
    }
}

struct PersonMiddleware: ClientMiddleware {
    let requests: Requests

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        let person = requests.person
        var (response, answer) = try await next(request, body, baseURL)
        // Ending the session of somebody who left is the one thing that goes on without them.
        guard requests.person == person || Backend.givenToken != nil else { throw CancellationError() }
        if response.status.code == 403, let refusal = answer {
            let data = try await Data(collecting: refusal, upTo: 1_000_000)
            answer = HTTPBody(data)
            if (try? JSONDecoder().decode(Refusal.self, from: data))?.code == "salon_closed" { requests.salonClosed() }
        }
        return (response, answer)
    }

    private struct Refusal: Decodable {
        let code: String
    }
}

/// Adds the session token to every request except the open operations, and
/// says which shared phone is asking.
struct SessionTokenMiddleware: ClientMiddleware {
    let token: @Sendable () async -> String?
    var device: @Sendable () -> String? = { nil }

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        var request = request
        if !Backend.openOperations.contains(operationID) {
            let current = await token()
            if let token = Backend.givenToken ?? current { request.headerFields[.authorization] = "Bearer \(token)" }
        }
        if let device = device() { request.headerFields[.sharedDevice] = device }
        return try await next(request, body, baseURL)
    }
}

extension HTTPField.Name {
    static let sharedDevice = HTTPField.Name("X-PomBop-Device")!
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
