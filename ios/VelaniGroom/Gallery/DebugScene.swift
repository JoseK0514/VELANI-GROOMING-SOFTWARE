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
    case starting
    case unreachable
    case today
    case todayGroomer
    case todayStale
    case todayLate
    case todayEmpty
    case todayReading
    case todayUnread
    case attentionList
    case visit
    case visitUnread
    case visitReady
    case calendar
    case more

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
        case .starting:
            StartingView()
        case .unreachable:
            UnreachableView(session: Self.session(), failure: .offline)
        case .today:
            Self.tabs(salon: SampleDay.salon())
        case .todayGroomer:
            Self.tabs(as: Self.groomerOnly, salon: SampleDay.salon(day: SampleDay.ownDay))
        case .todayStale:
            Self.tabs(salon: SampleDay.salon(day: SampleDay.fullDay, failing: .day), loaded: SampleDay.fullDay)
        case .todayLate:
            Self.tabs(salon: SampleDay.salon(day: SampleDay.lateDay))
        case .todayEmpty:
            Self.tabs(salon: SampleDay.salon(day: SampleDay.emptyDay))
        case .todayReading:
            Self.tabs(salon: SlowSalon())
        case .todayUnread:
            Self.tabs(salon: SampleDay.salon(failing: .locations))
        case .attentionList:
            let session = Self.session(Self.person(salons: [Self.sampleSalon]), salon: SampleDay.salon())
            NavigationStack {
                AttentionListView(
                    model: TodayModel(
                        session: session,
                        salon: Self.sampleSalon,
                        location: SampleDay.location,
                        day: SampleDay.busyDay
                    ),
                    kind: .notConfirmed
                )
            }
        case .visit:
            Self.visitScreen(salon: SampleDay.salon())
        case .visitUnread:
            Self.visitScreen(salon: SampleDay.salon(failing: .visit))
        case .visitReady:
            Self.visitScreen(SampleDay.bella, salon: SampleDay.salon())
        case .calendar:
            Self.tabs(salon: SampleDay.salon(), start: .calendar)
        case .more:
            Self.tabs(salon: SampleDay.salon(), start: .more)
        }
    }

    /// The four tabs over a scripted salon.
    @MainActor
    private static func tabs(
        as membership: Membership = sampleSalon,
        salon: any SalonAPI,
        start: MainTabs.Place = .today,
        loaded: SalonDay? = nil
    ) -> some View {
        let session = Self.session(Self.person(salons: [membership, secondSalon]), salon: salon)
        // A list that was read a few minutes ago, for the scene where the reload fails.
        let model = loaded.map {
            TodayModel(
                session: session,
                salon: membership,
                location: SampleDay.location,
                day: $0,
                loadedAt: Date.now.addingTimeInterval(-240)
            )
        }
        return MainTabs(session: session, salon: membership, start: start, today: model)
    }

    /// One visit, opened the way a tap on its row opens it.
    @MainActor
    private static func visitScreen(_ visit: DayVisit = SampleDay.max, salon: any SalonAPI) -> some View {
        let session = Self.session(Self.person(salons: [sampleSalon]), salon: salon)
        return NavigationStack {
            VisitView(
                model: VisitModel(session: session, salon: sampleSalon, visitId: visit.id, known: visit),
                zone: SampleDay.location.timeZone,
                staff: SampleDay.staff
            )
        }
    }

    private static let groomerOnly = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: "scene-kiara",
        roles: Roles(groomer: true)
    )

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
    private static func session(_ person: Person? = nil, salon: any SalonAPI = NoSalon()) -> Session {
        Session(
            account: ScriptedAccount(person: person ?? Self.person()),
            salon: salon,
            tokens: MemoryTokenStore(token: person == nil ? nil : "scene-token"),
            defaults: UserDefaults(suiteName: "scenes") ?? .standard,
            phase: person.map { .signedIn($0) } ?? .signedOut
        )
    }
}
#endif
