import Foundation
import Testing
@testable import VelaniGroom

/// The server this run started, its mail and its database.
enum Server {
    static let address = URL(string: ProcessInfo.processInfo.environment["API_ORIGIN"] ?? "http://localhost:3200")!

    /// Whether the server still answers to a session.
    static func accepts(_ token: String?) async throws -> Bool {
        let client = Backend.client(server: address, token: { token })
        do {
            _ = try await LiveAccount(client: client).me()
            return true
        } catch {
            guard error == .signedOut else { throw error }
            return false
        }
    }

    /// Whether anything answers at an address. Nobody is signed in there.
    static func answers(at address: URL) async throws {
        let client = Backend.client(server: address, token: { nil })
        do { _ = try await LiveAccount(client: client).me() } catch { if error != .signedOut { throw error } }
    }

    /// Makes every proof an hour old, as if the people had been signed in for a while.
    static func ageProofs() throws {
        try sql("UPDATE sign_in.session SET \"confirmedAt\" = now() - interval '1 hour'")
    }

    /// The whole run comes from one address, which the server counts as one attacker.
    static func forgetCounts() throws {
        try sql("DELETE FROM sign_in.throttle")
    }

    private static func sql(_ command: String) throws {
        let database = try #require(ProcessInfo.processInfo.environment["E2E_DATABASE_URL"])
        let done = try run("psql", database, "-q", "-v", "ON_ERROR_STOP=1", "-c", command)
        done.waitUntilExit()
        try #require(done.terminationStatus == 0)
    }

    static func run(_ command: String...) throws -> Process {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        process.arguments = command
        try process.run()
        return process
    }
}

/// The letters the server wrote. None left this machine.
@MainActor
enum Mail {
    private struct Letter: Decodable {
        let to: String
        let subject: String
    }

    private static var used: Set<String> = []

    static func subjects(to email: String) -> [String] {
        let path = (ProcessInfo.processInfo.environment["CAPTURE_FILE"] ?? "") + ".all"
        let lines = (try? String(contentsOfFile: path, encoding: .utf8))?.split(separator: "\n") ?? []
        return lines.compactMap { try? JSONDecoder().decode(Letter.self, from: Data($0.utf8)) }
            .filter { $0.to == email }.map(\.subject)
    }

    /// The newest code sent to somebody that nobody typed yet. The server writes it after it answers.
    static func code(for email: String) async throws -> String {
        for _ in 0..<100 {
            let codes = subjects(to: email).compactMap { $0.split(separator: " ").first { $0.count == 8 && $0.allSatisfy(\.isNumber) } }
            if let last = codes.last, case let code = String(last), used.insert("\(email) \(code)").inserted { return code }
            try await Task.sleep(for: .milliseconds(100))
        }
        Issue.record("No code came to \(email)")
        throw CancellationError()
    }
}

/// One iPhone, put together as the app puts it together. Only the Keychain is in memory.
@MainActor
final class Phone {
    let session: Session
    let tokens: MemoryTokenStore
    private let name: String
    private let server: URL
    private let leaving: MemoryTokenStore
    private let device: MemoryTokenStore
    private let defaults: UserDefaults

    init(
        _ name: String = "iPhone de Sonia",
        server: URL = Server.address,
        tokens: MemoryTokenStore = MemoryTokenStore(),
        leaving: MemoryTokenStore = MemoryTokenStore(),
        device: MemoryTokenStore = MemoryTokenStore(),
        defaults: UserDefaults = UserDefaults(suiteName: UUID().uuidString)!
    ) {
        self.name = name
        self.server = server
        self.tokens = tokens
        self.leaving = leaving
        self.device = device
        self.defaults = defaults
        session = .live(
            server: server,
            on: ThisDevice(name: name),
            tokens: tokens,
            leaving: leaving,
            device: device,
            lock: MemoryTokenStore(),
            defaults: defaults
        )
    }

    /// The app closed and opened again.
    func reopened() async -> Phone {
        let again = Phone(name, server: server, tokens: tokens, leaving: leaving, device: device, defaults: defaults)
        await again.session.start()
        return again
    }

    var owes: Bool { leaving.read() != nil }

    @discardableResult
    func signIn(_ email: String, password: String, stays: Bool = true) async -> SignInModel {
        let model = SignInModel(session: session, email: email, password: password, stays: stays)
        await model.signInWithPassword()
        return model
    }

    @discardableResult
    func signInWithCode(_ email: String, stays: Bool = true) async throws -> SignInModel {
        let model = SignInModel(session: session, email: email, stays: stays)
        await model.sendCode()
        #expect(model.step == .code)
        model.type(code: try await Mail.code(for: email))
        await model.signIn()
        return model
    }

    func setPassword(_ password: String) async {
        let account = AccountModel(session: session)
        account.type(password: password)
        #expect(await account.savePassword())
    }

    var salon: Membership {
        get throws { try #require(session.person?.salons.first) }
    }
}

/// Somebody made up, new in each test.
func someone(_ name: String = "sonia") -> String {
    "\(name)-\(UUID().uuidString.prefix(8).lowercased())@example.test"
}

let firstPassword = "tres perros azules"
let secondPassword = "cinco gatos verdes"

/// An owner on their own phone, with a salon and a password.
@MainActor
func owner(_ email: String = someone()) async throws -> (phone: Phone, email: String) {
    let phone = Phone()
    try await phone.signInWithCode(email)
    #expect(phone.session.place == .noSalon)
    let salon = CreateSalonModel(session: phone.session, timeZone: "America/Puerto_Rico")
    salon.yourName = "Sonia Rosario"
    salon.salonName = "Salón Patitas"
    await salon.create()
    #expect(salon.problem == nil)
    #expect(phone.session.place == .arrival(.offerPassword))
    await phone.setPassword(firstPassword)
    phone.session.arrived()
    #expect(phone.session.place == .salon(try phone.salon))
    return (phone, email)
}

/// A groomer whom the owner invited, on their own phone.
@MainActor
func invited(_ name: String = "Luis Vega", by owner: Phone) async throws -> (phone: Phone, email: String) {
    let email = someone("luis")
    let setup = SetupModel(session: owner.session, salon: try owner.salon)
    await setup.load()
    let book = try #require(setup.book)
    var draft = InviteDraft(at: try #require(book.locations.first), newId: freshId)
    draft.name = name
    draft.email = email
    #expect(await setup.save(draft.plan(book), as: .invite, about: name) == .saved)
    let phone = Phone("iPhone de Luis")
    try await phone.signInWithCode(email)
    return (phone, email)
}

/// The same, once they accepted.
@MainActor
func groomer(of owner: Phone) async throws -> (phone: Phone, email: String) {
    let (phone, email) = try await invited(by: owner)
    guard case .invitation(let invitation)? = phone.session.place else { throw Missing.invitation }
    await InvitationModel(session: phone.session).accept(invitation)
    #expect(phone.session.person?.salons.count == 1)
    phone.session.arrived()
    return (phone, email)
}

enum Missing: Error { case invitation, names }

/// Answers "Confirm it is you" when it opens over a change.
@MainActor
func confirm(_ gate: IdentityGate, password: String) async throws {
    try await waits { gate.isOpen }
    #expect(gate.way == .password)
    gate.type(password: password)
    await gate.act()
}

@MainActor
func waits(_ what: @MainActor () -> Bool) async throws {
    for _ in 0..<500 where !what() { try await Task.sleep(for: .milliseconds(20)) }
    try #require(what())
}
