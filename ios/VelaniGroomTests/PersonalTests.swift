import Foundation
import Testing
@testable import VelaniGroom

// What a PIN may not do, what asks an owner who they are, and what a new
// password does to the emergency code. The same cases as on the web.

/// Lets the work that another task started go on until this holds.
@MainActor
private func wait(until holds: () -> Bool) async {
    for _ in 0..<2000 where !holds() { try? await Task.sleep(for: .milliseconds(1)) }
}

private let groomer = SetupFixture.member("m-2")
private let team = SetupFixture.changed(SetupFixture.ready) { $0.members.append(groomer) }
private let partner = SetupFixture.member("m-7") {
    $0.name = "Luz Santiago"
    $0.email = "luz@patitas.example"
    $0.roles = Roles(owner: true)
}

@MainActor
private struct Salon {
    let account: ScriptedAccount
    let api: ScriptedSetup
    let session: Session
    let model: SetupModel

    init(
        _ book: SetupBook = team,
        as salon: Membership = Fixture.salon,
        isByPin: Bool = false,
        script: AccessScript = AccessScript()
    ) {
        var person = Fixture.person(salons: [salon])
        if isByPin {
            person.email = ""
            person.session = OpenSession(id: "s-2", isStaff: true, businessId: salon.businessId)
        }
        account = ScriptedAccount(person: person, script: script)
        api = ScriptedSetup(book, account: account)
        session = Session(
            account: account,
            desk: Desk(setup: api),
            tokens: MemoryTokenStore(token: "stored-token"),
            device: MemoryTokenStore(token: isByPin ? "device-token" : nil),
            defaults: Fixture.defaults(),
            phase: .signedIn(person)
        )
        model = SetupModel(session: session, salon: salon, book: book, now: { Fixture.morning })
    }

    static let place = SharedPlace(businessId: "b-1", businessName: "Salón Patitas", staff: [
        StaffName(memberId: "m-1", name: "Kiara Vega", hasPin: true),
    ])
}

@MainActor
@Suite("A PIN runs the day and nothing that controls the salon")
struct PinLimitTests {
    @Test("An owner's PIN opens no form of the setup, and the page offers their own sign-in")
    func ownerByPin() {
        let model = Salon(isByPin: true).model
        #expect(!model.canEdit)
        #expect(model.needsOwnSignIn)
        #expect(model.isOffice)
        #expect(model.progress == nil)
    }

    @Test("An owner's own sign-in opens every form at once, and explains nothing")
    func owner() {
        let model = Salon().model
        #expect(model.canEdit)
        #expect(!model.needsOwnSignIn)
    }

    @Test("The front desk's PIN is told nothing about settings that were never theirs")
    func frontDesk() {
        var salon = Fixture.salon
        salon.roles = Roles(frontDesk: true)
        let model = Salon(as: salon, isByPin: true).model
        #expect(!model.canEdit)
        #expect(!model.needsOwnSignIn)
    }

    @Test("Days off are still planned with a PIN")
    func daysOff() async {
        let salon = Salon(isByPin: true)
        let days = TimeOff(id: "t-9", memberId: groomer.id, firstDay: "2026-12-30", lastDay: "2026-12-30")
        #expect(await salon.model.save([.timeOff(days)], as: .timeOff, about: groomer.name) == .saved)
        #expect(await salon.model.save([.member(groomer)], as: .roles) == .notSaved)
        #expect(salon.model.trouble?.failure == .refused(.personalNeeded))
    }

    @Test("The offer ends the PIN's session and opens the sign-in with an email")
    func offer() async {
        let salon = Salon(isByPin: true, script: AccessScript(sharedPlace: Salon.place))
        await salon.session.signInWithOwnEmail()
        #expect(salon.account.calls.contains(.signOut))
        #expect(salon.session.person == nil)
        #expect(salon.session.phase == .signedOut)
        #expect(salon.session.isShared)
    }

    @Test("A PIN changes no name")
    func name() async {
        let salon = Salon(isByPin: true)
        let model = AccountModel(session: salon.session)
        model.type(name: "Otra Persona")
        #expect(!model.canSaveName)
        #expect(await model.saveName() == false)
        #expect(!salon.account.calls.contains(.setName))
    }
}

@MainActor
@Suite("Owners are changed only by somebody who just proved who they are")
struct OwnerChangeTests {
    private func open(_ book: SetupBook = SetupFixture.changed(team) { $0.members.append(partner) }) -> Salon {
        let salon = Salon(book, script: AccessScript(password: "tres perros azules"))
        salon.account.asksIdentity = true
        return salon
    }

    private func confirm(_ model: SetupModel) async {
        model.gate.type(password: "tres perros azules")
        await model.gate.act()
    }

