import Foundation
import Testing
@testable import VelaniGroom

@MainActor
@Suite("Session")
struct SessionTests {
    private func starting(_ account: ScriptedAccount, token: String?) -> (Session, MemoryTokenStore) {
        let tokens = MemoryTokenStore(token: token)
        return (Session(account: account, tokens: tokens, defaults: Fixture.defaults()), tokens)
    }

    @Test("With no stored token the app opens signed out and asks the server nothing")
    func noToken() async {
        let account = ScriptedAccount(person: Fixture.person())
        let (session, _) = starting(account, token: nil)
        await session.start()
        #expect(session.phase == .signedOut)
        #expect(account.calls.isEmpty)
    }

    @Test("A stored token the server accepts opens the app signed in")
    func validToken() async {
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon]))
        let (session, _) = starting(account, token: "t")
        await session.start()
        #expect(session.person == account.person)
        #expect(session.place == .salon(Fixture.salon))
    }

    @Test("A token the server refuses is removed from the phone")
    func refusedToken() async {
        let account = ScriptedAccount(person: Fixture.person())
        account.fail(.me, with: .signedOut)
        let (session, tokens) = starting(account, token: "t")
        await session.start()
        #expect(session.phase == .signedOut)
        #expect(tokens.read() == nil)
    }

    @Test("With no connection the token stays, and trying again signs in")
    func offlineThenBack() async {
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon]))
        account.fail(.me, with: .offline)
        let (session, tokens) = starting(account, token: "t")
        await session.start()
        #expect(session.phase == .unreachable(.offline))
        #expect(tokens.read() == "t")

        account.succeed(.me)
        await session.start()
        #expect(session.person != nil)
    }

    @Test("Signing in stores the token")
    func signedInStoresToken() {
        let account = ScriptedAccount(person: Fixture.person())
        let (session, tokens) = Fixture.session(account, token: nil, signedIn: false)
        session.signedIn(SignedIn(token: "new", person: account.person))
        #expect(tokens.read() == "new")
        #expect(session.person == account.person)
    }

    @Test("Signing out removes the token even when the server cannot be told")
    func signOutOffline() async {
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon]))
        account.fail(.signOut, with: .offline)
        let (session, tokens) = Fixture.session(account)
        await session.signOut()
        #expect(session.phase == .signedOut)
        #expect(tokens.read() == nil)
        #expect(account.calls == [.signOut])
    }

    @Test("The cached store reads the stored token once and keeps both in step")
    func cachedStore() {
        let stored = MemoryTokenStore(token: "kept")
        let cached = CachedTokenStore(stored)
        #expect(cached.read() == "kept")

        cached.save("new")
        #expect(cached.read() == "new")
        #expect(stored.read() == "new")

        cached.delete()
        #expect(cached.read() == nil)
        #expect(stored.read() == nil)
    }

    @Test("An invitation comes before anything else")
    func invitationFirst() {
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon], invitations: [Fixture.invitation]))
        let (session, _) = Fixture.session(account)
        #expect(session.place == .invitation(Fixture.invitation))
    }

    @Test("A person with no salon and no invitation is told so")
    func noSalon() {
        let (session, _) = Fixture.session(ScriptedAccount(person: Fixture.person()))
        #expect(session.place == .noSalon)
    }

    @Test("A person in several salons picks one, and the phone remembers it")
    func severalSalons() {
        let salons = [Fixture.salon, Fixture.secondSalon]
        let account = ScriptedAccount(person: Fixture.person(salons: salons))
        let tokens = MemoryTokenStore(token: "t")
        let defaults = Fixture.defaults()
        let session = Session(account: account, tokens: tokens, defaults: defaults, phase: .signedIn(account.person))
        #expect(session.place == .chooseSalon(salons))

        session.choose(Fixture.secondSalon)
        #expect(session.place == .salon(Fixture.secondSalon))

        let reopened = Session(account: account, tokens: tokens, defaults: defaults, phase: .signedIn(account.person))
        #expect(reopened.place == .salon(Fixture.secondSalon))

        reopened.leaveSalon()
        #expect(reopened.place == .chooseSalon(salons))
    }

    @Test("A remembered salon the person no longer works in is not opened")
    func staleChoice() {
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon, Fixture.secondSalon]))
        let (session, _) = Fixture.session(account)
        session.choose(Fixture.secondSalon)
        session.update(Fixture.person(salons: [Fixture.salon]))
        #expect(session.place == .salon(Fixture.salon))
    }
}
