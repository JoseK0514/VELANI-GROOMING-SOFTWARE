#if DEBUG
import Foundation

/// Changes to review that answer from a script, by the server's own rules.
/// Tests and the debug scenes use it; a release build does not contain it.
final class ScriptedReview: ReviewAPI, @unchecked Sendable {
    enum Call: Hashable, Sendable {
        case waiting, finish
    }

    /// One review that arrived, with the try it came in.
    struct Received: Equatable, Sendable {
        let changeId: String
        let note: String?
        let attempt: Attempt
    }

    private let lock = NSLock()
    /// The newest first.
    private let changes: [FlaggedChange]
    private var reviewed: Set<String> = []
    private var got: [Received] = []
    private var failures: [Call: APIFailure] = [:]
    private var isHeld = false

    init(_ changes: [FlaggedChange] = []) {
        self.changes = changes
    }

    /// Every review that arrived, in order, whether or not it was a repeat.
    var received: [Received] { lock.withLock { got } }

    /// Somebody else reviewed it first.
    func review(_ changeId: String) {
        _ = lock.withLock { reviewed.insert(changeId) }
    }

    /// Makes every later call of this kind fail, until `succeed` undoes it.
    func fail(_ call: Call, with failure: APIFailure) {
        lock.withLock { failures[call] = failure }
    }

    func succeed(_ call: Call) {
        lock.withLock { failures[call] = nil }
    }

    /// Never answers a call again, for a picture of the wait.
    func hold() {
        lock.withLock { isHeld = true }
    }

    func waiting(_ limit: Int, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<FlaggedChange> {
        await waitIfHeld()
        return try run(.waiting) {
            // The cursor names the last change of the page before, which may have been reviewed since.
            let start = changes.firstIndex { $0.id == cursor }.map { $0 + 1 } ?? 0
            let rest = changes[start...].filter { !reviewed.contains($0.id) }
            let items = Array(rest.prefix(limit))
            return ListPage(items: items, next: rest.count > limit ? items.last?.id : nil)
        }
    }

    func finish(_ changeId: String, note: String?, of businessId: String, attempt: Attempt) async throws(APIFailure) {
        await waitIfHeld()
        try run(.finish) { () throws(APIFailure) in
            got.append(Received(changeId: changeId, note: note, attempt: attempt))
            guard changes.contains(where: { $0.id == changeId }) else { throw .notFound }
            // Whoever reviewed it first stays on the record, and a second review is no failure.
            reviewed.insert(changeId)
        }
    }

    private func waitIfHeld() async {
        guard lock.withLock({ isHeld }) else { return }
        try? await Task.sleep(for: .seconds(3600))
    }

    private func run<Value>(_ call: Call, _ answer: () throws(APIFailure) -> Value) throws(APIFailure) -> Value {
        lock.lock()
        defer { lock.unlock() }
        if let failure = failures[call] { throw failure }
        return try answer()
    }
}
#endif