    @Test("Inviting an owner asks who it is, and then goes on with what was typed")
    func invite() async throws {
        let salon = open(team)
        let model = salon.model
        var draft = InviteDraft(at: try #require(model.locations.first), newId: SetupFixture.ids())
        draft.name = "Luz Santiago"
        draft.email = "luz@patitas.example"
        draft.roles = Roles(owner: true)
        let plan = draft.plan(team)
        let saving = Task { await model.save(plan, as: .invite, about: "Luz Santiago") }
        await wait { model.gate.isOpen }
        #expect(model.gate.isOpen)
        #expect(model.working == nil)
        await confirm(model)
        #expect(await saving.value == .saved)
        #expect(salon.api.received.map(\.change.kind) == [.invite, .invitation])
        #expect(model.book?.members.last?.name == "Luz Santiago")
    }

    @Test("Sending an owner's invitation again asks too")
    func invitation() async {
        let model = open(SetupFixture.changed(team) { book in
            var invited = partner
            invited.status = .invited
            book.members.append(invited)
        }).model
        let saving = Task { await model.save([.invitation(memberId: partner.id)], as: .invitation, about: partner.name) }
        await wait { model.gate.isOpen }
        #expect(model.gate.isOpen)
        await confirm(model)
        #expect(await saving.value == .saved)
    }

    @Test("Giving the owner role asks, and closing the question changes nothing and calls nothing a failure")
    func roles() async {
        let salon = open()
        let model = salon.model
        var owner = groomer
        owner.roles.owner = true
        let plan = [SetupChange.member(owner)]
        let saving = Task { await model.save(plan, as: .roles, about: groomer.name) }
        await wait { model.gate.isOpen }
        #expect(model.gate.isOpen)
        model.gate.cancel()
        #expect(await saving.value == .notSaved)
        #expect(model.trouble == nil)
        #expect(model.working == nil)
        #expect(salon.api.received.isEmpty)
    }

    @Test("Removing an owner asks, and the same try goes on")
    func remove() async {
        let model = open().model
        let removing = Task { await model.remove(partner) }
        await wait { model.gate.isOpen }
        #expect(model.gate.isOpen)
        await confirm(model)
        #expect(await removing.value == .saved)
        #expect(model.book?.members.first { $0.id == partner.id }?.status == .removed)
    }

    @Test("Everyone else on the team changes without a question")
    func others() async {
        let model = open().model
        var renamed = groomer
        renamed.name = "Kiara V."
        #expect(await model.save([.member(renamed)], as: .roles, about: groomer.name) == .saved)
        #expect(!model.gate.isOpen)
    }

    @Test("Closing the question halfway says what is saved and what is not")
    func halfway() {
        let notice = SetupModel.Trouble(work: .roles, failure: .account(.identityNeeded), isPartly: true).notice
        #expect(notice.head == String(localized: "Partly saved."))
        #expect(notice.detail == String(localized: "The rest needs you to confirm it is you.") + " " + String(localized: "Save again to send the rest."))
    }

    @Test("A second save waits for the question")
    func second() async {
        let salon = open()
        let model = salon.model
        let first = Task { await model.remove(partner) }
        await wait { model.gate.isOpen }
        #expect(await model.save([.member(groomer)], as: .roles) == .notSaved)
        #expect(salon.api.received.isEmpty)
        model.gate.cancel()
        #expect(await first.value == .notSaved)
    }
}

@MainActor
@Suite("A new password ends the emergency code")
struct EndedCodeTests {
    private static let made = Fixture.morning.addingTimeInterval(-20 * 24 * 60 * 60)

    private func open(_ script: AccessScript = AccessScript()) -> (account: ScriptedAccount, model: AccountModel) {
        let salon = Salon(script: script)
        return (salon.account, AccountModel(session: salon.session))
    }

    @Test("Whoever has a code reads it before saving, and whoever has none does not")
    func words() {
        let made = Self.made
        #expect(AccountWords.passwordText(Security(hasPassword: true, recoveryCodeAt: made)) == String(localized: "Your other devices are signed out and your emergency code stops working."))
        #expect(AccountWords.passwordText(Security(hasPassword: false, recoveryCodeAt: made)) == String(localized: "Your emergency code stops working when you save it."))
        #expect(AccountWords.passwordText(Security(hasPassword: true)) == String(localized: "Your other devices are signed out when it changes."))
        #expect(AccountWords.passwordText(Security(hasPassword: false)) == String(localized: "It is quicker than waiting for a code. Codes keep working."))
        #expect(AccountWords.passwordText(nil) == String(localized: "It is quicker than waiting for a code. Codes keep working."))
    }

    @Test("After saving, the account shows no code and offers a new one")
    func ended() async {
        let (_, model) = open(AccessScript(password: "la de antes ya", recoveryCode: "x", recoveryCodeAt: Self.made))
        await model.load()
        model.type(password: "tres perros azules")
        #expect(await model.savePassword())
        #expect(model.security?.recoveryCodeAt == nil)
        #expect(model.endedCode)
        await model.makeRecoveryCode()
        #expect(!model.endedCode)
        #expect(model.security?.recoveryCodeAt != nil)
    }

    @Test("Nobody is offered a code in place of one they never had")
    func never() async {
        let (_, model) = open()
        await model.load()
        model.type(password: "tres perros azules")
        #expect(await model.savePassword())
        #expect(!model.endedCode)
    }

    @Test("The code is known to have ended even when the page had not read it before")
    func unread() async {
        let (_, model) = open(AccessScript(recoveryCode: "x", recoveryCodeAt: Self.made))
        model.type(password: "tres perros azules")
        #expect(await model.savePassword())
        #expect(model.endedCode)
    }

    @Test("A lost answer is still told apart: the next try says that the code ended")
    func lost() async {
        let (account, model) = open(AccessScript(password: "la de antes ya", recoveryCode: "x", recoveryCodeAt: Self.made))
        await model.load()
        account.loseAnswer(.setPassword)
        model.type(password: "tres perros azules")
        #expect(await model.savePassword() == false)
        #expect(!model.endedCode)
        #expect(await model.savePassword())
        #expect(model.endedCode)
    }

    @Test("Too many changes in an hour says how long to wait")
    func tooMany() async {
        let (account, model) = open()
        account.fail(.setPassword, with: .wait(seconds: 1800))
        model.type(password: "tres perros azules")
        #expect(await model.savePassword() == false)
        #expect(model.trouble?.notice.head == String(localized: "Too many tries."))
        #expect(model.trouble?.notice.detail == String(localized: "Try again in \(30) minutes."))
    }
}
