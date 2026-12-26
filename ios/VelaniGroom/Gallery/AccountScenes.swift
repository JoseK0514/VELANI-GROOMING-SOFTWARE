#if DEBUG
import SwiftUI

/// Pictures of signing in, the account, shared phones and leaving, each in
/// every state a person can meet. List each name in
/// `ios/scripts/scenes/account.txt` too, so a build photographs it.
@MainActor
enum AccountScenes {
    /// The scenes by name, the same names as on the web.
    static let all: [String: () -> AnyView] = signingIn
        .merging(own) { first, _ in first }
        .merging(shared) { first, _ in first }
        .merging(leaving) { first, _ in first }

    // MARK: Signing in

    private static let email = "kiara@patitas.example"

    private static let signingIn: [String: () -> AnyView] = [
        "accountSignIn": { AnyView(SignInView(session: made(phase: .signedOut))) },
        "accountWrongPassword": { signIn(problem: .wrongPassword, failed: .checkingPassword) },
        "accountNoEmail": { signIn(email: "", problem: .emailMissing) },
        "accountSigningIn": { signIn(password: "tres perros azules", work: .checkingPassword) },
        "accountTooManyTries": { signIn(step: .code, problem: .tooManyTries, failed: .checkingCode) },
        "accountForgot": { signIn(step: .forgot) },
        "accountNewPassword": { signIn(code: "4827", step: .newPassword) },
        "accountNewPasswordWrongCode": {
            signIn(newPassword: "tres perros azules", step: .newPassword, problem: .wrongCode, failed: .savingPassword)
        },
        "accountNewPasswordEasy": {
            signIn(code: "48271936", newPassword: "password123", step: .newPassword, problem: .tooCommon, failed: .savingPassword)
        },
        "accountRecovery": { signIn(step: .recovery) },
        "accountSignedOutOffline": { AnyView(SignInView(session: made(phase: .signedOut, note: .notTold))) },
        "accountNoLongerShared": { AnyView(SignInView(session: made(phase: .signedOut, note: .notShared))) },
        "accountPasswordChanged": { AnyView(PasswordChangedView(session: made())) },
        "accountRecovered": { AnyView(RecoveredView(session: made())) },
        "accountPasswordChangedPin": { AnyView(PasswordChangedView(session: cameBack(.passwordChanged))) },
        "accountRecoveredPin": { AnyView(RecoveredView(session: cameBack(.recovered))) },
        "accountOffer": { AnyView(OfferPasswordView(session: made())) },
        "accountOfferWithCode": {
            let session = made()
            return AnyView(OfferPasswordView(session: session, model: AccountModel(
                session: session,
                security: Security(hasPassword: false, recoveryCodeAt: security.recoveryCodeAt)
            )))
        },
        "accountJoiningSlowly": {
            let session = made(DebugScene.person(invitations: [DebugScene.sampleInvitation]))
            return AnyView(InvitationView(
                model: InvitationModel(session: session, work: .joining, isSlow: true),
                invitation: DebugScene.sampleInvitation
            ))
        },
    ]

    private static func signIn(
        email: String = email,
        password: String = "",
        code: String = "",
        newPassword: String = "",
        step: SignInModel.Step = .email,
        work: SignInModel.Work? = nil,
        problem: SignInModel.Problem? = nil,
        failed: SignInModel.Work? = nil
    ) -> AnyView {
        let session = made(phase: .signedOut)
        return AnyView(SignInView(session: session, model: SignInModel(
            session: session,
            email: email,
            password: password,
            code: code,
            newPassword: newPassword,
            step: step,
            work: work,
            problem: problem,
            failed: failed
        )))
    }

    // MARK: The account

    private static let security = Security(hasPassword: true, recoveryCodeAt: ago(days: 20))

