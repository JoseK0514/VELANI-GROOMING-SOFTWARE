import Foundation
import Testing
@testable import VelaniGroom

/// One after another: they share a server, its counters and its mail.
@Suite(.serialized)
enum LiveServer {}

extension LiveServer {
    /// A09 to A11, and signing out while the server is away.
    @MainActor
    @Suite("Devices")
    struct Devices {
        init() throws { try Server.forgetCounts() }

        /// The iPad on the counter, shared by the owner from it, with the names on it.
        private func counter(_ email: String, pin: String = "4826") async throws -> Phone {
            let counter = Phone("iPad del mostrador")
            await counter.signIn(email, password: firstPassword)
            let sharing = SharingModel(session: counter.session, salon: try counter.salon, name: "Mostrador")
            await sharing.load()
            #expect(sharing.devices == [])
            if sharing.needsPin { for length in 1...pin.count { sharing.pin.type(String(pin.prefix(length))) } }
            let personal = counter.tokens.read()
            await sharing.share()
            #expect(sharing.trouble == nil)
            #expect(counter.session.isShared)
            // Nobody's own account stays signed in on it.
            #expect(counter.tokens.read() == nil)
            #expect(try await Server.accepts(personal) == false)
            return counter
        }

        private func names(on phone: Phone) throws -> [StaffName] {
            guard case .choosing(let place) = phone.session.phase else { throw Missing.names }
            return place.staff
        }

