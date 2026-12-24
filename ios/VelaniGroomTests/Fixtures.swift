import Foundation
@testable import VelaniGroom

enum Fixture {
    static let salon = Membership(
        businessId: "b-1",
        businessName: "Salón Patitas",
        memberId: "m-1",
        roles: Roles(owner: true)
    )

    static let secondSalon = Membership(
        businessId: "b-2",
        businessName: "Peluquería Canina Luna",
        memberId: "m-2",
        roles: Roles(groomer: true)
    )

    static let invitation = Invitation(
        businessId: "b-9",
        businessName: "Salón Patitas",
        roles: Roles(groomer: true),
        inviterName: "Sonia Rosario",
        inviterEmail: "sonia@patitas.example",
        invitedAt: Date(timeIntervalSince1970: 1_800_000_000)
    )

    static func person(
        name: String = "Kiara Vega",
        salons: [Membership] = [],
        invitations: [Invitation] = []
    ) -> Person {
        Person(
            id: "p-1",
            email: "kiara@patitas.example",
            name: name,
            language: .es,
            version: 1,
            salons: salons,
            invitations: invitations
        )
    }

    /// Settings that belong to one test and nothing else.
    static func defaults() -> UserDefaults {
        UserDefaults(suiteName: "test-\(UUID().uuidString)")!
    }

    @MainActor
    static func session(
        _ account: ScriptedAccount,
        token: String? = "stored-token",
        signedIn: Bool = true
    ) -> (Session, MemoryTokenStore) {
        let tokens = MemoryTokenStore(token: token)
        let session = Session(
            account: account,
            tokens: tokens,
            defaults: defaults(),
            phase: signedIn ? .signedIn(account.person) : .signedOut
        )
        return (session, tokens)
    }
}
