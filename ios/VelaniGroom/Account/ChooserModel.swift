import Foundation
import Observation

/// On a shared phone: the names, and then the PIN of whoever was tapped.
@MainActor
@Observable
final class ChooserModel {
    enum Problem: Equatable, Sendable {
        case offline
        case noAnswer
        /// Five wrong tries in a row lock the person for 15 minutes.
        case wrongPin
        case locked(until: Date?)

        var isLock: Bool {
            if case .locked = self { true } else { false }
        }
    }

    private(set) var chosen: StaffName?
    private(set) var pin: String
    private(set) var isChecking: Bool
    private(set) var problem: Problem?
    /// Counts the times the PIN was emptied for another try.
    private(set) var cleared = 0

    @ObservationIgnored private let session: Session
    @ObservationIgnored let now: () -> Date

    init(
        session: Session,
        now: @escaping () -> Date = Date.init,
        chosen: StaffName? = nil,
        pin: String = "",
        isChecking: Bool = false,
        problem: Problem? = nil
    ) {
        self.session = session
        self.now = now
        self.chosen = chosen
        self.pin = pin
        self.isChecking = isChecking
        self.problem = problem
    }

    func isLocked(_ person: StaffName) -> Bool {
        person.lockedUntil.map { $0 > now() } ?? false
    }

    func choose(_ person: StaffName) {
        chosen = person
        pin = ""
        problem = isLocked(person) ? .locked(until: person.lockedUntil) : nil
    }

    /// Back to the names. They are read again, because a lock may have ended or somebody may have made a PIN.
    func back() async {
        guard !isChecking else { return }
        chosen = nil
        pin = ""
        problem = nil
        await session.readNames()
    }

    var canType: Bool { !isChecking && problem?.isLock != true }

    /// The fourth digit sends the PIN.
    func type(_ digit: Int) async {
        guard canType, pin.count < PIN.length else { return }
        pin += String(digit)
        problem = nil
        if pin.count == PIN.length { await enter() }
    }

    func erase() {
        guard canType, !pin.isEmpty else { return }
        pin.removeLast()
    }

    private func enter() async {
        guard let chosen else { return }
        isChecking = true
        defer { isChecking = false }
        do {
            let result = try await session.account.signIn(memberId: chosen.memberId, pin: pin)
            pin = ""
            session.signedIn(result)
        } catch {
            pin = ""
            cleared += 1
            if error == .account(.deviceNotShared) { return await session.readNames() }
            problem = problem(from: error)
        }
    }

    private func problem(from failure: APIFailure) -> Problem {
        switch failure {
        case .account: .wrongPin
        case .offline: .offline
        case .wait(let seconds): .locked(until: seconds.map { now().addingTimeInterval(TimeInterval($0)) })
        default: .noAnswer
        }
    }

    /// Somebody without a PIN, or who forgot theirs, signs in with their own email and makes one.
    func makePin() {
        session.openSignIn(toMakePin: true)
    }
}
