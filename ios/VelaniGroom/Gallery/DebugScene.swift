#if DEBUG
import SwiftUI

/// One screen in one state, opened with the launch argument `-scene <name>`.
/// The pictures a build takes come from these, so every state can be looked
/// at without a server.
enum DebugScene: String, CaseIterable {
    case signInEmail
    case signInCode
    case signInWrongCode
    case signInChecking
    case signInOffline
    case invitation
    case noSalon
    case createSalon
    case salonPicker
    case home
    case starting
    case unreachable

    static var requested: DebugScene? {
        UserDefaults.standard.string(forKey: "scene").flatMap(DebugScene.init(rawValue:))
    }

    @MainActor @ViewBuilder var view: some View {
        switch self {
        case .signInEmail:
            SignInView(model: SignInModel(session: Self.session(), email: "kiara@salonpatitas.example"))
        case .signInCode:
            SignInView(model: SignInModel(session: Self.session(), email: "kiara@salonpatitas.example", code: "4827", step: .code))
        case .signInWrongCode:
            SignInView(model: SignInModel(
                session: Self.session(),
                email: "kiara@salonpatitas.example",
                step: .code,
                problem: .wrongCode,
                failed: .checkingCode
            ))
        case .signInChecking:
            SignInView(model: SignInModel(
                session: Self.session(),
                email: "kiara@salonpatitas.example",
                code: "48271930",
                step: .code,
                work: .checkingCode
            ))
        case .signInOffline:
            SignInView(model: SignInModel(
                session: Self.session(),
                email: "kiara@salonpatitas.example",
                problem: .offline,
                failed: .sendingCode
            ))
        case .invitation:
            SessionView(session: Self.session(Self.person(invitations: [Self.sampleInvitation])))
        case .noSalon:
            SessionView(session: Self.session(Self.person()))
        case .createSalon:
            NavigationStack {
                CreateSalonView(session: Self.session(Self.person(name: "")))
            }
        case .salonPicker:
            SessionView(session: Self.session(Self.person(salons: [Self.sampleSalon, Self.secondSalon])))
        case .home:
            SessionView(session: Self.session(Self.person(salons: [Self.sampleSalon])))
        case .starting:
            StartingView()
        case .unreachable:
            UnreachableView(session: Self.session(), failure: .offline)
        }
    }

    private static let sampleSalon = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: "scene-member",
        roles: Roles(frontDesk: true, groomer: true)
    )

    private static let secondSalon = Membership(
        businessId: "scene-salon-2",
        businessName: "Peluquería Canina Luna",
        memberId: "scene-member-2",
        roles: Roles(groomer: true)
    )

    private static let sampleInvitation = Invitation(
        businessId: "scene-invitation",
        businessName: "Salón Patitas",
        roles: Roles(groomer: true),
        inviterName: "Sonia Rosario",
        inviterEmail: "sonia@salonpatitas.example",
        invitedAt: .now
    )

    private static func person(
        name: String = "Kiara Vega",
        salons: [Membership] = [],
        invitations: [Invitation] = []
    ) -> Person {
        Person(
            id: "scene-person",
            email: "kiara@salonpatitas.example",
            name: name,
            language: .current,
            version: 1,
            salons: salons,
            invitations: invitations
        )
    }

    /// A session that never touches the server or the Keychain.
    @MainActor
    private static func session(_ person: Person? = nil) -> Session {
        Session(
            account: ScriptedAccount(person: person ?? Self.person()),
            tokens: MemoryTokenStore(token: person == nil ? nil : "scene-token"),
            defaults: UserDefaults(suiteName: "scenes") ?? .standard,
            phase: person.map { .signedIn($0) } ?? .signedOut
        )
    }
}
#endif
