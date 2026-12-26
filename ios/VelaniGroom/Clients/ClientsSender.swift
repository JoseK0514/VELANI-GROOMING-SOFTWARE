import Foundation
import Observation

/// What is on its way to the server.
enum ClientsWork: Equatable, Sendable, CaseIterable {
    case addingClient, savingAnswers, addingPet
    case savingClient, savingContact, merging, signing
    case savingPet, addingAlert, removingAlert, savingPrices, savingNote
    case addingPhoto, addingDocument, reviewing
}

/// A change that did not go through.
struct ClientsTrouble: Equatable, Sendable {
    var work: ClientsWork
    var failure: APIFailure
}

enum Sent<Value> {
    /// The server confirmed it.
    case saved(Value)
    /// Not saved. The reason is in `trouble`, and the same change can be sent again.
    case notSaved
    /// Somebody else changed or removed it first.
    case overtaken
}

extension APIFailure {
    /// It may have reached the server before the answer was lost.
    var maybeSaved: Bool {
        switch self {
        case .noAnswer, .unexpected: true
        default: false
        }
    }

    /// The server answered and saved nothing. Sending the same thing later is a new try.
    var isFinal: Bool {
        switch self {
        case .invalid, .refused, .conflict, .notFound, .moved: true
        default: false
        }
    }
}

/// Sends one change at a time and remembers one that did not go through.
///
/// Sending the same change again uses the same try, so the server applies it
/// once however often it arrives. A different change is a new try.
@MainActor
@Observable
final class ClientsSender {
    var working: ClientsWork?
    var trouble: ClientsTrouble?

    @ObservationIgnored private var unsent: (step: AnyHashable, attempt: Attempt)?
    @ObservationIgnored private let session: Session
    @ObservationIgnored private let now: () -> Date

    init(session: Session, now: @escaping () -> Date) {
        self.session = session
        self.now = now
    }

    func send<Value: Sendable>(
        _ work: ClientsWork,
        _ step: some Hashable,
        _ run: (Attempt) async throws(APIFailure) -> Value
    ) async -> Sent<Value> {
        // A second tap while the first is on its way does nothing.
        guard working == nil else { return .notSaved }
        let step = AnyHashable(step)
        let attempt = unsent.flatMap { $0.step == step ? $0.attempt : nil } ?? Attempt(at: now())
        working = work
        trouble = nil
        defer { working = nil }
        do {
            let saved = try await run(attempt)
            unsent = nil
            return .saved(saved)
        } catch {
            if error == .signedOut {
                session.expire()
                return .notSaved
            }
            trouble = ClientsTrouble(work: work, failure: error)
            unsent = error.isFinal ? nil : (step, attempt)
            return error == .conflict || error == .notFound ? .overtaken : .notSaved
        }
    }

    /// Shows a change as on its way while the page it starts from is still being read.
    func wait(for work: ClientsWork, reading: Task<Void, Never>?) async {
        guard let reading, working == nil else { return }
        working = work
        await reading.value
        working = nil
    }

    /// Forgets what went wrong, when the person closes the sheet it came from.
    func dismiss() {
        trouble = nil
    }
}

/// Reads a page, and reads it again after a change. A read that was already on
/// its way may have left before the change, so the next one starts after it.
@MainActor
final class PageReader {
    private var running: Task<Void, Never>?
    /// The read that follows the last change, until it ends.
    private(set) var afterChange: Task<Void, Never>?
    private var changes = 0
    private let read: () async -> Void

    init(_ read: @escaping () async -> Void) {
        self.read = read
    }

    func load() async {
        if let running { return await running.value }
        let task = Task {
            await read()
            running = nil
        }
        running = task
        await task.value
    }

    @discardableResult
    func again() -> Task<Void, Never> {
        changes += 1
        let mine = changes
        let task = Task {
            if let running { await running.value }
            await load()
            if mine == changes { afterChange = nil }
        }
        afterChange = task
        return task
    }
}
