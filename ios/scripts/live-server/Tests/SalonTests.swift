import Foundation
import Testing
@testable import VelaniGroom

extension LiveServer {
    /// Joining a salon, leaving it, closing it and deleting the account.
    @MainActor
    @Suite("Joining and leaving")
    struct JoiningAndLeaving {
        init() throws { try Server.forgetCounts() }

        private func members(of phone: Phone) async throws -> [TeamMember] {
            let salon = try phone.salon
            return try await phone.session.desk.setup.book(of: salon.businessId) { _ in "2026-12-26" }.members
        }

        private func status(of name: String, for phone: Phone) async throws -> MemberStatus? {
            try await members(of: phone).first { $0.name == name }?.status
        }

        @Test("An invitation waits for its answer, and accepting it opens the salon")
        func accepts() async throws {
            let (own, _) = try await owner()
            let (luis, email) = try await invited(by: own)
            #expect(Mail.subjects(to: email).contains { $0.contains("Salón Patitas") })
            guard case .invitation(let invitation)? = luis.session.place else { throw Missing.invitation }
            #expect(invitation.businessName == "Salón Patitas")
            #expect(invitation.inviterName == "Sonia Rosario")
            #expect(try await status(of: "Luis Vega", for: own) == .invited)
            let reader = luis.session.salon
            let businessId = invitation.businessId
            await #expect(throws: APIFailure.self) { _ = try await reader.locations(of: businessId) }

            await InvitationModel(session: luis.session).accept(invitation)
            #expect(luis.session.person?.invitations == [])
            #expect(try luis.salon.roles == Roles(groomer: true))
            #expect(try await status(of: "Luis Vega", for: own) == .active)
            #expect(try await luis.session.salon.locations(of: businessId).count == 1)
        }

        @Test("An invitation that was turned down or taken back opens nothing")
        func declines() async throws {
            let (own, _) = try await owner()
            let (luis, _) = try await invited(by: own)
            guard case .invitation(let invitation)? = luis.session.place else { throw Missing.invitation }
            await InvitationModel(session: luis.session).decline(invitation)
            #expect(luis.session.place == .noSalon)
            #expect(luis.session.declined == invitation)
            // Answered already, so the page shows what the server has now.
            let late = InvitationModel(session: luis.session)
            await late.accept(invitation)
            #expect(luis.session.person?.salons == [])
            #expect(try await luis.session.account.me().invitations == [])

            let (ana, _) = try await invited("Ana Rivera", by: own)
            guard case .invitation(let taken)? = ana.session.place else { throw Missing.invitation }
            let setup = SetupModel(session: own.session, salon: try own.salon)
            await setup.load()
            #expect(await setup.remove(try #require(setup.book?.members.first { $0.name == "Ana Rivera" })) == .saved)
            await InvitationModel(session: ana.session).accept(taken)
            #expect(ana.session.place == .noSalon)
        }

