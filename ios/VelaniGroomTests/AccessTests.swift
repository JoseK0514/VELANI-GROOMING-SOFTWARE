import Foundation
import Testing
@testable import VelaniGroom

/// Getting in, the account, shared phones and leaving. The same cases as on the web.
@MainActor
private struct Stage {
    /// Where the hand of the test's clock stands.
    final class Clock {
        var now = Fixture.morning
    }

    let account: ScriptedAccount
    let session: Session
    let tokens: MemoryTokenStore
    let leaving = MemoryTokenStore()
    let device: MemoryTokenStore
    let lock = MemoryTokenStore()
    let defaults = Fixture.defaults()
    let clock = Clock()

    init(
        _ person: Person = Fixture.person(salons: [Fixture.salon]),
        _ script: AccessScript = AccessScript(),
        isShared: Bool = false,
        signedIn: Bool = true,
        setup: ScriptedSetup? = nil,
        clients: ScriptedClients? = nil
    ) {
        account = ScriptedAccount(person: person, script: script)
        tokens = MemoryTokenStore(token: signedIn ? "stored-token" : nil)
        device = MemoryTokenStore(token: isShared ? "device-token" : nil)
        let hand = self.clock
        session = Session(
            account: account,
            desk: Desk(clients: (clients as (any ClientsAPI)?) ?? NoClients(), setup: (setup as (any SetupAPI)?) ?? NoSetup()),
            tokens: tokens,
            leaving: leaving,
            device: device,
            lock: lock,
            defaults: defaults,
            phase: signedIn ? .signedIn(person) : .signedOut,
            now: { hand.now }
        )
        if isShared { session.touched() }
    }

    /// The app closed and opened again on the same phone.
    func reopened() -> Session {
        let hand = self.clock
        return Session(account: account, tokens: tokens, leaving: leaving, device: device, lock: lock, defaults: defaults, now: { hand.now })
    }

    /// The app deleted and installed again: iOS keeps the Keychain and nothing else.
    func reinstalled() -> Session {
        let hand = self.clock
        return Session(account: account, tokens: tokens, leaving: leaving, device: device, lock: lock, defaults: Fixture.defaults(), now: { hand.now })
    }

    func values(of call: ScriptedAccount.Call, _ index: Int) -> [String] {
        account.given.filter { $0.call == call }.map { $0.values[index] }
    }

    static let place = SharedPlace(businessId: "b-1", businessName: "Salón Patitas", staff: [
        StaffName(memberId: "m-1", name: "Kiara Vega", hasPin: true),
        StaffName(memberId: "m-2", name: "Sonia Rosario", hasPin: false),
    ])

    /// Somebody else, let in by her PIN.
    static var sonia: Person {
        var salon = Fixture.salon
        salon.memberId = "m-2"
        var person = Person(
            id: "p-2",
            email: "sonia@patitas.example",
            name: "Sonia Rosario",
            language: .es,
            version: 1,
            salons: [salon],
            invitations: []
        )
        person.session = OpenSession(id: "s-2", isStaff: true, businessId: "b-1")
        return person
    }
}

/// Lets the work that another task started go on until this holds.
@MainActor
private func wait(until holds: () -> Bool) async {
    for _ in 0..<2000 where !holds() { try? await Task.sleep(for: .milliseconds(1)) }
}

@MainActor
@Suite("Ways in")
struct WaysInTests {
    private func model(_ stage: Stage, step: SignInModel.Step = .email, email: String = "kiara@patitas.example") -> SignInModel {
        SignInModel(session: stage.session, language: .es, email: email, step: step)
    }

