import Foundation
import Testing
@testable import VelaniGroom

extension LiveServer {
    /// A01 to A07: the ways into an account.
    @MainActor
    @Suite("Ways in")
    struct WaysIn {
        init() throws { try Server.forgetCounts() }

        @Test("A01, A03: a password and a code reach the same person and the same salon")
        func samePerson() async throws {
            let (first, email) = try await owner()
            let byPassword = Phone(), byCode = Phone()
            await byPassword.signIn(email, password: firstPassword)
            try await byCode.signInWithCode(email)
            let person = try #require(first.session.person)
            for phone in [byPassword, byCode] {
                #expect(phone.session.person?.id == person.id)
                #expect(phone.session.person?.salons == person.salons)
                // They have a password, so none is offered.
                #expect(phone.session.place == .salon(try phone.salon))
            }
            #expect(byPassword.session.person?.session.id != byCode.session.person?.session.id)
            #expect(try await first.session.account.devices().count == 3)
        }

        @Test("A01: a wrong password and an email nobody has read the same, and open nothing")
        func wrongPassword() async throws {
            let (_, email) = try await owner()
            for address in [email, someone("nadie")] {
                let phone = Phone()
                let model = await phone.signIn(address, password: "uno que no es")
                #expect(model.problem == .wrongPassword)
                #expect(phone.session.person == nil)
                #expect(phone.tokens.read() == nil)
            }
        }

        @Test("A03: a wrong code opens nothing, three end the right one, and one that was used is not taken again")
        func wrongCode() async throws {
            let email = someone()
            let phone = Phone()
            let model = SignInModel(session: phone.session, email: email)
            await model.sendCode()
            let code = try await Mail.code(for: email)
            let wrong = code == "11111111" ? "22222222" : "11111111"
            for _ in 1...3 {
                model.type(code: wrong)
                await model.signIn()
                #expect(model.problem == .wrongCode)
            }
            // From here on not even the right one opens it.
            model.type(code: code)
            await model.signIn()
            #expect(model.problem == .tooManyTries)
            #expect(phone.session.person == nil)
            // Only a new one helps, and it works once.
            await model.sendNewCode()
            let fresh = try await Mail.code(for: email)
            model.type(code: fresh)
            await model.signIn()
            #expect(phone.session.person?.email == email)
            let second = Phone()
            let again = SignInModel(session: second.session, email: email, code: fresh, step: .code)
            await again.signIn()
            #expect(again.problem != nil)
            #expect(second.session.person == nil)
        }

        @Test("A02: the email changes with a code sent to the new one, and the person and salon stay")
        func newEmail() async throws {
            let (phone, email) = try await owner()
            let person = try #require(phone.session.person)
            let next = someone("rosario")
            let account = AccountModel(session: phone.session)
            account.type(email: next)
            await account.sendEmailCode()
            #expect(account.isCodeSent)
            let code = try await Mail.code(for: next)
            account.type(code: code == "11111111" ? "22222222" : "11111111")
            #expect(await account.changeEmail() == false)
            #expect(account.trouble?.failure == .wrongCode)
            #expect(try await phone.session.account.me().email == email)
            account.type(code: code)
            #expect(await account.changeEmail())
            #expect(phone.session.person?.email == next)

            let old = Phone(), new = Phone()
            #expect(await old.signIn(email, password: firstPassword).problem == .wrongPassword)
            await new.signIn(next, password: firstPassword)
            #expect(new.session.person?.id == person.id)
            #expect(new.session.person?.salons == person.salons)
        }

        @Test("A02: an email that somebody else has is refused, and nothing changes")
        func takenEmail() async throws {
            let (phone, email) = try await owner()
            let (_, taken) = try await owner()
            let account = AccountModel(session: phone.session)
            account.type(email: taken)
            await account.sendEmailCode()
            if account.isCodeSent {
                account.type(code: try await Mail.code(for: taken))
                #expect(await account.changeEmail() == false)
            }
            #expect(account.trouble?.failure == .account(.emailTaken))
            #expect(try await phone.session.account.me().email == email)
        }

        @Test("A04: the first password asks for a code when the sign-in is old, and opens the account from then on")
        func firstPasswordOfAll() async throws {
            let email = someone()
            let phone = Phone(), other = Phone()
            try await phone.signInWithCode(email)
            try await other.signInWithCode(email)
            let account = AccountModel(session: phone.session)
            await account.load()
            #expect(account.security == Security(hasPassword: false, recoveryCodeAt: nil))

            account.type(password: "password123")
            #expect(await account.savePassword() == false)
            #expect(account.trouble?.failure == .account(.tooCommon))
            #expect(try await phone.session.account.security().hasPassword == false)

            try Server.ageProofs()
            account.type(password: firstPassword)
            async let saving = account.savePassword()
            try await waits { account.gate.isOpen }
            #expect(account.gate.way == .code)
            await account.gate.act()
            account.gate.type(code: try await Mail.code(for: email))
            await account.gate.act()
            #expect(await saving)
            #expect(try await phone.session.account.security().hasPassword)
            // There was no password to lose, so the other phone stays.
            #expect(try await Server.accepts(other.tokens.read()))
            let third = Phone()
            await third.signIn(email, password: firstPassword)
            #expect(third.session.person?.id == phone.session.person?.id)
        }

