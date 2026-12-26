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
    case startingSlow
    case unreachable
    case today
    case todayGroomer
    case todayStale
    case todayLate
    case todayEmpty
    case todayAllGone
    case todayReading
    case todayUnread
    case todayTwoLunas
    case todayNotOnToday
    case attentionList
    case attentionGroomerLeft
    case visit
    case visitUnread
    case visitReady
    case visitArriving
    case visitCheckingIn
    case visitCheckedIn
    case visitCheckedInLong
    case visitSavingReady
    case visitSavedReady
    case visitNotSaved
    case visitOvertaken
    case visitPrice
    case visitStart
    case visitUndo
    case visitOwnerStart
    case visitGrooming
    case visitReadySheet
    case calendar
    case more

    static var requested: DebugScene? {
        UserDefaults.standard.string(forKey: "scene").flatMap(DebugScene.init(rawValue:))
    }

    @MainActor @ViewBuilder var view: some View {
        switch self {
        case .signInEmail:
            Self.signIn(SignInModel(session: Self.session(), email: "kiara@salonpatitas.example"))
        case .signInCode:
            Self.signIn(SignInModel(session: Self.session(), email: "kiara@salonpatitas.example", code: "4827", step: .code))
        case .signInWrongCode:
            Self.signIn(SignInModel(
                session: Self.session(),
                email: "kiara@salonpatitas.example",
                step: .code,
                problem: .wrongCode,
                failed: .checkingCode
            ))
        case .signInChecking:
            Self.signIn(SignInModel(
                session: Self.session(),
                email: "kiara@salonpatitas.example",
                code: "48271930",
                step: .code,
                work: .checkingCode
            ))
        case .signInOffline:
            Self.signIn(SignInModel(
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
        case .startingSlow:
            StartingView(takesLong: true)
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
        case .todayAllGone:
            Self.tabs(salon: SampleDay.salon(day: SampleDay.allGone))
        case .todayReading:
            Self.tabs(salon: SlowSalon())
        case .todayUnread:
            Self.tabs(salon: SampleDay.salon(failing: .locations))
        case .todayTwoLunas:
            Self.tabs(salon: SampleDay.salon(day: SampleDay.twoLunas), loaded: SampleDay.twoLunas, search: "luna")
        case .todayNotOnToday:
            Self.tabs(salon: SampleDay.salon(), loaded: SampleDay.busyDay, search: "Canela")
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
                    kind: .notConfirmed,
                    faces: PetFaces(clients: SampleDay.clients(), businessId: Self.sampleSalon.businessId)
                )
            }
        case .attentionGroomerLeft:
            let session = Self.session(Self.person(salons: [Self.sampleSalon]), salon: SampleDay.salon())
            NavigationStack {
                AttentionListView(
                    model: TodayModel(
                        session: session,
                        salon: Self.sampleSalon,
                        location: SampleDay.location,
                        day: SampleDay.groomerLeft
                    ),
                    kind: .groomerLeft,
                    faces: PetFaces(clients: SampleDay.clients(), businessId: Self.sampleSalon.businessId)
                )
            }
        case .visit:
            Self.visitScreen(salon: SampleDay.salon())
        case .visitUnread:
            Self.visitScreen(salon: SampleDay.salon(failing: .visit))
        case .visitReady:
            Self.visitScreen(SampleDay.bella, salon: SampleDay.salon())
        case .visitArriving:
            Self.visitScreen(SampleDay.coco, salon: SampleDay.salon())
        case .visitCheckingIn:
            Self.visitScreen(SampleDay.coco, salon: SampleDay.salon(), working: .checkingIn)
        case .visitCheckedIn:
            Self.visitScreen(SampleDay.luna, salon: SampleDay.salon(), done: .checkingIn)
        case .visitCheckedInLong:
            Self.visitScreen(
                SampleDay.longInFull.visit,
                salon: SampleDay.salon(max: SampleDay.longInFull),
                detail: SampleDay.longInFull,
                done: .checkingIn
            )
        case .visitSavingReady:
            Self.visitScreen(SampleDay.toby, salon: SampleDay.salon(), detail: SampleDay.tobyInFull, working: .markingReady, opening: .ready)
        case .visitSavedReady:
            Self.visitScreen(SampleDay.bella, salon: SampleDay.salon(), detail: SampleDay.bellaInFull, done: .markingReady, opening: .ready)
        case .visitNotSaved:
            Self.visitScreen(
                SampleDay.coco,
                salon: SampleDay.salon(),
                trouble: VisitModel.Trouble(work: .checkingIn, failure: .wait(seconds: nil))
            )
        case .visitOvertaken:
            Self.visitScreen(
                SampleDay.toby,
                salon: SampleDay.salon(),
                trouble: VisitModel.Trouble(
                    work: .checkingIn,
                    failure: .moved(StatusConflict(status: .inProgress, byName: "Sonia Rosario", at: SampleDay.at(8, 35)))
                )
            )
        case .visitPrice:
            Self.visitScreen(salon: SampleDay.salon(), detail: SampleDay.maxInFull, opening: .price)
        case .visitStart:
            Self.visitScreen(SampleDay.luna, salon: SampleDay.salon())
        case .visitUndo:
            Self.visitScreen(SampleDay.luna, salon: SampleDay.salon(), detail: SampleDay.lunaInFull, opening: .undoCheckIn)
        case .visitOwnerStart:
            Self.visitScreen(
                as: Self.ownerSalon,
                salon: SampleDay.salon(max: SampleDay.maxAccepted),
                detail: SampleDay.maxAccepted,
                opening: .startAnyway
            )
        case .visitGrooming:
            Self.visitScreen(SampleDay.toby, salon: SampleDay.salon())
        case .visitReadySheet:
            Self.visitScreen(SampleDay.toby, salon: SampleDay.salon(), detail: SampleDay.tobyInFull, opening: .ready)
        case .calendar:
            Self.tabs(salon: SampleDay.salon(), desk: BookingScenes.desk(), start: .calendar)
        case .more:
            Self.tabs(salon: SampleDay.salon(), start: .more)
        }
    }

    /// The four tabs over a scripted salon.
    @MainActor
    static func tabs(
        as membership: Membership = sampleSalon,
        salon: any SalonAPI,
        desk: Desk = Desk(clients: SampleDay.clients()),
        start: MainTabs.Place = .today,
        loaded: SalonDay? = nil,
        search: String = ""
    ) -> some View {
        let session = Self.session(Self.person(salons: [membership, secondSalon]), salon: salon, desk: desk)
        // A list that was read a few minutes ago, for a reload that fails or a search already typed.
        let model = loaded.map {
            TodayModel(
                session: session,
                salon: membership,
                location: SampleDay.location,
                day: $0,
                loadedAt: Date.now.addingTimeInterval(-240),
                search: search
            )
        }
        return MainTabs(session: session, salon: membership, start: start, today: model)
    }

    /// One visit, opened the way a tap on its row opens it.
    @MainActor
    static func visitScreen(
        _ visit: DayVisit = SampleDay.max,
        as membership: Membership = sampleSalon,
        salon: any SalonAPI,
        desk: Desk = Desk(clients: SampleDay.clients()),
        detail: VisitDetail? = nil,
        working: VisitModel.Work? = nil,
        done: VisitModel.Work? = nil,
        trouble: VisitModel.Trouble? = nil,
        payments: PaymentsModel.Start = PaymentsModel.Start(),
        opening sheet: VisitSheet? = nil
    ) -> some View {
        let session = Self.session(Self.person(salons: [membership]), salon: salon, desk: desk)
        return NavigationStack {
            VisitView(
                model: VisitModel(
                    session: session,
                    salon: membership,
                    visitId: detail?.visit.id ?? visit.id,
                    known: visit,
                    detail: detail,
                    working: working,
                    done: done,
                    trouble: trouble,
                    payments: payments
                ),
                zone: SampleDay.location.timeZone,
                staff: SampleDay.staff,
                onOpen: { _ in },
                opening: sheet,
                settles: false
            )
        }
    }

    static let ownerSalon = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: "scene-sonia",
        roles: Roles(owner: true, groomer: true)
    )

    static let groomerOnly = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: "scene-kiara",
        roles: Roles(groomer: true)
    )

    static let sampleSalon = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: "scene-member",
        roles: Roles(frontDesk: true, groomer: true)
    )

    static let secondSalon = Membership(
        businessId: "scene-salon-2",
        businessName: "Peluquería Canina Luna",
        memberId: "scene-member-2",
        roles: Roles(groomer: true)
    )

    static let sampleInvitation = Invitation(
        businessId: "scene-invitation",
        businessName: "Salón Patitas",
        roles: Roles(groomer: true),
        inviterName: "Sonia Rosario",
        inviterEmail: "sonia@salonpatitas.example",
        invitedAt: .now
    )

    static func person(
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

    @MainActor
    private static func signIn(_ model: SignInModel) -> SignInView {
        SignInView(session: session(), model: model)
    }

    /// A session that never touches the server or the Keychain.
    @MainActor
    static func session(_ person: Person? = nil, salon: any SalonAPI = NoSalon(), desk: Desk = Desk()) -> Session {
        let defaults = UserDefaults(suiteName: "scenes") ?? .standard
        // A picture never starts from what another one left on a visit.
        defaults.removeObject(forKey: Unfinished.key)
        // The motion scenes show the first sign-in. Everywhere else the person has been here before.
        if let person { Motion.markPlayed(.welcome, whose: person.id, in: defaults) }
        return Session(
            account: ScriptedAccount(person: person ?? Self.person()),
            salon: salon,
            desk: desk,
            tokens: MemoryTokenStore(token: person == nil ? nil : "scene-token"),
            defaults: defaults,
            phase: person.map { .signedIn($0) } ?? .signedOut
        )
    }
}
#endif