    @Test("The email and the password sign in")
    func password() async {
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(password: "tres perros azules"), signedIn: false)
        let model = model(stage, email: " kiara@patitas.example ")
        #expect(!model.canUsePassword)
        model.type(password: "tres perros azules")
        await model.signInWithPassword()
        #expect(stage.session.place == .salon(Fixture.salon))
        #expect(stage.account.given == [
            .init(call: .signInWithPassword, values: ["kiara@patitas.example", "tres perros azules", "true"]),
        ])
        #expect(model.password.isEmpty)
    }

    @Test("On an iPhone the person stays signed in unless they turn it off")
    func notStaying() async {
        let stage = Stage(Fixture.person(), AccessScript(password: "tres perros azules"), signedIn: false)
        let model = model(stage)
        #expect(model.stays)
        model.stays = false
        model.type(password: "tres perros azules")
        await model.signInWithPassword()
        #expect(stage.values(of: .signInWithPassword, 2) == ["false"])
    }

    @Test("A wrong password empties its field, keeps the email and never says which of the two was wrong")
    func wrongPassword() async {
        let stage = Stage(Fixture.person(), AccessScript(password: "tres perros azules"), signedIn: false)
        let model = model(stage)
        model.type(password: "otra cosa")
        await model.signInWithPassword()
        #expect(model.password.isEmpty)
        #expect(model.email == "kiara@patitas.example")
        #expect(model.problem == .wrongPassword)
        #expect(model.cleared == 1)
        #expect(stage.session.phase == .signedOut)
    }

    @Test("Asking for a code without an email says to write it, and sends nothing")
    func noEmail() async {
        let stage = Stage(signedIn: false)
        let model = model(stage, email: "")
        await model.sendCode()
        #expect(model.problem == .emailMissing)
        model.type(email: "kiara")
        await model.sendCode()
        #expect(model.problem == .emailRefused)
        #expect(stage.account.calls.isEmpty)
    }

    @Test("A code pasted with spaces or words around it is taken")
    func pastedCode() {
        let model = model(Stage(signedIn: false), step: .code)
        model.type(code: "Su código: 4827 1936")
        #expect(model.code == "48271936")
    }

    @Test("Forgetting the password: a code, a new password, and signed in")
    func forgotten() async {
        let stage = Stage(signedIn: false)
        let model = model(stage)
        model.turn(to: .forgot)
        #expect(model.email == "kiara@patitas.example")
        await model.sendCode()
        #expect(stage.account.calls == [.sendPasswordCode])
        #expect(model.step == .newPassword)
        model.type(code: "48271936")
        model.type(newPassword: "corta")
        #expect(!model.canSaveNewPassword)
        model.type(newPassword: "tres perros azules")
        await model.saveNewPassword()
        #expect(stage.session.place == .arrival(.passwordChanged))
        stage.session.arrived()
        #expect(stage.session.place == .salon(Fixture.salon))
    }

    @Test("A password that is easy to guess keeps the code, because the server did not use it up")
    func tooCommon() async {
        let stage = Stage(signedIn: false)
        stage.account.fail(.resetPassword, with: .account(.tooCommon))
        let model = model(stage, step: .newPassword)
        model.type(code: "48271936")
        model.type(newPassword: "password123")
        await model.saveNewPassword()
        #expect(model.problem == .tooCommon)
        #expect(model.code == "48271936")
    }

    @Test("When the answer to a new password was lost, trying again signs in with it instead of using the code twice")
    func lostNewPassword() async {
        let stage = Stage(signedIn: false)
        stage.account.loseAnswer(.resetPassword)
        let model = model(stage, step: .newPassword)
        model.type(code: "48271936")
        model.type(newPassword: "tres perros azules")
        await model.saveNewPassword()
        #expect(model.problem == .noAnswer)
        await model.saveNewPassword()
        #expect(stage.account.calls == [.resetPassword, .signInWithPassword])
        #expect(stage.session.person != nil)
    }

    @Test("The emergency code is taken with or without its dashes, and leads to making new ways in")
    func recovery() async {
        let stage = Stage(signedIn: false)
        let model = model(stage, step: .recovery)
        model.type(recoveryCode: "k7qm2 9xtrb 4hwdn p6vc")
        #expect(!model.canUseRecovery)
        model.type(recoveryCode: "k7qm2 9xtrb 4hwdn p6vca")
        await model.useRecoveryCode()
        #expect(stage.session.place == .arrival(.recovered))
    }
}

@MainActor
@Suite("The one offer of a password")
struct PasswordOfferTests {
    private func enterByCode(_ session: Session) async {
        let model = SignInModel(session: session, email: "kiara@patitas.example", code: "48271936", step: .code)
        await model.signIn()
    }

    @Test("It comes after signing in with a code, and not again on this phone")
    func once() async {
        let stage = Stage(signedIn: false)
        await enterByCode(stage.session)
        #expect(stage.session.place == .arrival(.offerPassword))
        stage.session.arrived()
        #expect(stage.session.place == .salon(Fixture.salon))

        await stage.session.signOut()
        await enterByCode(stage.session)
        #expect(stage.session.place == .salon(Fixture.salon))
    }

    @Test("Nobody who has a password is asked")
    func hasOne() async {
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(password: "tres perros azules"), signedIn: false)
        await enterByCode(stage.session)
        #expect(stage.session.place == .salon(Fixture.salon))
    }

    @Test("Nobody is asked when the server does not say whether they have one")
    func unknown() async {
        let stage = Stage(signedIn: false)
        stage.account.fail(.security, with: .noAnswer)
        await enterByCode(stage.session)
        #expect(stage.session.place == .salon(Fixture.salon))
    }

    @Test("Somebody new joins a salon first and is asked then")
    func afterJoining() async {
        let stage = Stage(Fixture.person(invitations: [Fixture.invitation]), signedIn: false)
        await enterByCode(stage.session)
        #expect(stage.session.place == .invitation(Fixture.invitation))
        await InvitationModel(session: stage.session).accept(Fixture.invitation)
        #expect(stage.session.place == .arrival(.offerPassword))
    }
}