        @Test("A05: a new password asks for the old one, ends the other phone and the emergency code, and replaces the old")
        func changedPassword() async throws {
            let (phone, email) = try await owner()
            let other = Phone()
            await other.signIn(email, password: firstPassword)
            let account = AccountModel(session: phone.session)
            await account.makeRecoveryCode()
            let emergency = try #require(account.recoveryCode)
            #expect(try await phone.session.account.security().recoveryCodeAt != nil)

            try Server.ageProofs()
            account.type(password: secondPassword)
            async let saving = account.savePassword()
            try await waits { account.gate.isOpen }
            account.gate.type(password: "uno que no es")
            await account.gate.act()
            #expect(account.gate.problem == .wrongPassword)
            #expect(try await Server.accepts(other.tokens.read()), "A wrong answer changed something.")
            try await confirm(account.gate, password: firstPassword)
            #expect(await saving)
            #expect(account.endedCode)

            #expect(try await phone.session.account.security() == Security(hasPassword: true, recoveryCodeAt: nil))
            #expect(try await Server.accepts(phone.tokens.read()))
            #expect(try await Server.accepts(other.tokens.read()) == false)
            let old = Phone(), byEmergency = Phone(), new = Phone()
            #expect(await old.signIn(email, password: firstPassword).problem == .wrongPassword)
            let recovery = SignInModel(session: byEmergency.session, email: email, recoveryCode: emergency, step: .recovery)
            await recovery.useRecoveryCode()
            #expect(recovery.problem == .wrongRecovery)
            await new.signIn(email, password: secondPassword)
            #expect(new.session.person?.id == phone.session.person?.id)
        }

        @Test("A06: a forgotten password is replaced with a code that works once, and everybody else is out")
        func forgotten() async throws {
            let (phone, email) = try await owner()
            let own = PinModel(session: phone.session, businessId: try phone.salon.businessId)
            own.type("4826")
            #expect(await own.save())

            let lost = Phone()
            let model = SignInModel(session: lost.session)
            model.turn(to: .forgot)
            model.type(email: email)
            await model.sendCode()
            #expect(model.step == .newPassword)
            let code = try await Mail.code(for: email)
            model.type(code: code)
            model.type(newPassword: "password123")
            await model.saveNewPassword()
            #expect(model.problem == .tooCommon)
            // A password that was not taken does not use up the code.
            model.type(newPassword: secondPassword)
            await model.saveNewPassword()
            #expect(lost.session.place == .arrival(.passwordChanged))
            #expect(lost.session.person?.id == phone.session.person?.id)

            #expect(try await Server.accepts(phone.tokens.read()) == false)
            #expect(try await lost.session.account.hasPin(at: try lost.salon.businessId) == false)
            let again = Phone()
            let second = SignInModel(session: again.session, email: email, code: code, newPassword: "ocho nubes blancas", step: .newPassword)
            await second.saveNewPassword()
            #expect(second.problem != nil)
            #expect(again.session.person == nil)
            let old = Phone(), new = Phone()
            #expect(await old.signIn(email, password: firstPassword).problem == .wrongPassword)
            await new.signIn(email, password: secondPassword)
            #expect(new.session.person?.id == phone.session.person?.id)
        }

        @Test("A06: asking for an email nobody has reads the same, and no letter is written")
        func forgottenByNobody() async throws {
            let email = someone("nadie")
            let model = SignInModel(session: Phone().session)
            model.turn(to: .forgot)
            model.type(email: email)
            await model.sendCode()
            #expect(model.step == .newPassword)
            #expect(model.problem == nil)
            model.type(code: "11111111")
            model.type(newPassword: firstPassword)
            await model.saveNewPassword()
            #expect(model.problem == .wrongCode)
            #expect(Mail.subjects(to: email).isEmpty)
        }

        @Test("A07: the emergency code opens the account once, ends the other sessions and takes the PIN with it")
        func emergencyCode() async throws {
            let (phone, email) = try await owner()
            let own = PinModel(session: phone.session, businessId: try phone.salon.businessId)
            own.type("4826")
            #expect(await own.save())
            let account = AccountModel(session: phone.session)
            await account.makeRecoveryCode()
            let code = try #require(account.recoveryCode)

            let lost = Phone()
            let model = SignInModel(session: lost.session, email: email, recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA", step: .recovery)
            await model.useRecoveryCode()
            #expect(model.problem == .wrongRecovery)
            #expect(try await Server.accepts(phone.tokens.read()))
            // Typed the way a person copies it from paper.
            model.type(recoveryCode: code.lowercased().replacingOccurrences(of: "-", with: " "))
            await model.useRecoveryCode()
            #expect(lost.session.place == .arrival(.recovered))
            #expect(lost.session.person?.id == phone.session.person?.id)

            #expect(try await Server.accepts(phone.tokens.read()) == false)
            #expect(try await lost.session.account.security().recoveryCodeAt == nil)
            #expect(try await lost.session.account.hasPin(at: try lost.salon.businessId) == false)
            let again = SignInModel(session: Phone().session, email: email, recoveryCode: code, step: .recovery)
            await again.useRecoveryCode()
            #expect(again.problem == .wrongRecovery)
        }
    }
}