        @Test("Inviting an owner asks who it is, and goes on with the same invitation")
        func invitesOwner() async throws {
            let (own, _) = try await owner()
            let setup = SetupModel(session: own.session, salon: try own.salon)
            await setup.load()
            let book = try #require(setup.book)
            var draft = InviteDraft(at: try #require(book.locations.first), newId: freshId)
            draft.name = "Nora Díaz"
            draft.email = someone("nora")
            draft.roles = Roles(owner: true)
            try Server.ageProofs()
            let plan = draft.plan(book)
            async let first = setup.save(plan, as: .invite)
            try await waits { setup.gate.isOpen }
            setup.gate.cancel()
            #expect(await first == .notSaved)
            #expect(try await status(of: "Nora Díaz", for: own) == nil)
            async let second = setup.save(plan, as: .invite)
            try await confirm(setup.gate, password: firstPassword)
            #expect(await second == .saved)
            let nora = try #require(try await members(of: own).first { $0.name == "Nora Díaz" })
            #expect(nora.roles.owner && nora.invitationSentAt != nil)
        }

        @Test("Leaving a salon ends its access at once and keeps the account, and its only owner may not")
        func leaves() async throws {
            let (own, _) = try await owner()
            let (luis, email) = try await groomer(of: own)
            let salon = try luis.salon
            let alone = LeavingModel(session: own.session)
            #expect(await alone.leave(salon.businessId) == false)
            #expect(alone.trouble?.failure == .account(.onlyOwner))

            #expect(await LeavingModel(session: luis.session).leave(salon.businessId))
            #expect(luis.session.place == .noSalon)
            #expect(try await luis.session.account.me().email == email)
            let reader = luis.session.salon
            await #expect(throws: APIFailure.self) { _ = try await reader.locations(of: salon.businessId) }
            #expect(try await status(of: "Luis Vega", for: own) != .active)
        }

        @Test("Closing a salon takes everybody out of it, and its owner opens it again with everyone in")
        func closes() async throws {
            let (own, _) = try await owner()
            let (luis, _) = try await groomer(of: own)
            let salon = try own.salon
            let model = LeavingModel(session: own.session)
            await model.readClosure(of: salon.businessId)
            #expect(model.closure?.otherMembers == 1)
            model.type(name: "Otro salón")
            #expect(await model.close(salon.businessId, name: salon.businessName) == false)
            let account = own.session.account
            await #expect(throws: APIFailure.self) {
                _ = try await account.closeSalon(salon.businessId, name: "Otro salón", idempotencyKey: freshId())
            }
            #expect(try await account.me().salons.count == 1)
            model.type(name: "salón patitas")
            #expect(await model.close(salon.businessId, name: salon.businessName))
            #expect(try #require(model.closed).until > Date())
            await model.refreshPerson()
            #expect(own.session.place == .noSalon)
            #expect(own.session.person?.closedSalons.map(\.businessId) == [salon.businessId])

            // Luis hears it from the next thing his phone asks, whichever page that is.
            #expect(try luis.salon.businessId == salon.businessId)
            _ = try? await luis.session.salon.locations(of: salon.businessId)
            try await waits { luis.session.place == .noSalon }
            #expect(luis.session.closedName == "Salón Patitas")
            #expect(luis.session.person?.closedSalons == [])
            let his = luis.session.account
            await #expect(throws: APIFailure.self) { _ = try await his.reopenSalon(salon.businessId) }

            #expect(await AccountModel(session: own.session).reopen(salon.businessId))
            #expect(own.session.person?.salons == [salon])
            #expect(own.session.person?.closedSalons == [])
            #expect(try await his.me().salons.count == 1)
            #expect(try await luis.session.salon.locations(of: salon.businessId).count == 1)
        }

        @Test("An only owner hands the salon over before the account can go, and then nothing of it opens")
        func deletes() async throws {
            let (own, email) = try await owner()
            let (luis, _) = try await groomer(of: own)
            let salon = try own.salon
            let model = LeavingModel(session: own.session)
            await model.load()
            #expect(model.undecided.map(\.businessId) == [salon.businessId])
            #expect(!model.canDelete)
            let account = own.session.account
            await #expect(throws: APIFailure.account(.onlyOwner)) { try await account.deleteAccount(idempotencyKey: freshId()) }

            await model.readPeople(of: salon.businessId)
            #expect(model.people?.map(\.name) == ["Luis Vega"])
            #expect(await model.makeOwner(of: salon.businessId))
            #expect(model.canDelete)
            #expect(try await luis.session.account.me().salons.first?.roles.owner == true)

            let token = own.tokens.read()
            try Server.ageProofs()
            async let deleting: Void = model.deleteAccount()
            try await confirm(model.gate, password: firstPassword)
            await deleting
            #expect(own.session.phase == .goodbye)
            #expect(own.tokens.read() == nil)
            #expect(try await Server.accepts(token) == false)
            #expect(await Phone().signIn(email, password: firstPassword).problem == .wrongPassword)
            #expect(try await luis.session.account.me().salons.count == 1)
            // The same email starts again from nothing.
            let fresh = Phone()
            try await fresh.signInWithCode(email)
            #expect(fresh.session.place == .noSalon)
            #expect(fresh.session.person?.name == "")
        }
    }
}