@MainActor
@Suite("Confirming it is you")
struct ConfirmingTests {
    @Test("A sensitive change asks, and then carries on with what was typed")
    func asks() async {
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(password: "la de antes ya"))
        stage.account.asksIdentity = true
        let model = AccountModel(session: stage.session)
        model.type(password: "tres perros azules")
        let saving = Task { await model.savePassword() }
        await wait { model.gate.isOpen }
        #expect(model.gate.way == .password)
        #expect(model.working == nil)
        model.gate.type(password: "no es esta")
        await model.gate.act()
        #expect(model.gate.problem == .wrongPassword)
        #expect(model.gate.password.isEmpty)
        model.gate.type(password: "la de antes ya")
        await model.gate.act()
        #expect(await saving.value)
        #expect(stage.account.script.password == "tres perros azules")
        #expect(model.saved == .savingPassword)
    }

    @Test("Somebody without a password gets a code")
    func byCode() async {
        let stage = Stage()
        stage.account.asksIdentity = true
        let model = AccountModel(session: stage.session)
        let making = Task { await model.makeRecoveryCode() }
        await wait { model.gate.isOpen }
        #expect(model.gate.way == .code)
        await model.gate.act()
        #expect(stage.account.calls.contains(.sendIdentityCode))
        model.gate.type(code: "48271936")
        await model.gate.act()
        #expect(await making.value)
        #expect(model.recoveryCode == "K7QM2-9XTRB-4HWDN-P6VCA")
    }

    @Test("Closing the question changes nothing, and nothing is called a failure")
    func closing() async {
        let stage = Stage()
        stage.account.asksIdentity = true
        let model = AccountModel(session: stage.session)
        model.type(password: "tres perros azules")
        let saving = Task { await model.savePassword() }
        await wait { model.gate.isOpen }
        model.gate.cancel()
        #expect(await saving.value == false)
        #expect(model.trouble == nil)
        #expect(model.password == "tres perros azules")
        #expect(stage.account.script.password == nil)
    }
}

@MainActor
@Suite("The account")
struct AccountTests {
    @Test("The emergency code leaves memory when its sheet closes")
    func forgetsTheCode() async {
        let model = AccountModel(session: Stage().session)
        await model.makeRecoveryCode()
        #expect(model.recoveryCode != nil)
        model.reset()
        #expect(model.recoveryCode == nil)
        #expect(model.security?.recoveryCodeAt != nil)
    }

    @Test("The email changes with a code sent to the new address")
    func email() async {
        let stage = Stage()
        let model = AccountModel(session: stage.session)
        model.type(email: "KIARA@patitas.example")
        #expect(!model.canSendEmailCode)
        model.type(email: "kiara.vega@patitas.example")
        await model.sendEmailCode()
        #expect(model.isCodeSent)
        stage.account.fail(.changeEmail, with: .wrongCode)
        model.type(code: "11111111")
        await model.changeEmail()
        #expect(model.code.isEmpty)
        #expect(stage.session.person?.email == "kiara@patitas.example")
        stage.account.succeed(.changeEmail)
        model.type(code: "48271936")
        #expect(await model.changeEmail())
        #expect(stage.session.person?.email == "kiara.vega@patitas.example")
    }

    @Test("When the answer to a new email was lost, trying again asks the server first")
    func lostEmail() async {
        let stage = Stage()
        let model = AccountModel(session: stage.session)
        model.type(email: "kiara.vega@patitas.example")
        await model.sendEmailCode()
        model.type(code: "48271936")
        stage.account.loseAnswer(.changeEmail)
        await model.changeEmail()
        #expect(model.mayBeDone(.changingEmail))
        #expect(await model.changeEmail())
        #expect(stage.account.calls.filter { $0 == .changeEmail }.count == 1)
    }

    @Test("The name sent twice after a lost answer is one try")
    func lostName() async {
        let stage = Stage()
        let model = AccountModel(session: stage.session)
        model.type(name: "Kiara V.")
        stage.account.fail(.setName, with: .noAnswer)
        _ = await model.saveName()
        _ = await model.saveName()
        let keys = stage.values(of: .setName, 2)
        #expect(keys.count == 2)
        #expect(Set(keys).count == 1)
    }
}

@MainActor
@Suite("Where the person is signed in")
struct DevicesTests {
    private func device(_ id: String, isCurrent: Bool = false, isShared: Bool = false) -> SignedInDevice {
        SignedInDevice(
            id: id, kind: .browser, name: id, signedInAt: Fixture.morning, lastUsedAt: Fixture.morning,
            isCurrent: isCurrent, isShared: isShared
        )
    }

    private func stage() -> Stage {
        Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(devices: [
            device("here", isCurrent: true), device("phone"), device("desk", isShared: true),
        ]))
    }

    @Test("Signing out everywhere else shows the server's own number")
    func others() async {
        let model = DevicesModel(session: stage().session)
        await model.load()
        #expect(model.others.count == 2)
        await model.signOutOthers()
        #expect(model.ended == 2)
        #expect(model.devices?.map(\.id) == ["here"])
    }

    @Test("A lost answer claims nothing, and reading the list again says how it stands")
    func lost() async {
        let stage = stage()
        let model = DevicesModel(session: stage.session)
        await model.load()
        stage.account.loseAnswer(.signOutOthers)
        await model.signOutOthers()
        #expect(model.ended == nil)
        #expect(model.mayBeDone(.endingOthers))
        #expect(model.devices?.count == 3)
        await model.load()
        #expect(model.trouble == nil)
        #expect(model.devices?.count == 1)
    }

    @Test("Ending one leaves the others")
    func one() async {
        let model = DevicesModel(session: stage().session)
        await model.load()
        await model.signOut("phone")
        #expect(model.devices?.map(\.id) == ["here", "desk"])
    }
}

