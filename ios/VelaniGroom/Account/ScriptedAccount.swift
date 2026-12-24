#if DEBUG
import Foundation

/// An account that answers from a script instead of the server. Tests and the
/// debug scenes use it; a release build does not contain it.
final class ScriptedAccount: AccountAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case sendCode, signIn, me, setName, accept, decline, createSalon, signOut
    }

    private let lock = NSLock()
    private var current: Person
    private var failures: [Call: APIFailure] = [:]
    private var made: [Call] = []
    private var drafts: [SalonDraft] = []

    init(person: Person) {
        self.current = person
    }

    var person: Person { lock.withLock { current } }
    var calls: [Call] { lock.withLock { made } }
    var sentDrafts: [SalonDraft] { lock.withLock { drafts } }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    func set(_ person: Person) {
        lock.withLock { current = person }
    }

    private func run<Value>(_ call: Call, _ change: (inout Person) -> Value) throws(APIFailure) -> Value {
        let result: Result<Value, APIFailure> = lock.withLock {
            made.append(call)
            if let failure = failures[call] { return .failure(failure) }
            return .success(change(&current))
        }
        return try result.get()
    }

    func sendCode(to email: String, language: AppLanguage) async throws(APIFailure) {
        try run(.sendCode) { _ in }
    }

    func signIn(email: String, code: String) async throws(APIFailure) -> SignedIn {
        try run(.signIn) { SignedIn(token: "scripted-token", person: $0) }
    }

    func me() async throws(APIFailure) -> Person {
        try run(.me) { $0 }
    }

    func setName(_ name: String, version: Int, idempotencyKey: String) async throws(APIFailure) -> Person {
        try run(.setName) {
            $0.name = name
            $0.version += 1
            return $0
        }
    }

    func accept(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        try run(.accept) { person in
            if let index = person.invitations.firstIndex(where: { $0.businessId == businessId }) {
                let invitation = person.invitations.remove(at: index)
                person.salons.append(Membership(
                    businessId: invitation.businessId,
                    businessName: invitation.businessName,
                    memberId: "scripted-member",
                    roles: invitation.roles
                ))
            }
            return person
        }
    }

    func decline(invitationFrom businessId: String) async throws(APIFailure) -> Person {
        try run(.decline) { person in
            person.invitations.removeAll { $0.businessId == businessId }
            return person
        }
    }

    func createSalon(_ draft: SalonDraft) async throws(APIFailure) {
        // The draft is recorded even when the answer is scripted to fail, the
        // way a real request can reach the server and lose its answer.
        lock.withLock { drafts.append(draft) }
        try run(.createSalon) { person in
            person.salons.append(Membership(
                businessId: draft.id,
                businessName: draft.name,
                memberId: draft.memberId,
                roles: Roles(owner: true)
            ))
        }
    }

    func signOut() async throws(APIFailure) {
        try run(.signOut) { _ in }
    }
}
#endif
