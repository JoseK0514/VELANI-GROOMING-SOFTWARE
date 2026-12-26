import Foundation

/// The two languages the app and the server share.
enum AppLanguage: String, Equatable, Sendable {
    case en
    case es

    /// The language the phone shows the app in.
    static var current: AppLanguage {
        Locale.preferredLanguages.first?.hasPrefix("es") == true ? .es : .en
    }
}

/// The signed-in person, as the server describes them.
struct Person: Equatable, Sendable {
    var id: String
    var email: String
    /// Empty until the person sets it or accepts an invitation.
    var name: String
    var language: AppLanguage
    /// The server raises this on every change and refuses an edit made from an older one.
    var version: Int
    /// Salons the person works in now.
    var salons: [Membership]
    /// Salons that invited this email and wait for an answer.
    var invitations: [Invitation]
    /// Salons the person owned when they closed, which can still be opened again.
    var closedSalons: [ClosedSalon] = []
    /// The sign-in the server answered to.
    var session = OpenSession()
}

struct OpenSession: Equatable, Sendable {
    var id = ""
    /// Opened with a PIN on a device the salon shares. It shows that salon and nobody's account.
    var isStaff = false
    var businessId: String?
}

struct ClosedSalon: Equatable, Sendable, Identifiable {
    var businessId: String
    var businessName: String
    /// Until then it can be opened again. After that its records are erased.
    var erasedAfter: Date

    var id: String { businessId }
}

/// What a person may do in a salon. One person can hold several roles.
struct Roles: Equatable, Sendable {
    var owner = false
    var frontDesk = false
    var groomer = false
}

struct Membership: Equatable, Sendable, Identifiable {
    var businessId: String
    var businessName: String
    var memberId: String
    var roles: Roles

    var id: String { businessId }
}

struct Invitation: Equatable, Sendable, Identifiable {
    var businessId: String
    /// The name the salon gave itself. Anyone can choose any name, so the app
    /// always shows who sent the invitation beside it.
    var businessName: String
    var roles: Roles
    var inviterName: String
    var inviterEmail: String
    var invitedAt: Date

    var id: String { businessId }
}