@MainActor
@Suite("Signing out")
struct SigningOutTests {
    @Test("Without a connection the page says the server does not know, and tells it later")
    func offline() async {
        let stage = Stage()
        stage.account.fail(.signOut, with: .offline)
        await stage.session.signOut()
        #expect(stage.session.phase == .signedOut)
        #expect(stage.session.note == .notTold)
        #expect(stage.tokens.read() == nil)
        stage.account.succeed(.signOut)
        await stage.session.settleLeaving()
        #expect(stage.session.note == nil)
        #expect(stage.leaving.read() == nil)
        #expect(stage.values(of: .signOut, 0) == ["stored-token", "stored-token"])
    }

    @Test("An app opened again before the server was told does not bring the person back")
    func reopened() async {
        let stage = Stage()
        stage.account.fail(.signOut, with: .offline)
        await stage.session.signOut()
        let again = stage.reopened()
        await again.start()
        #expect(again.phase == .signedOut)
        #expect(again.note == .notTold)
        #expect(!stage.account.calls.contains(.me))
        stage.account.succeed(.signOut)
        await again.settleLeaving()
        #expect(again.note == nil)
    }

    @Test("Somebody who signs in while the last sign-out is on its way is not signed out by it")
    func overlapping() async {
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(password: "tres perros azules"))
        stage.account.hold()
        let leaving = Task { await stage.session.signOut() }
        await wait { stage.account.calls == [.signOut] }
        #expect(stage.session.phase == .signedOut)
        let model = SignInModel(session: stage.session, email: "kiara@patitas.example", password: "tres perros azules")
        let entering = Task { await model.signInWithPassword() }
        await wait { stage.account.calls.count == 2 }
        stage.account.release()
        await leaving.value
        await entering.value
        #expect(stage.session.person != nil)
        #expect(stage.session.note == nil)
        #expect(stage.tokens.read() == "scripted-token")
        #expect(stage.values(of: .signOut, 0) == ["stored-token"])
    }
}

@MainActor
@Suite("A shared phone")
struct SharedPhoneTests {
    private let person = Fixture.person(salons: [Fixture.salon])

    private func type(_ pin: String, in chooser: ChooserModel) async {
        for digit in pin.compactMap(\.wholeNumberValue) { await chooser.type(digit) }
    }

    @Test("Sharing it ends the owner's own sign-in here and shows the names")
    func sharing() async {
        let stage = Stage(person, AccessScript(sharedPlace: Stage.place, pins: ["m-1": "4826"]))
        let model = SharingModel(session: stage.session, salon: Fixture.salon)
        await model.load()
        #expect(!model.needsPin)
        model.type(name: " Front desk ")
        await model.share()
        #expect(stage.values(of: .shareThisDevice, 2) == ["Front desk"])
        #expect(stage.account.calls.suffix(3) == [.shareThisDevice, .signOut, .sharedPlace])
        #expect(stage.session.phase == .choosing(Stage.place))
        #expect(stage.session.isShared)
        #expect(stage.device.read() == "scripted-device")
        #expect(stage.tokens.read() == nil)
    }

    @Test("An owner without a PIN makes one in the same step")
    func sharingWithoutPin() async {
        let stage = Stage(person, AccessScript(sharedPlace: Stage.place))
        let model = SharingModel(session: stage.session, salon: Fixture.salon)
        await model.load()
        model.type(name: "Front desk")
        #expect(!model.canShare)
        model.pin.type("4826")
        await model.share()
        #expect(stage.account.script.pins == ["m-1": "4826"])
        #expect(stage.session.phase == .choosing(Stage.place))
    }

    @Test("Sharing again after a lost answer is the same device")
    func lostSharing() async {
        let stage = Stage(person, AccessScript(sharedPlace: Stage.place, pins: ["m-1": "4826"]))
        let model = SharingModel(session: stage.session, salon: Fixture.salon)
        await model.load()
        model.type(name: "Front desk")
        stage.account.loseAnswer(.shareThisDevice)
        await model.share()
        #expect(stage.session.person != nil)
        await model.share()
        #expect(stage.account.script.sharedDevices.count == 1)
        #expect(Set(stage.values(of: .shareThisDevice, 1)).count == 1)
    }

    @Test("Tapping a name and entering the PIN opens that person's day")
    func entering() async {
        let stage = Stage(person, AccessScript(sharedPlace: Stage.place, pins: ["m-1": "4826"]), isShared: true)
        await stage.session.switchPerson()
        let chooser = ChooserModel(session: stage.session)
        chooser.choose(Stage.place.staff[0])
        await type("48", in: chooser)
        #expect(!stage.account.calls.contains(.signInWithPin))
        await type("26", in: chooser)
        #expect(stage.session.person?.session.isStaff == true)
        #expect(stage.session.place == .salon(Fixture.salon))
        #expect(chooser.pin.isEmpty)
    }

