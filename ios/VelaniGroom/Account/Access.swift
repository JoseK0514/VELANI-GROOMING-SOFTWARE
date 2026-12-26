import Foundation

/// How a person gets in, the devices they are signed in on, the devices staff
/// share, and leaving.

/// What the person set up to get in.
struct Security: Equatable, Sendable {
    var hasPassword: Bool
    /// When the emergency code that works now was made. Nil when there is none, or it was used.
    var recoveryCodeAt: Date?
}

enum DeviceKind: String, Equatable, Sendable {
    case iphone
    case ipad
    case browser
}

/// What this phone says it is, so the person recognizes it in the list.
struct ThisDevice: Equatable, Sendable {
    var kind = DeviceKind.iphone
    var name = "iPhone"
}

/// A place where the person is signed in now.
struct SignedInDevice: Equatable, Sendable, Identifiable {
    var id: String
    var kind: DeviceKind
    var name: String
    var signedInAt: Date
    /// Accurate to the hour.
    var lastUsedAt: Date
    /// Until when a device the person chose to stay signed in on may do so.
    var staysUntil: Date?
    var isCurrent: Bool
    /// Opened with the person's PIN on a device the salon shares.
    var isShared: Bool
}

/// A device the staff of a salon share with a PIN.
struct SharedDevice: Equatable, Sendable, Identifiable {
    var id: String
    var name: String
    var authorizedBy: String
    var authorizedAt: Date
    var lastUsedAt: Date?
}

struct StaffName: Equatable, Sendable, Identifiable {
    var memberId: String
    var name: String
    var hasPin: Bool
    /// After five wrong PINs in a row.
    var lockedUntil: Date?

    var id: String { memberId }
}

/// What a shared device shows before anybody enters a PIN.
struct SharedPlace: Equatable, Sendable {
    var businessId: String
    var businessName: String
    var staff: [StaffName]
}

/// What deleting the account means for one salon.
struct DeletionSalon: Equatable, Sendable, Identifiable {
    var businessId: String
    var businessName: String
    var isOwner: Bool
    var isOnlyOwner: Bool
    var otherMembers: Int
    var openAppointments: Int
    /// "2026-12-28" on the salon's calendar.
    var nextDay: String?

    var id: String { businessId }
}

/// What closing a salon would end.
struct ClosurePreview: Equatable, Sendable {
    var openAppointments: Int
    var nextDay: String?
    /// What clients still owe for past visits.
    var owedCents: Int
    var clients: Int
    var pets: Int
    var otherMembers: Int
}

struct NewRecoveryCode: Equatable, Sendable {
    var code: String
    var at: Date
}

/// What proves it is still the same person.
enum IdentityProof: Equatable, Sendable {
    case password(String)
    case code(String)
}

/// The part of the API that is about the person's own access, in the app's own types.
protocol AccessAPI: Sendable {
    func security() async throws(APIFailure) -> Security
    func sendIdentityCode() async throws(APIFailure)
    func confirmIdentity(_ proof: IdentityProof) async throws(APIFailure)
    func setPassword(_ password: String) async throws(APIFailure) -> Security
    /// The server shows a code once. If the answer is lost, make another.
    func createRecoveryCode() async throws(APIFailure) -> NewRecoveryCode

    func devices() async throws(APIFailure) -> [SignedInDevice]
    func signOutDevice(_ id: String) async throws(APIFailure)
    /// Answers with how many sessions ended.
    func signOutOthers() async throws(APIFailure) -> Int

    func sharedDevices(of businessId: String) async throws(APIFailure) -> [SharedDevice]
    /// Answers with what opens the list of names here. Sharing with the same id again is safe after a lost answer.
    func shareThisDevice(with businessId: String, id: String, name: String) async throws(APIFailure) -> String
    func removeSharedDevice(_ id: String, of businessId: String) async throws(APIFailure)
    /// Whose PIN opens this phone.
    func sharedPlace() async throws(APIFailure) -> SharedPlace
    func hasPin(at businessId: String) async throws(APIFailure) -> Bool
    func setPin(_ pin: String, at businessId: String) async throws(APIFailure)

    func deletionPreview() async throws(APIFailure) -> [DeletionSalon]
    func closurePreview(of businessId: String) async throws(APIFailure) -> ClosurePreview
    /// Answers with the day the salon's records are erased.
    func closeSalon(_ businessId: String, name: String, idempotencyKey: String) async throws(APIFailure) -> Date
    func deleteAccount(idempotencyKey: String) async throws(APIFailure)
}
