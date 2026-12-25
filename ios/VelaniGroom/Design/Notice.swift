import Foundation

/// What went wrong and what to do about it, already in the person's language,
/// so the same words can be shown and read aloud.
struct Notice: Equatable, Sendable {
    /// The short statement in front, such as "Not sent."
    let head: String
    let detail: String

    var spoken: String { "\(head) \(detail)" }
}