    @Test("A wrong PIN empties the field, and after five the server's wait is shown as a time")
    func wrongPin() async {
        let stage = Stage(person, AccessScript(sharedPlace: Stage.place, pins: ["m-1": "4826"]), isShared: true)
        await stage.session.switchPerson()
        let chooser = ChooserModel(session: stage.session, now: { Fixture.morning })
        chooser.choose(Stage.place.staff[0])
        await type("1111", in: chooser)
        #expect(chooser.pin.isEmpty)
        #expect(chooser.problem == .wrongPin)
        stage.account.fail(.signInWithPin, with: .wait(seconds: 900))
        await type("2222", in: chooser)
        #expect(chooser.problem == .locked(until: Fixture.morning.addingTimeInterval(900)))
        await type("4826", in: chooser)
        #expect(chooser.pin.isEmpty)
    }

    @Test("Somebody without a PIN signs in with their email, makes one and is let in with it")
    func makingPin() async {
        var salon = Fixture.salon
        salon.memberId = "m-2"
        let stage = Stage(
            Fixture.person(salons: [salon]),
            AccessScript(password: "tres perros azules", sharedPlace: Stage.place),
            isShared: true
        )
        await stage.session.switchPerson()
        let chooser = ChooserModel(session: stage.session)
        chooser.choose(Stage.place.staff[1])
        chooser.makePin()
        #expect(stage.session.phase == .signedOut)
        let signIn = SignInModel(session: stage.session, email: "sonia@patitas.example", password: "tres perros azules")
        #expect(!signIn.canStay)
        await signIn.signInWithPassword()
        #expect(stage.values(of: .signInWithPassword, 2) == ["false"])
        #expect(stage.session.place == .arrival(.makePin))
        let pin = PinModel(session: stage.session, businessId: "b-1")
        pin.type("4826")
        #expect(await pin.save())
        await stage.session.enterWithPin(memberId: "m-2", pin: pin.pin)
        #expect(stage.account.calls.suffix(3) == [.setPin, .signOut, .signInWithPin])
        #expect(stage.session.person?.session.isStaff == true)
    }

    @Test("An owner took the phone off the list: it forgets the salon and says why")
    func noLongerShared() async {
        let stage = Stage(Stage.sonia, isShared: true)
        stage.session.expire()
        #expect(stage.session.person == nil)
        await wait { stage.session.note != nil }
        #expect(stage.session.phase == .signedOut)
        #expect(stage.session.note == .notShared)
        #expect(!stage.session.isShared)
        #expect(stage.device.read() == nil)
    }

    @Test("A staff session shows its own salon alone, whatever else the person belongs to")
    func oneSalon() {
        var person = Fixture.person(salons: [Fixture.secondSalon, Fixture.salon], invitations: [Fixture.invitation])
        person.session = OpenSession(id: "s", isStaff: true, businessId: "b-1")
        #expect(Stage(person).session.place == .salon(Fixture.salon))
    }

    @Test("PINs anybody would try first are named before they are sent", arguments: [
        ("1111", true), ("1234", true), ("9876", true), ("1357", false), ("4826", false), ("123", false),
    ])
    func easyPins(pin: String, isEasy: Bool) {
        #expect(PIN.isEasy(pin) == isEasy)
    }
}