        private func enter(_ pin: String, for name: String, on phone: Phone) async throws -> ChooserModel {
            let chooser = ChooserModel(session: phone.session)
            chooser.choose(try #require(names(on: phone).first { $0.name == name }))
            for digit in pin.compactMap(\.wholeNumberValue) { await chooser.type(digit) }
            return chooser
        }

        @Test("A09: a shared phone opens with a PIN and goes from one person to the next")
        func shared() async throws {
            let (own, email) = try await owner()
            let (_, luisEmail) = try await groomer(of: own)
            let counter = try await counter(email)
            #expect(try names(on: counter).map(\.hasPin).sorted { $0 && !$1 } == [true, false])

            let wrong = try await enter("1379", for: "Sonia Rosario", on: counter)
            #expect(wrong.problem == .wrongPin)
            #expect(counter.session.person == nil)
            _ = try await enter("4826", for: "Sonia Rosario", on: counter)
            #expect(counter.session.person?.session.isStaff == true)
            #expect(counter.session.person?.email == "")
            #expect(counter.session.place == .salon(try own.salon))

            let sonia = counter.tokens.read()
            await counter.session.switchPerson()
            #expect(counter.session.person == nil)
            #expect(try await Server.accepts(sonia) == false)

            // Luis has none yet. He signs in once with his email, makes one, and is in with it alone.
            let chooser = ChooserModel(session: counter.session)
            chooser.choose(try #require(names(on: counter).first { !$0.hasPin }))
            chooser.makePin()
            try await counter.signInWithCode(luisEmail)
            #expect(counter.session.place == .arrival(.makePin))
            let personal = counter.tokens.read()
            let luis = try #require(counter.session.pinSalon)
            let pin = PinModel(session: counter.session, businessId: luis.businessId)
            pin.type("7391")
            #expect(await pin.save())
            await counter.session.enterWithPin(memberId: luis.memberId, pin: "7391")
            #expect(counter.session.person?.session.isStaff == true)
            #expect(counter.session.place == .salon(luis))
            #expect(try await Server.accepts(personal) == false)
        }

        @Test("A09: an owner's PIN reads the salon and is refused what controls it")
        func ownersPin() async throws {
            let (_, email) = try await owner()
            let counter = try await counter(email)
            _ = try await enter("4826", for: "Sonia Rosario", on: counter)
            let salon = try counter.salon
            let setup = SetupModel(session: counter.session, salon: salon)
            await setup.load()
            let book = try #require(setup.book)
            #expect(setup.needsOwnSignIn && !setup.canEdit)

            // The page offers none of this. The server refuses it all the same.
            var settings = book.salon
            settings.name = "Otro nombre"
            #expect(await setup.save([.salon(settings)], as: .salon) == .notSaved)
            #expect(setup.trouble?.failure == .refused(.personalNeeded))
            let account = counter.session.account
            await #expect(throws: APIFailure.refused(.personalNeeded)) { _ = try await account.security() }
            await #expect(throws: APIFailure.refused(.personalNeeded)) { _ = try await account.sharedDevices(of: salon.businessId) }
            await #expect(throws: APIFailure.refused(.personalNeeded)) { try await account.setPin("1357", at: salon.businessId) }
            let version = try #require(counter.session.person?.version)
            await #expect(throws: APIFailure.self) { _ = try await account.setName("Otra Persona", version: version, idempotencyKey: freshId()) }
            await setup.load()
            #expect(setup.book?.salon.name == "Salón Patitas")

            await setup.signInWithOwnEmail()
            await counter.signIn(email, password: firstPassword)
            let own = SetupModel(session: counter.session, salon: try counter.salon)
            await own.load()
            #expect(await own.save([.salon(settings)], as: .salon) == .saved)
            #expect(own.book?.salon.name == "Otro nombre")
        }

        @Test("A09: five wrong PINs lock the person, and nobody else")
        func lockedPin() async throws {
            let (_, email) = try await owner()
            let counter = try await counter(email)
            for turn in 1...5 {
                let chooser = try await enter("1379", for: "Sonia Rosario", on: counter)
                #expect(chooser.problem?.isLock == (turn == 5))
                await chooser.back()
            }
            #expect(try names(on: counter).first?.lockedUntil.map { $0 > Date() } == true)
            let account = counter.session.account
            let memberId = try #require(names(on: counter).first?.memberId)
            await #expect(throws: APIFailure.self) { _ = try await account.signIn(memberId: memberId, pin: "4826") }
        }

        @Test("A09: an owner takes the device back, whoever is in it is out, and it forgets the salon")
        func removedByOwner() async throws {
            let (own, email) = try await owner()
            let counter = try await counter(email)
            _ = try await enter("4826", for: "Sonia Rosario", on: counter)
            let staff = counter.tokens.read()
            let sharing = SharingModel(session: own.session, salon: try own.salon)
            await sharing.load()
            let device = try #require(sharing.devices?.first)
            #expect(device.name == "Mostrador")
            #expect(await sharing.remove(device.id))
            #expect(try await own.session.account.sharedDevices(of: try own.salon.businessId) == [])
            #expect(try await Server.accepts(staff) == false)

            let again = await counter.reopened()
            try await waits { again.session.phase == .signedOut }
            #expect(again.session.note == .notShared)
            #expect(!again.session.isShared)
        }

        @Test("A09: a new password chosen on the shared phone says that the PIN is gone")
        func lostPin() async throws {
            let (_, email) = try await owner()
            let counter = try await counter(email)
            counter.session.openSignIn(toMakePin: false)
            let model = SignInModel(session: counter.session)
            model.turn(to: .forgot)
            model.type(email: email)
            await model.sendCode()
            model.type(code: try await Mail.code(for: email))
            model.type(newPassword: secondPassword)
            await model.saveNewPassword()
            #expect(counter.session.place == .arrival(.passwordChanged))
            #expect(counter.session.lostPin)
            await counter.session.switchPerson()
            #expect(try names(on: counter).map(\.hasPin) == [false])
        }

        @Test("A10: a phone stays signed in only when asked to, and one device ends without the rest")
        func devices() async throws {
            let (phone, email) = try await owner()
            let stays = Phone("iPhone de casa"), once = Phone("iPhone prestado")
            await stays.signIn(email, password: firstPassword)
            await once.signIn(email, password: firstPassword, stays: false)
            let model = DevicesModel(session: phone.session)
            await model.load()
            let home = try #require(model.others.first { $0.name == "iPhone de casa" })
            let borrowed = try #require(model.others.first { $0.name == "iPhone prestado" })
            #expect(model.devices?.count == 3)
            #expect(home.kind == .iphone && !home.isShared)
            #expect(try #require(home.staysUntil).timeIntervalSinceNow > 89 * 86_400)
            #expect(borrowed.staysUntil == nil)
            #expect(await stays.reopened().session.person?.email == email)

            #expect(await model.signOut(borrowed.id))
            #expect(try await phone.session.account.devices().map(\.id).contains(borrowed.id) == false)
            #expect(await once.reopened().session.phase == .signedOut)
            #expect(await stays.reopened().session.person?.email == email)
            // Ending it again changes nothing, and a device of somebody else is not theirs to end.
            #expect(await model.signOut(borrowed.id))
            let (stranger, _) = try await owner()
            let theirs = try #require(try await stranger.session.account.devices().first)
            _ = await model.signOut(theirs.id)
            #expect(try await Server.accepts(stranger.tokens.read()))
        }

        @Test("A11: signing out everywhere else says how many ended, and the next request of the other phone is refused")
        func everywhereElse() async throws {
            let (phone, email) = try await owner()
            let other = Phone(), third = Phone()
            await other.signIn(email, password: firstPassword)
            await third.signIn(email, password: firstPassword)
            let model = DevicesModel(session: phone.session)
            await model.load()
            #expect(await model.signOutOthers())
            #expect(model.ended == 2)
            #expect(try await phone.session.account.devices().map(\.isCurrent) == [true])

            // The other phone hears it from its next page.
            #expect(other.session.person != nil)
            let account = AccountModel(session: other.session)
            await account.load()
            #expect(account.failure == .signedOut)
            #expect(other.session.phase == .signedOut)
            #expect(other.tokens.read() == nil)
            #expect(await third.reopened().session.phase == .signedOut)
            // Nobody else is left to end.
            #expect(await model.signOutOthers())
            #expect(model.ended == 0)
        }

        @Test("Signing out while the server is away lets go at once, says so, and ends the session once it is back")
        func away() async throws {
            let (own, email) = try await owner()
            let road = try Road()
            try await road.open()
            let phone = Phone(server: road.address)
            await phone.signIn(email, password: firstPassword)
            #expect(phone.session.person?.email == email)
            let token = phone.tokens.read()

            road.close()
            await phone.session.signOut()
            #expect(phone.session.phase == .signedOut)
            #expect(phone.session.note == .notTold)
            #expect(phone.tokens.read() == nil)
            #expect(phone.owes)
            #expect(try await Server.accepts(token), "The server cannot know yet.")
            // The app closed and opened still says it, and still opens nothing.
            let again = await phone.reopened()
            #expect(again.session.phase == .signedOut)
            #expect(again.session.note == .notTold)

            try await road.open()
            defer { road.close() }
            await again.session.settleLeaving()
            #expect(again.session.note == nil)
            #expect(!again.owes)
            #expect(try await Server.accepts(token) == false)
            #expect(try await own.session.account.devices().count == 1)
        }
    }
}

/// The way from one phone to the server. Closed, nothing answers there.
@MainActor
private final class Road {
    let address: URL
    private let port = Int.random(in: 20_000..<30_000)
    private var process: Process?

    init() throws {
        address = try #require(URL(string: "http://localhost:\(port)"))
    }

    func open() async throws {
        let target = try #require(Server.address.port)
        process = try Server.run("node", "-e", """
        const net = require("node:net");
        net.createServer((from) => {
          const to = net.connect(\(target), "localhost");
          from.pipe(to).pipe(from);
          from.on("error", () => to.destroy());
          to.on("error", () => from.destroy());
        }).listen(\(port), "localhost");
        """)
        for _ in 0..<100 {
            if (try? await Server.answers(at: address)) != nil { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        Issue.record("The road to the server did not open")
    }

    func close() {
        process?.terminate()
        process?.waitUntilExit()
        process = nil
    }
}
