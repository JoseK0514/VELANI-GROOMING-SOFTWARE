import Foundation
import Testing
@testable import VelaniGroom

@MainActor
@Suite("Sign-in")
struct SignInModelTests {
    private func make(
        _ person: Person = Fixture.person(salons: [Fixture.salon])
    ) -> (SignInModel, ScriptedAccount, Session, MemoryTokenStore) {
        let account = ScriptedAccount(person: person)
        let (session, tokens) = Fixture.session(account, token: nil, signedIn: false)
        return (SignInModel(session: session, language: .es), account, session, tokens)
    }

    @Test("What counts as an email worth sending", arguments: [
        ("kiara@patitas.com", true),
        ("k@p.co", true),
        ("kiara@patitas", false),
        ("kiara@.com", false),
        ("@patitas.com", false),
        ("kiara patitas@x.com", false),
        ("kiara@patitas.", false),
        ("", false),
    ])
    func emailShape(text: String, expected: Bool) {
        #expect(SignInModel.looksLikeEmail(text) == expected)
    }

    @Test("Sending the code moves to the code step")
    func sendCode() async {
        let (model, account, _, _) = make()
        model.type(email: "  kiara@patitas.example ")
        #expect(model.canSendCode)
        await model.sendCode()
        #expect(model.step == .code)
        #expect(model.address == "kiara@patitas.example")
        #expect(model.resent == false)
        #expect(account.calls == [.sendCode])
    }

    @Test("With no connection the person stays on the email step and is told why")
    func sendCodeOffline() async {
        let (model, account, _, _) = make()
        account.fail(.sendCode, with: .offline)
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        #expect(model.step == .email)
        #expect(model.problem == .offline)
        model.type(email: "kiara@patitas.example ")
        #expect(model.problem == nil)
    }

    @Test("A field that reports the same text again leaves the problem on screen")
    func unchangedTextKeepsProblem() async {
        let (model, account, _, _) = make()
        account.fail(.sendCode, with: .offline)
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        model.type(email: "kiara@patitas.example")
        #expect(model.problem == .offline)

        account.succeed(.sendCode)
        account.fail(.signIn, with: .wrongCode)
        await model.sendCode()
        model.type(code: "00000000")
        await model.signIn()
        model.type(code: "")
        #expect(model.problem == .wrongCode)
    }

    @Test("The code field keeps eight digits and nothing else")
    func codeTyping() {
        let (model, _, _, _) = make()
        model.type(code: "12 34-56a7890")
        #expect(model.code == "12345678")
        #expect(model.canSignIn)
        model.type(code: "1234567")
        #expect(model.canSignIn == false)
    }

    @Test("The right code signs in and stores the token")
    func signIn() async {
        let (model, account, session, tokens) = make()
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        model.type(code: "12345678")
        await model.signIn()
        #expect(session.person == account.person)
        #expect(tokens.read() == "scripted-token")
    }

    @Test("A wrong code clears the field and says so")
    func wrongCode() async {
        let (model, account, session, tokens) = make()
        account.fail(.signIn, with: .wrongCode)
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        model.type(code: "00000000")
        await model.signIn()
        #expect(model.problem == .wrongCode)
        #expect(model.code.isEmpty)
        #expect(session.phase == .signedOut)
        #expect(tokens.read() == nil)
        model.type(code: "1")
        #expect(model.problem == nil)
    }

    @Test("After too many tries only a new code lets the person go on")
    func tooManyTries() async {
        let (model, account, _, _) = make()
        account.fail(.signIn, with: .tooManyTries)
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        model.type(code: "00000000")
        await model.signIn()
        #expect(model.problem == .tooManyTries)
        model.type(code: "12345678")
        #expect(model.canSignIn == false)

        await model.sendNewCode()
        #expect(model.problem == nil)
        #expect(model.resent)
        model.type(code: "12345678")
        #expect(model.canSignIn)
    }

    @Test("A wait from the server is shown in whole minutes, rounded up", arguments: [
        (30, 1), (60, 1), (61, 2), (3600, 60),
    ])
    func waitMinutes(seconds: Int, minutes: Int) {
        #expect(SignInModel.Problem(.wait(seconds: seconds)) == .wait(minutes: minutes))
    }

    @Test("Going back to the email step forgets the code")
    func differentEmail() async {
        let (model, _, _, _) = make()
        model.type(email: "kiara@patitas.example")
        await model.sendCode()
        model.type(code: "1234")
        model.useDifferentEmail()
        #expect(model.step == .email)
        #expect(model.code.isEmpty)
    }
}