@MainActor
@Suite("From one person to the next")
struct NextPersonTests {
    @Test("Everything of the first is gone before the names show, and their session ends on the server")
    func nothingStays() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        stage.defaults.set("b-1", forKey: "chosenSalonId")
        stage.defaults.set("l-2", forKey: "chosenLocationId.b-1")
        stage.defaults.set(true, forKey: "motion.welcome.p-2")
        stage.defaults.set(Data("{}".utf8), forKey: Unfinished.key)
        let drafts = BookingDrafts(defaults: stage.defaults, businessId: "b-1", memberId: "m-1", now: Date.init)
        drafts.keep("pet-1", BookingDraft(visitId: "v-1", services: ["s-1"]))
        stage.account.hold()
        let switching = Task { await stage.session.switchPerson() }
        await wait { stage.account.calls == [.signOut] }
        // The server has not answered yet, and nothing of the person is left.
        #expect(stage.session.phase == .starting)
        #expect(stage.session.person == nil)
        #expect(stage.session.place == nil)
        #expect(stage.tokens.read() == nil)
        #expect(stage.defaults.string(forKey: "chosenSalonId") == nil)
        #expect(stage.defaults.string(forKey: "chosenLocationId.b-1") == nil)
        #expect(stage.defaults.data(forKey: Unfinished.key) == nil)
        #expect(drafts.read("pet-1") == nil)
        #expect(stage.defaults.bool(forKey: "motion.welcome.p-2"))
        stage.account.release()
        await switching.value
        #expect(stage.account.calls == [.signOut, .sharedPlace])
        #expect(stage.session.phase == .choosing(Stage.place))
        #expect(stage.leaving.read() == nil)
    }

    @Test("What was read of the salon's setup is not kept for the next person")
    func setupIsForgotten() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        let first = SetupModel.shared(stage.session, Fixture.salon)
        #expect(SetupModel.shared(stage.session, Fixture.salon) === first)
        await stage.session.switchPerson()
        #expect(SetupModel.shared(stage.session, Fixture.salon) !== first)
    }

    @Test("The photos of the pets leave the phone's memory with the person")
    func photosAreForgotten() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        weak var first: PetFaces?
        do { first = PetFaces.of(stage.session, Fixture.salon.businessId) }
        #expect(first != nil)
        await stage.session.switchPerson()
        #expect(first == nil)
    }

    @Test("A file still on its way when the person changes is never saved under the next one's name")
    func slowUpload() async {
        let clients = ScriptedClients()
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true, clients: clients)
        let model = FileModel(session: stage.session, salon: Fixture.salon, purpose: .photo, redraw: { _, _ in nil })
        await model.choose(Data(count: 100), type: "image/jpeg")
        clients.hold(.sendFile)
        let sending = Task { await model.send { .addPhoto(petId: "p-1", photo: .condition, uploadId: $0, visitId: nil) } }
        await wait { model.step == .sending && clients.calls.contains(.openUpload) }
        await stage.session.switchPerson()
        stage.session.signedIn(SignedIn(token: "next", person: Fixture.person(salons: [Fixture.salon])))
        clients.release(.sendFile)
        #expect(await sending.value == false)
        #expect(!clients.calls.contains(.apply))
        // Nothing of the file stays, and the next person stays signed in.
        #expect(model.file == nil)
        #expect(stage.session.person?.id == Fixture.person().id)
        // Trying again from the old page does nothing either.
        #expect(await model.send { .addPhoto(petId: "p-1", photo: .condition, uploadId: $0, visitId: nil) } == false)
        #expect(!clients.calls.contains(.apply))
    }

    @Test("An answer about the first person that comes late is let go")
    func lateAnswer() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        stage.session.update(Fixture.person(salons: [Fixture.secondSalon]))
        #expect(stage.session.person?.id == "p-2")
        await stage.session.switchPerson()
        stage.session.update(Stage.sonia)
        #expect(stage.session.person == nil)
    }

    @Test("Without a connection the first person is gone all the same, and trying again finishes it")
    func offline() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        stage.account.fail(.signOut, with: .offline)
        stage.account.fail(.sharedPlace, with: .offline)
        await stage.session.switchPerson()
        #expect(stage.session.phase == .unreachable(.offline, isLeaving: true))
        #expect(stage.tokens.read() == nil)
        stage.account.succeed(.signOut)
        stage.account.succeed(.sharedPlace)
        await stage.session.start()
        #expect(stage.session.phase == .choosing(Stage.place))
        #expect(stage.leaving.read() == nil)
    }

    @Test("After five minutes without a touch the phone is left alone, and an app opened again knows it")
    func leftAlone() async {
        let stage = Stage(Stage.sonia, AccessScript(sharedPlace: Stage.place), isShared: true)
        stage.clock.now = Fixture.morning.addingTimeInterval(Session.idleTime - 1)
        #expect(!stage.session.isLeftAlone)
        stage.session.touched()
        stage.clock.now.addTimeInterval(Session.idleTime)
        #expect(stage.session.isLeftAlone)
        let again = stage.reopened()
        await again.start()
        #expect(again.phase == .choosing(Stage.place))
    }
}

@MainActor
@Suite("Leaving")
struct LeavingTests {
    private static let only = DeletionSalon(
        businessId: "b-1", businessName: "Salón Patitas", isOwner: true, isOnlyOwner: true,
        otherMembers: 1, openAppointments: 2, nextDay: "2026-12-28"
    )

    private static func shared(_ salon: DeletionSalon) -> DeletionSalon {
        var salon = salon
        salon.isOnlyOwner = false
        return salon
    }

