#if DEBUG
import Foundation

/// Answers for the phone's owner from a script. Tests and the debug scenes use it.
final class ScriptedOwner: DeviceOwner, @unchecked Sendable {
    private let lock = NSLock()
    private var known: Biometry
    private var answers: [OwnerCheck]
    private var count = 0

    /// - Parameter answers: One for each question, in order. The last one goes on answering.
    init(_ biometry: Biometry = Biometry(), answers: [OwnerCheck] = [.confirmed]) {
        self.known = biometry
        self.answers = answers
    }

    /// How often the phone was asked.
    var asked: Int { lock.withLock { count } }

    func biometry() -> Biometry { lock.withLock { known } }

    func check(reason: String) async -> OwnerCheck {
        lock.withLock {
            count += 1
            return answers.count > 1 ? answers.removeFirst() : answers.first ?? .cancelled
        }
    }
}
#endif
