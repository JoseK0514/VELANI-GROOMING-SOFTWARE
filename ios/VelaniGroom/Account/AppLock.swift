import Foundation
import LocalAuthentication
import Observation

/// How this iPhone knows its owner.
struct Biometry: Equatable, Sendable {
    enum Kind: Equatable, Sendable {
        case faceID, touchID
        /// This phone has neither.
        case none

        var name: String {
            switch self {
            case .faceID: "Face ID"
            case .touchID: "Touch ID"
            case .none: String(localized: "Passcode")
            }
        }
    }

    enum State: Equatable, Sendable {
        case ready
        case notSetUp
        /// The person did not allow it for PomBop.
        case denied
        /// Too many tries. The passcode still works, and opens it again.
        case lockedOut
    }

    var kind = Kind.faceID
    var state = State.ready
}

/// What came of asking the phone whether its owner holds it.
enum OwnerCheck: Equatable, Sendable {
    case confirmed
    case cancelled
    case failed
    /// The phone has no passcode anymore, so nothing can be checked.
    case impossible
}

/// Asks the phone who holds it. A test and the scenes answer from a script.
protocol DeviceOwner: Sendable {
    func biometry() -> Biometry
    /// Face ID or Touch ID, and then the phone's passcode.
    func check(reason: String) async -> OwnerCheck
}

struct PhoneOwner: DeviceOwner {
    func biometry() -> Biometry {
        let context = LAContext()
        var error: NSError?
        let isReady = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
        let kind: Biometry.Kind = switch context.biometryType {
        case .faceID: .faceID
        case .touchID: .touchID
        default: .none
        }
        guard !isReady else { return Biometry(kind: kind) }
        let state: Biometry.State = switch error.flatMap({ LAError.Code(rawValue: $0.code) }) {
        case .biometryLockout: .lockedOut
        case .biometryNotAvailable: .denied
        default: .notSetUp
        }
        return Biometry(kind: kind, state: state)
    }

    func check(reason: String) async -> OwnerCheck {
        do {
            return try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) ? .confirmed : .failed
        } catch let error as LAError {
            switch error.code {
            case .userCancel, .appCancel, .systemCancel, .userFallback: return .cancelled
            case .passcodeNotSet: return .impossible
            default: return .failed
            }
        } catch {
            return .failed
        }
    }
}

/// An optional lock on a person's own iPhone: Face ID, Touch ID or the
/// passcode opens PomBop again after it was left. It is about this phone alone.
/// The server knows nothing of it, and it replaces no sign-in.
@MainActor
@Observable
final class AppLock {
    /// Where the phone remembers that it is on. It leaves with the person who turned it on.
    static let key = "asksOwner"

    enum Problem: Equatable, Sendable {
        case failed
        case impossible
    }

    /// Why it could not be turned on.
    enum Refusal: Equatable, Sendable {
        case notSetUp
        case denied
        case failed
        case impossible
    }

    /// Nothing opens until the owner of the phone was recognized.
    private(set) var isLocked: Bool
    /// The app is not in front. What is on screen is covered, also in the app switcher.
    private(set) var isCovered = false
    private(set) var isChecking = false
    private(set) var problem: Problem?
    private(set) var refusal: Refusal?

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let owner: any DeviceOwner
    /// The phone was asked since the app was last left. A person who said no is not asked again and again.
    @ObservationIgnored private var hasAsked = false

    init(session: Session, owner: any DeviceOwner = PhoneOwner()) {
        self.session = session
        self.owner = owner
        self.isLocked = session.hasLock
    }

    var biometry: Biometry { owner.biometry() }

    /// Never on a phone the staff share, where a PIN does this work.
    var isOffered: Bool {
        guard let person = session.person else { return false }
        return !session.isShared && !person.session.isStaff && biometry.kind != .none
    }

    var isOn: Bool { session.hasLock }

    var isShut: Bool { isLocked && isOn }

    /// What stands over the app. A shared phone hides the clients in the app switcher too.
    var showsCover: Bool { isShut || (isCovered && (isOn || session.isShared)) }

    // MARK: On and off

    /// Turning it on takes one check that worked, so nobody locks themselves out by accident.
    func turn(_ on: Bool) async {
        refusal = nil
        guard on else { return session.setLock(false) }
        guard isOffered, !isChecking else { return }
        switch biometry.state {
        case .notSetUp: refusal = .notSetUp
        case .denied: refusal = .denied
        // The passcode opens a locked out Face ID again, and the check below asks for it.
        case .ready, .lockedOut:
            switch await ask(String(localized: "Turn on the lock for PomBop")) {
            case .confirmed:
                isLocked = false
                session.setLock(true)
            case .cancelled: break
            case .failed: refusal = .failed
            case .impossible: refusal = .impossible
            }
        }
    }

    func forgetRefusal() {
        refusal = nil
    }

    // MARK: Leaving and coming back

    /// Something came in front: the app switcher, a call, or the phone's own question.
    func cover() {
        isCovered = true
    }

    /// The app is out of sight.
    func left() {
        isCovered = true
        guard isOn, !isChecking else { return }
        isLocked = true
        problem = nil
        hasAsked = false
    }

    /// The app is in front again.
    func returned() async {
        isCovered = false
        guard isShut, !hasAsked else { return }
        await unlock()
    }

    func unlock() async {
        guard isShut, !isChecking else { return }
        hasAsked = true
        problem = nil
        switch await ask(String(localized: "Open PomBop")) {
        case .confirmed: isLocked = false
        case .cancelled: break
        case .failed: problem = .failed
        case .impossible: problem = .impossible
        }
    }

    private func ask(_ reason: String) async -> OwnerCheck {
        isChecking = true
        defer { isChecking = false }
        return await owner.check(reason: reason)
    }
}