    private func start(_ deletion: [DeletionSalon] = [only]) -> (Stage, ScriptedSetup, LeavingModel) {
        var book = SetupFixture.fresh
        book.members = [
            SetupFixture.member("m-1") { $0.roles = Roles(owner: true) },
            SetupFixture.member("m-2") { $0.version = 3 },
            SetupFixture.member("m-3") { $0.status = .invited },
        ]
        let setup = ScriptedSetup(book)
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), AccessScript(deletion: deletion), setup: setup)
        return (stage, setup, LeavingModel(session: stage.session, now: { Fixture.morning }))
    }

    @Test("The only owner decides first, and cannot delete the account before")
    func decidesFirst() async {
        let (stage, _, model) = start()
        await model.load()
        #expect(model.undecided.count == 1)
        #expect(!model.canDelete)
        await model.deleteAccount()
        #expect(stage.account.calls == [.deletionPreview])
    }

    @Test("Somebody active can be made an owner, in place")
    func anotherOwner() async throws {
        let (stage, setup, model) = start()
        await model.load()
        await model.readPeople(of: "b-1")
        #expect(model.people?.map(\.id) == ["m-2"])
        #expect(model.personId == "m-2")
        stage.account.script.deletion = [Self.shared(Self.only)]
        #expect(await model.makeOwner(of: "b-1"))
        guard case .member(let member) = try #require(setup.received.first).change else {
            Issue.record("the person should be changed")
            return
        }
        #expect(member.id == "m-2")
        #expect(member.version == 3)
        #expect(member.roles == Roles(owner: true, groomer: true))
        #expect(model.canDelete)
    }

    @Test("Closing takes the salon's name, whatever its capitals, and a lost answer is the same try")
    func closing() async {
        let (stage, _, model) = start()
        await model.load()
        model.type(name: "Salón Patita")
        #expect(await model.close("b-1", name: "Salón Patitas") == false)
        model.type(name: "  salón  PATITAS ")
        stage.account.loseAnswer(.closeSalon)
        #expect(await model.close("b-1", name: "Salón Patitas") == false)
        #expect(model.mayBeDone(.closing))
        #expect(await model.close("b-1", name: "Salón Patitas"))
        let keys = stage.values(of: .closeSalon, 2)
        #expect(keys.count == 2)
        #expect(Set(keys).count == 1)
        #expect(model.canDelete)
    }

    @Test("Deleting twice after a lost answer is one try, and leaves nothing here")
    func deleting() async {
        let (stage, _, model) = start([])
        stage.defaults.set("b-1", forKey: "chosenSalonId")
        stage.session.setLock(true)
        await model.load()
        stage.account.loseAnswer(.deleteAccount)
        await model.deleteAccount()
        #expect(stage.session.person != nil)
        await model.deleteAccount()
        let keys = stage.values(of: .deleteAccount, 0)
        #expect(keys.count == 2)
        #expect(Set(keys).count == 1)
        #expect(stage.session.phase == .goodbye)
        #expect(stage.tokens.read() == nil)
        #expect(stage.defaults.string(forKey: "chosenSalonId") == nil)
        #expect(!stage.session.hasLock)
        stage.session.sayGoodbye()
        #expect(stage.session.phase == .signedOut)
    }

    @Test("Two presses send one deletion")
    func twice() async {
        let (stage, _, model) = start([])
        await model.load()
        stage.account.hold()
        let first = Task { await model.deleteAccount() }
        await wait { stage.account.calls.contains(.deleteAccount) }
        await model.deleteAccount()
        stage.account.release()
        await first.value
        #expect(stage.account.calls.filter { $0 == .deleteAccount }.count == 1)
    }

    @Test("Leaving one salon keeps the account")
    func leavingOne() async {
        let (stage, _, model) = start([Self.shared(Self.only)])
        await model.load()
        #expect(await model.leave("b-1"))
        #expect(stage.session.place == .noSalon)
    }

    @Test("A closed salon opens again for whoever owned it")
    func reopening() async {
        var person = Fixture.person()
        person.closedSalons = [
            ClosedSalon(businessId: "b-7", businessName: "Salón Viejo", erasedAfter: Fixture.morning.addingTimeInterval(3600)),
        ]
        let stage = Stage(person)
        await AccountModel(session: stage.session).reopen("b-7")
        guard case .salon(let salon) = stage.session.place else {
            Issue.record("the salon should be open")
            return
        }
        #expect(salon.businessId == "b-7")
    }

    @Test("Whoever is inside when the salon closes is told so and sees what they have now")
    func closedWhileInside() async {
        let stage = Stage()
        stage.account.set(Fixture.person())
        await stage.session.salonClosed()
        #expect(stage.session.place == .noSalon)
        #expect(stage.session.closedName == "Salón Patitas")
    }
}

@MainActor
@Suite("The lock on a person's own iPhone")
struct AppLockTests {
    private func lock(_ stage: Stage, _ owner: ScriptedOwner = ScriptedOwner()) -> AppLock {
        AppLock(session: stage.session, owner: owner)
    }

    @Test("Turning it on takes one check that worked", arguments: [
        (OwnerCheck.confirmed, true, nil),
        (.cancelled, false, nil),
        (.failed, false, AppLock.Refusal.failed),
        (.impossible, false, .impossible),
    ] as [(OwnerCheck, Bool, AppLock.Refusal?)])
    func turningOn(answer: OwnerCheck, isOn: Bool, refusal: AppLock.Refusal?) async {
        let stage = Stage()
        let lock = lock(stage, ScriptedOwner(answers: [answer]))
        await lock.turn(true)
        #expect(lock.isOn == isOn)
        #expect(lock.refusal == refusal)
        #expect(!lock.isShut)
        #expect(stage.reopened().hasLock == isOn)
    }

    @Test("Deleting the app and installing it again keeps the lock with the sign-in it guards")
    func reinstalled() async {
        let stage = Stage()
        stage.session.setLock(true)
        let session = stage.reinstalled()
        #expect(session.hasLock)
        await session.start()
        #expect(session.person != nil)
        #expect(AppLock(session: session, owner: ScriptedOwner()).isShut)
    }

    @Test("An update of the app signs nobody out and turns no lock on")
    func updated() async {
        let stage = Stage()
        let session = stage.reinstalled()
        await session.start()
        #expect(session.person != nil)
        #expect(!session.hasLock)
    }

    @Test("Face ID that is not set up or not allowed is explained without asking", arguments: [
        (Biometry.State.notSetUp, AppLock.Refusal.notSetUp), (.denied, .denied),
    ])
    func unavailable(state: Biometry.State, refusal: AppLock.Refusal) async {
        let owner = ScriptedOwner(Biometry(state: state))
        let lock = lock(Stage(), owner)
        await lock.turn(true)
        #expect(lock.refusal == refusal)
        #expect(!lock.isOn)
        #expect(owner.asked == 0)
    }