    private static let own: [String: () -> AnyView] = [
        "account": { account(made()) },
        "accountNew": { account(made(), Security(hasPassword: false)) },
        "accountTwoSalons": { account(made(DebugScene.person(salons: [DebugScene.sampleSalon, DebugScene.secondSalon]))) },
        "accountClosedSalon": {
            var person = DebugScene.person(salons: [DebugScene.sampleSalon])
            person.closedSalons = [ClosedSalon(businessId: "b-7", businessName: "Salón Viejo", erasedAfter: ago(days: -20))]
            return account(made(person))
        },
        "accountName": { sheet(.name) { AccountModel(session: $0, security: security) } },
        "accountEmail": { sheet(.email) { AccountModel(session: $0, security: security, email: "kiara.vega@patitas.example") } },
        "accountEmailCode": {
            sheet(.email, trouble: .init(work: .changingEmail, failure: .wrongCode)) {
                AccountModel(session: $0, security: security, email: "kiara.vega@patitas.example", isCodeSent: true)
            }
        },
        "accountEmailTaken": {
            sheet(.email, trouble: .init(work: .changingEmail, failure: .account(.emailTaken))) {
                AccountModel(session: $0, security: security, email: "sonia@patitas.example", code: "48271936", isCodeSent: true)
            }
        },
        "accountPassword": { sheet(.password) { AccountModel(session: $0, security: security, password: "tres perros azules") } },
        "accountPasswordUnsure": {
            sheet(.password, trouble: .init(work: .savingPassword, failure: .noAnswer)) {
                AccountModel(session: $0, security: security, password: "tres perros azules")
            }
        },
        "accountPasswordSaved": {
            sheet(.password, saved: .savingPassword) { AccountModel(session: $0, security: security) }
        },
        "accountPasswordFirst": {
            sheet(.password) { AccountModel(session: $0, security: Security(hasPassword: false, recoveryCodeAt: security.recoveryCodeAt)) }
        },
        "accountNewCode": { sheet(.newCode) { AccountModel(session: $0, security: Security(hasPassword: true)) } },
        "accountCodeMake": { sheet(.code) { AccountModel(session: $0, security: Security(hasPassword: true)) } },
        "accountCodeShown": {
            sheet(.code) { AccountModel(session: $0, security: security, recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA") }
        },
        "accountConfirmPassword": {
            sheet(.password, asks: { $0.pose(.password, problem: .wrongPassword, failed: .checking) }) {
                AccountModel(session: $0, security: security, password: "tres perros azules")
            }
        },
        "accountConfirmCode": {
            sheet(.password, asks: { $0.pose(.code, code: "4827", isSent: true) }) {
                AccountModel(session: $0, security: security, password: "tres perros azules")
            }
        },
        "accountConfirmSend": {
            sheet(.password, asks: { $0.pose(.code) }) {
                AccountModel(session: $0, security: security, password: "tres perros azules")
            }
        },
        "accountDevices": { devices() },
        "accountDevicesEnded": {
            devices(saved: .endingOthers) { DevicesModel(session: $0, devices: [signedIn[0]], ended: 3) }
        },
        "accountDevicesUnsure": {
            devices(trouble: .init(work: .endingOthers, failure: .noAnswer)) { DevicesModel(session: $0, devices: signedIn) }
        },
        "accountDevicesNoAnswer": {
            devices { DevicesModel(session: $0, devices: nil, failure: .noAnswer) }
        },
        "accountLockOn": {
            let session = made()
            session.setLock(true)
            return account(session)
        },
        "accountLockNotSetUp": { refusedLock(.notSetUp) },
        "accountLockDenied": { refusedLock(.denied) },
        "accountLocked": { locked([.cancelled]) },
        "accountLockedFailed": { locked([.failed]) },
        "accountLockedNoPasscode": { locked([.impossible]) },
    ]

    private static func account(_ session: Session, _ security: Security = security) -> AnyView {
        AnyView(
            NavigationStack { AccountView(session: session, model: AccountModel(session: session, security: security)) }
                .environment(AppLock(session: session, owner: ScriptedOwner()))
        )
    }

    private static func sheet(
        _ sheet: AccountSheet,
        trouble: AccountTrouble? = nil,
        saved: AccountWork? = nil,
        asks: (IdentityGate) -> Void = { _ in },
        _ make: (Session) -> AccountModel
    ) -> AnyView {
        let session = made()
        let model = make(session)
        model.pose(trouble: trouble, saved: saved)
        asks(model.gate)
        return AnyView(NavigationStack { AccountView(session: session, model: model, sheet: sheet) })
    }

    private static let signedIn = [
        SignedInDevice(id: "d-1", kind: .iphone, name: "iPhone de Kiara", signedInAt: ago(days: 9), lastUsedAt: .now, isCurrent: true, isShared: false),
        SignedInDevice(id: "d-2", kind: .browser, name: "Chrome on Windows", signedInAt: ago(days: 30), lastUsedAt: ago(days: 1), isCurrent: false, isShared: false),
        SignedInDevice(id: "d-3", kind: .ipad, name: "Front desk", signedInAt: ago(days: 1), lastUsedAt: .now, isCurrent: false, isShared: true),
        SignedInDevice(id: "d-4", kind: .browser, name: "Safari on Mac", signedInAt: ago(days: 40), lastUsedAt: ago(days: 26), isCurrent: false, isShared: false),
    ]

    private static func devices(
        trouble: AccountTrouble? = nil,
        saved: AccountWork? = nil,
        _ make: (Session) -> DevicesModel = { DevicesModel(session: $0, devices: signedIn) }
    ) -> AnyView {
        let session = made()
        let model = make(session)
        model.pose(trouble: trouble, saved: saved)
        return AnyView(NavigationStack { DevicesView(session: session, model: model) })
    }

    /// The switch as it looks after somebody tried to turn it on.
    private static func refusedLock(_ state: Biometry.State) -> AnyView {
        let session = made()
        let lock = AppLock(session: session, owner: ScriptedOwner(Biometry(state: state)))
        return AnyView(
            NavigationStack { AccountView(session: session, model: AccountModel(session: session, security: security)) }
                .environment(lock)
                .task { await lock.turn(true) }
        )
    }

    private static func locked(_ answers: [OwnerCheck]) -> AnyView {
        let session = made()
        session.setLock(true)
        let lock = AppLock(session: session, owner: ScriptedOwner(answers: answers))
        return AnyView(LockView(lock: lock, session: session).task { await lock.unlock() })
    }

    // MARK: Shared phones

    private static let place = SharedPlace(businessId: DebugScene.sampleSalon.businessId, businessName: "Salón Patitas", staff: [
        StaffName(memberId: "m-1", name: "Kiara Vega", hasPin: true),
        StaffName(memberId: "m-2", name: "Sonia Rosario", hasPin: true, lockedUntil: .now.addingTimeInterval(12 * 60)),
        StaffName(memberId: "m-3", name: "Andrés Colón", hasPin: false),
        StaffName(memberId: "m-4", name: "Luz María Santiago-Fernández", hasPin: true),
    ])

    private static let sharedDevices = [
        SharedDevice(id: "sd-1", name: "Front desk", authorizedBy: "Kiara Vega", authorizedAt: ago(days: 40), lastUsedAt: .now),
        SharedDevice(id: "sd-2", name: "Bathing room iPad", authorizedBy: "Kiara Vega", authorizedAt: ago(days: 9)),
    ]

    private static let shared: [String: () -> AnyView] = [
        "accountMoreStaff": {
            var person = DebugScene.person(salons: [DebugScene.groomerOnly])
            person.session = OpenSession(id: "staff", isStaff: true, businessId: DebugScene.groomerOnly.businessId)
            return AnyView(MoreView(session: made(person, isShared: true), salon: DebugScene.groomerOnly))
        },
        "accountPin": {
            let session = made()
            return AnyView(NavigationStack {
                MyPinView(
                    session: session,
                    salon: DebugScene.ownerSalon,
                    model: PinModel(session: session, businessId: "b", hasPin: false, pin: "1234")
                )
            })
        },
        "accountShared": { sharing(sharedDevices) },
        "accountSharedNone": { sharing([]) },
        "accountShare": { sharing(sharedDevices, name: "Front desk", hasPin: false, pin: "48", isSharing: true) },
        "accountChooser": { chooser { ChooserModel(session: $0) } },
        "accountEnterPin": { chooser { ChooserModel(session: $0, chosen: place.staff[0], pin: "48") } },
        "accountWrongPin": { chooser { ChooserModel(session: $0, chosen: place.staff[0], problem: .wrongPin) } },
        "accountLockedPin": {
            chooser { ChooserModel(session: $0, chosen: place.staff[1], problem: .locked(until: place.staff[1].lockedUntil)) }
        },
        "accountNoPin": { chooser { ChooserModel(session: $0, chosen: place.staff[2]) } },
        "accountMakePin": {
            let session = made(isShared: true)
            return AnyView(MakePinView(
                session: session,
                salon: DebugScene.ownerSalon,
                model: PinModel(session: session, businessId: "b", pin: "4827")
            ))
        },
        "accountSharedOffline": {
            AnyView(UnreachableView(session: made(phase: .signedOut, isShared: true), failure: .offline, isLeaving: true))
        },
    ]

    private static func chooser(_ make: (Session) -> ChooserModel) -> AnyView {
        let session = made(phase: .choosing(place), isShared: true)
        return AnyView(ChooserView(session: session, place: place, model: make(session)))
    }

    private static func sharing(
        _ devices: [SharedDevice],
        name: String = "",
        hasPin: Bool = true,
        pin: String = "",
        isSharing: Bool = false
    ) -> AnyView {
        let session = made()
        let salon = DebugScene.ownerSalon
        let model = SharingModel(
            session: session,
            salon: salon,
            devices: devices,
            name: name,
            pin: PinModel(session: session, businessId: salon.businessId, hasPin: hasPin, pin: pin)
        )
        return AnyView(NavigationStack {
            SharedDevicesView(session: session, salon: salon, model: model, isSharing: isSharing)
        })
    }

    // MARK: Leaving

    private static let only = DeletionSalon(
        businessId: DebugScene.ownerSalon.businessId,
        businessName: DebugScene.ownerSalon.businessName,
        isOwner: true,
        isOnlyOwner: true,
        otherMembers: 3,
        openAppointments: 4,
        nextDay: "2026-12-28"
    )

    private static let other = DeletionSalon(
        businessId: "b-2",
        businessName: "Peluquería Canina Luna",
        isOwner: false,
        isOnlyOwner: false,
        otherMembers: 5,
        openAppointments: 0
    )

    private static let closure = ClosurePreview(
        openAppointments: 12, nextDay: "2026-12-28", owedCents: 14_550, clients: 86, pets: 112, otherMembers: 3
    )

    private static let leaving: [String: () -> AnyView] = [
        "accountLeave": {
            var salon = only
            salon.isOnlyOwner = false
            return leave(salon)
        },
        "accountLeaveOnlyOwner": { leave(only) },
        "accountDelete": { delete { LeavingModel(session: $0, salons: [only, other]) } },
        "accountHandOver": {
            let people = SampleSetup.working.members.filter { $0.status == .active }.dropFirst()
            return delete(.init(kind: .handOver, salon: only)) {
                LeavingModel(session: $0, salons: [only], people: Array(people), personId: people.first?.id)
            }
        },
        "accountClose": {
            delete(.init(kind: .close, salon: only)) {
                LeavingModel(session: $0, salons: [only], closure: closure, typedName: "Salón")
            }
        },
        "accountCloseRefused": {
            delete(.init(kind: .close, salon: only), trouble: .init(work: .closing, failure: .conflict)) {
                LeavingModel(session: $0, salons: [only], closure: closure, typedName: only.businessName)
            }
        },
        "accountDeleteLast": { lastPage() },
        "accountDeleteUnsure": { lastPage(.init(work: .deleting, failure: .noAnswer)) },
        "accountGoodbye": { AnyView(GoodbyeView(session: made(phase: .goodbye))) },
        "accountNoSalonClosed": {
            var person = DebugScene.person()
            person.closedSalons = [ClosedSalon(businessId: "b-7", businessName: "Salón Patitas", erasedAfter: ago(days: -29))]
            return AnyView(NoSalonView(session: made(person)))
        },
    ]

    private static func leave(_ salon: DeletionSalon) -> AnyView {
        let session = made()
        return AnyView(NavigationStack {
            LeaveSalonView(session: session, salon: DebugScene.ownerSalon, model: LeavingModel(session: session, salons: [salon]))
        })
    }

    private static func delete(
        _ decision: Decision? = nil,
        trouble: AccountTrouble? = nil,
        _ make: (Session) -> LeavingModel
    ) -> AnyView {
        let session = made()
        let model = make(session)
        model.pose(trouble: trouble)
        return AnyView(NavigationStack { DeleteAccountView(session: session, model: model, decision: decision) })
    }

    private static func lastPage(_ trouble: AccountTrouble? = nil) -> AnyView {
        let session = made()
        let model = LeavingModel(session: session, salons: [other])
        model.pose(trouble: trouble)
        return AnyView(NavigationStack { LastPageView(session: session, model: model) })
    }

    // MARK: The person

    private static func ago(days: Double) -> Date {
        .now.addingTimeInterval(-days * 24 * 60 * 60)
    }

    /// Somebody who had a PIN here lost their way in, and came back with a new password or the emergency code.
    private static func cameBack(_ arrival: Session.Arrival) -> Session {
        let person = DebugScene.person(salons: [DebugScene.ownerSalon])
        var names = place
        names.staff = [StaffName(memberId: DebugScene.ownerSalon.memberId, name: person.name, hasPin: true)]
        let session = made(person, phase: .choosing(names), isShared: true)
        session.openSignIn(toMakePin: false)
        session.signedIn(SignedIn(token: "scene-token", person: person), arrival: arrival)
        return session
    }

    private static func made(
        _ person: Person = DebugScene.person(salons: [DebugScene.ownerSalon]),
        phase: Session.Phase? = nil,
        note: Session.Note? = nil,
        isShared: Bool = false
    ) -> Session {
        let defaults = UserDefaults(suiteName: "account-scenes") ?? .standard
        // A scene never starts with what another one left behind.
        defaults.removePersistentDomain(forName: "account-scenes")
        Motion.markPlayed(.welcome, whose: person.id, in: defaults)
        return Session(
            account: ScriptedAccount(person: person, script: AccessScript(sharedPlace: place)),
            tokens: MemoryTokenStore(token: "scene-token"),
            device: MemoryTokenStore(token: isShared ? "scene-device" : nil),
            defaults: defaults,
            phase: phase ?? .signedIn(person),
            note: note
        )
    }
}
#endif
