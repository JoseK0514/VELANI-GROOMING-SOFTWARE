import Foundation
import Testing
@testable import VelaniGroom

@MainActor
@Suite("Invitations")
struct InvitationModelTests {
    @Test("Accepting joins the salon")
    func accept() async {
        let account = ScriptedAccount(person: Fixture.person(invitations: [Fixture.invitation]))
        let (session, _) = Fixture.session(account)
        await InvitationModel(session: session).accept(Fixture.invitation)
        #expect(session.person?.salons.map(\.businessId) == ["b-9"])
        #expect(session.person?.invitations.isEmpty == true)
    }

    @Test("Declining leaves no salon and remembers who invited")
    func decline() async {
        let account = ScriptedAccount(person: Fixture.person(invitations: [Fixture.invitation]))
        let (session, _) = Fixture.session(account)
        await InvitationModel(session: session).decline(Fixture.invitation)
        #expect(session.place == .noSalon)
        #expect(session.declined == Fixture.invitation)
    }

    @Test("With no connection nothing changes and the person is told what failed")
    func offline() async {
        let account = ScriptedAccount(person: Fixture.person(invitations: [Fixture.invitation]))
        account.fail(.accept, with: .offline)
        let (session, _) = Fixture.session(account)
        let model = InvitationModel(session: session)
        await model.accept(Fixture.invitation)
        #expect(model.problem == .offline)
        #expect(model.failed == .joining)
        #expect(session.place == .invitation(Fixture.invitation))
    }

    @Test("An invitation the salon withdrew disappears")
    func withdrawn() async {
        let account = ScriptedAccount(person: Fixture.person(invitations: [Fixture.invitation]))
        let (session, _) = Fixture.session(account)
        account.set(Fixture.person())
        account.fail(.accept, with: .notFound)
        await InvitationModel(session: session).accept(Fixture.invitation)
        #expect(session.place == .noSalon)
    }

    @Test("A token that stopped working signs the phone out")
    func expired() async {
        let account = ScriptedAccount(person: Fixture.person(invitations: [Fixture.invitation]))
        account.fail(.accept, with: .signedOut)
        let (session, tokens) = Fixture.session(account)
        await InvitationModel(session: session).accept(Fixture.invitation)
        #expect(session.phase == .signedOut)
        #expect(tokens.read() == nil)
    }
}

@MainActor
@Suite("Creating a salon")
struct CreateSalonModelTests {
    private func make(name: String) -> (CreateSalonModel, ScriptedAccount, Session) {
        let account = ScriptedAccount(person: Fixture.person(name: name))
        let (session, _) = Fixture.session(account)
        return (CreateSalonModel(session: session, language: .es, timeZone: "America/Puerto_Rico"), account, session)
    }

    @Test("A person with no name gives one first")
    func needsName() async {
        let (model, account, session) = make(name: "")
        model.salonName = "Salón Patitas"
        #expect(model.needsName)
        #expect(model.canCreate == false)

        // One letter is a name, here as on the server.
        model.yourName = "S"
        #expect(model.canCreate)
        model.yourName = " "
        #expect(!model.canCreate)

        model.yourName = " Sonia Rosario "
        model.places = 6
        await model.create()

        #expect(account.calls == [.setName, .createSalon, .me])
        #expect(session.person?.name == "Sonia Rosario")
        let draft = account.sentDrafts[0]
        #expect(draft.name == "Salón Patitas")
        #expect(draft.language == .es)
        #expect(draft.timeZone == "America/Puerto_Rico")
        #expect(draft.places == 6)
        #expect(Set([draft.id, draft.memberId, draft.locationId, draft.idempotencyKey]).count == 4)
        #expect(session.place == .salon(account.person.salons[0]))
    }

    @Test("A person who has a name is not asked again")
    func hasName() async {
        let (model, account, _) = make(name: "Sonia Rosario")
        model.salonName = "Salón Patitas"
        #expect(model.needsName == false)
        await model.create()
        #expect(account.calls == [.createSalon, .me])
    }

    @Test("When the answer was lost and the salon exists, trying again does not make a second one")
    func lostAnswerButCreated() async {
        let (model, account, session) = make(name: "Sonia Rosario")
        model.salonName = "Salón Patitas"
        account.fail(.createSalon, with: .noAnswer)
        await model.create()
        #expect(model.problem == .noAnswer)

        // The first request did reach the server.
        account.set(Fixture.person(name: "Sonia Rosario", salons: [Fixture.salon]))
        account.succeed(.createSalon)
        await model.create()

        #expect(account.calls == [.createSalon, .me])
        #expect(account.sentDrafts.count == 1)
        #expect(session.place == .salon(Fixture.salon))
    }

    @Test("When the request never arrived, trying again sends a new one")
    func lostRequest() async {
        let (model, account, session) = make(name: "Sonia Rosario")
        model.salonName = "Salón Patitas"
        account.fail(.createSalon, with: .offline)
        await model.create()
        #expect(model.problem == .offline)

        account.succeed(.createSalon)
        await model.create()
        #expect(account.calls == [.createSalon, .me, .createSalon, .me])
        #expect(session.person?.salons.count == 1)
        #expect(model.problem == nil)
    }
}