    @Test("A locked out Face ID can still be turned on with the passcode")
    func lockedOut() async {
        let lock = lock(Stage(), ScriptedOwner(Biometry(state: .lockedOut)))
        await lock.turn(true)
        #expect(lock.isOn)
    }

    @Test("Leaving the app shuts it, and coming back asks once")
    func leavingAndReturning() async {
        let stage = Stage()
        stage.session.setLock(true)
        let owner = ScriptedOwner(answers: [.confirmed, .cancelled, .confirmed])
        let lock = lock(stage, owner)
        #expect(lock.isShut)
        await lock.returned()
        #expect(!lock.isShut)

        lock.cover()
        #expect(lock.showsCover)
        #expect(!lock.isShut)
        lock.left()
        #expect(lock.isShut)
        await lock.returned()
        #expect(lock.isShut)
        // The phone's own question takes the app from the front and back. A person who said no is not asked again.
        lock.cover()
        await lock.returned()
        #expect(owner.asked == 2)
        await lock.unlock()
        #expect(!lock.isShut)
        #expect(!lock.showsCover)
    }

    @Test("A check that did not work says so and stays shut", arguments: [
        (OwnerCheck.failed, AppLock.Problem.failed), (.impossible, .impossible),
    ])
    func failing(answer: OwnerCheck, problem: AppLock.Problem) async {
        let stage = Stage()
        stage.session.setLock(true)
        let lock = lock(stage, ScriptedOwner(answers: [answer]))
        await lock.unlock()
        #expect(lock.problem == problem)
        #expect(lock.isShut)
    }

    @Test("Signing out from the locked page works, and the next person is not locked out")
    func signingOut() async {
        let stage = Stage()
        stage.session.setLock(true)
        let lock = lock(stage)
        await stage.session.signOut()
        #expect(!lock.isShut)
        #expect(!stage.session.hasLock)
        #expect(!stage.reopened().hasLock)
        stage.session.signedIn(SignedIn(token: "next", person: Stage.sonia))
        #expect(!lock.isShut)
    }

    @Test("It is never offered on a phone the staff share, which hides the screen all the same")
    func shared() {
        let stage = Stage(Stage.sonia, isShared: true)
        let lock = lock(stage)
        #expect(!lock.isOffered)
        stage.session.setLock(true)
        #expect(!stage.session.hasLock)
        lock.left()
        #expect(lock.showsCover)
        #expect(!lock.isShut)
    }

    @Test("It is not offered on a phone without Face ID or Touch ID")
    func neither() {
        #expect(!lock(Stage(), ScriptedOwner(Biometry(kind: .none, state: .notSetUp))).isOffered)
    }

    @Test("Without the lock nothing stands over the app when it is left")
    func off() {
        let lock = lock(Stage())
        lock.left()
        #expect(!lock.showsCover)
        #expect(!lock.isShut)
    }
}

@MainActor
@Suite("Coming back into an account ends its PINs")
struct LostPinTests {
    private enum WayBack: CaseIterable { case newPassword, emergencyCode }

    /// Kiara's salon shares this phone, and she lost her way in.
    private func atTheNames(hasPin: Bool = true) async -> Stage {
        var place = Stage.place
        place.staff = place.staff.map { one in
            var other = one
            if one.memberId == "m-1" { other.hasPin = hasPin }
            return other
        }
        let stage = Stage(Fixture.person(salons: [Fixture.salon]), script(place, hasPin: hasPin), isShared: true)
        await stage.session.switchPerson()
        stage.session.openSignIn(toMakePin: false)
        return stage
    }

    private func script(_ place: SharedPlace?, hasPin: Bool = true) -> AccessScript {
        AccessScript(recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA", sharedPlace: place, pins: hasPin ? ["m-1": "4826"] : [:])
    }

    private func comeBack(_ way: WayBack, into session: Session) async throws {
        switch way {
        case .newPassword:
            session.signedIn(
                try await session.account.resetPassword(email: "kiara@patitas.example", code: "48271936", to: "tres perros azules", stays: false),
                arrival: .passwordChanged
            )
        case .emergencyCode:
            session.signedIn(
                try await session.account.signIn(email: "kiara@patitas.example", recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA", stays: false),
                arrival: .recovered
            )
        }
    }

    @Test("Whoever had a PIN reads that it is gone, and the names show none yet", arguments: WayBack.allCases)
    private func had(way: WayBack) async throws {
        let session = await atTheNames().session
        try await comeBack(way, into: session)
        #expect(session.lostPin)
        session.arrived()
        #expect(!session.lostPin)
        await session.switchPerson()
        guard case .choosing(let place) = session.phase else { Issue.record("No names"); return }
        #expect(place.staff.first { $0.memberId == "m-1" }?.hasPin == false)
    }

    @Test("Whoever had no PIN reads nothing about one")
    func hadNone() async throws {
        let session = await atTheNames(hasPin: false).session
        try await comeBack(.newPassword, into: session)
        #expect(!session.lostPin)
    }

    @Test("On their own phone nobody knows of a PIN, so nothing is claimed")
    func ownPhone() async throws {
        let session = Stage(Fixture.person(salons: [Fixture.salon]), script(nil), signedIn: false).session
        try await comeBack(.newPassword, into: session)
        #expect(!session.lostPin)
    }
}
