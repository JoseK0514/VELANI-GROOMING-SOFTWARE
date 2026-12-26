import AVFoundation
import Foundation
import HTTPTypes
import Testing
@testable import VelaniGroom

/// Clients, their pets and their files, against a salon that follows the server's rules.
private enum Sample {
    static let max = PetRow(id: "p-1", name: "Max", species: .dog, size: .large, alerts: [.bites])
    static let maria = ClientDetail(
        id: "c-1",
        name: "María Santiago",
        version: 1,
        contacts: [
            contact("k-1", "María Santiago", phone: "+17875550142"),
            ClientContact(
                id: "k-2", name: "Carlos Santiago", phone: "+17875550177", language: .en,
                isPrimary: false, mayPickUp: true, isEmergency: false, version: 3
            ),
        ],
        pets: [max],
        noShows: 1
    )
    static let maxInFull = PetDetail(
        pet: PetFacts(id: "p-1", clientId: "c-1", name: "Max", species: .dog, size: .large, weightGrams: 28_000, version: 2),
        alerts: [PetAlertRecord(id: "x-1", alert: PetAlert(code: .bites))],
        prices: [PetPrice(serviceId: "s-old", priceCents: 3000)],
        documents: [PetDocument(id: "d-1", kind: .vaccinationRecord, state: .submitted, addedAt: Fixture.morning)],
        required: [RequiredPaper(kind: .vaccinationRecord, state: .submitted)]
    )

    static let waiver = AgreementToSign(
        id: "g-1",
        name: TwoNames(en: "Grooming agreement", es: "Acuerdo de grooming"),
        isRequired: true,
        versionId: "v-2",
        text: TwoNames(en: "Words.", es: "Palabras.")
    )
    static let retired = AgreementToSign(
        id: "g-2", name: waiver.name, isRequired: true, isRetired: true, versionId: "w-1", text: waiver.text
    )

    static func signed(_ id: String, _ agreementId: String, _ versionId: String, daysAgo: Double) -> AgreementSignature {
        AgreementSignature(
            id: id, agreementId: agreementId, versionId: versionId, name: "María Santiago",
            at: Fixture.morning.addingTimeInterval(-daysAgo * 86_400)
        )
    }

    static func contact(_ id: String, _ name: String, phone: String) -> ClientContact {
        ClientContact(
            id: id, name: name, phone: phone, channel: .sms, language: .es,
            isPrimary: true, mayPickUp: true, isEmergency: false, version: 1
        )
    }

    static func named(_ id: String, _ name: String, phone: String = "+17875550100") -> ClientDetail {
        ClientDetail(id: id, name: name, version: 1, contacts: [contact("k-\(id)", name, phone: phone)], pets: [])
    }
}

@MainActor
private struct Setup {
    let api: ScriptedClients
    let session: Session
    let membership: Membership
    let facts: SalonFacts

    init(roles: Roles = Roles(owner: true), clients: [ClientDetail] = [Sample.maria], unpaid: [VisitDetail] = [], pageSize: Int = 50) {
        var membership = Fixture.salon
        membership.roles = roles
        let salon = ScriptedSalon(locations: [Fixture.sanJuan], staff: [Fixture.kiara, Fixture.sonia], visits: unpaid)
        api = ScriptedClients(.init(
            clients: clients,
            pets: [Sample.maxInFull],
            visits: ["c-1": [
                Fixture.visit("a-1", .completed, minutes: -60 * 24 * 40),
                Fixture.visit("a-2", .noShow, minutes: -60 * 24 * 10),
                Fixture.visit("a-3", .inProgress),
                Fixture.visit("a-4", .scheduled, minutes: 60 * 24 * 7),
            ]],
            photos: ["p-1": [1, 2, 3].map {
                PetPhoto(id: "f-\($0)", kind: .condition, at: Fixture.morning.addingTimeInterval(Double(-$0) * 86_400))
            }],
            signatures: ["c-1": [
                Sample.signed("n-3", "g-1", "v-2", daysAgo: 5),
                Sample.signed("n-2", "g-2", "w-1", daysAgo: 50),
                Sample.signed("n-1", "g-1", "v-1", daysAgo: 90),
            ]],
            agreements: [Sample.waiver, Sample.retired],
            pageSize: pageSize,
            salon: salon
        ))
        let account = ScriptedAccount(person: Fixture.person(salons: [membership]))
        session = Session(
            account: account,
            salon: salon,
            desk: Desk(payments: ScriptedPayments(salon, me: membership.memberId, isOwner: roles.owner), clients: api),
            tokens: MemoryTokenStore(token: "stored-token"),
            defaults: Fixture.defaults(),
            phase: .signedIn(account.person)
        )
        self.membership = membership
        facts = SalonFacts(session: session, salon: membership)
    }

    func newClient(_ change: (inout ClientDraft) -> Void = { _ in }) -> NewClientModel {
        var draft = ClientDraft()
        draft.name = "Elena Cruz"
        draft.phone = "787 555 0184"
        draft.pet = PetDraft(name: "Toby", species: .dog, size: .small)
        change(&draft)
        return NewClientModel(session: session, salon: membership, draft: draft)
    }

    func client(now: @escaping () -> Date = { Fixture.morning }) async -> ClientModel {
        let model = ClientModel(session: session, salon: membership, clientId: "c-1", facts: facts, now: now)
        await model.load()
        return model
    }

    func pet() async -> PetModel {
        let model = PetModel(session: session, salon: membership, petId: "p-1", facts: facts, now: { Fixture.morning })
        await model.load()
        return model
    }

    func file() async -> FileModel {
        let model = FileModel(session: session, salon: membership, purpose: .document, redraw: { _, _ in nil })
        await model.choose(Data(count: 100), type: "image/jpeg")
        return model
    }
}

@Suite("What staff type about a client")
struct ClientsFormsTests {
    @Test("A phone number is kept the way the server wants it")
    func phone() {
        #expect(ClientEntry.phoneNumber("787-555-0142") == "+17875550142")
        #expect(ClientEntry.phoneNumber("(787) 555-0142") == "+17875550142")
        #expect(ClientEntry.phoneNumber("1 787 555 0142") == "+17875550142")
        #expect(ClientEntry.phoneNumber("+34 600 555 010") == "+34600555010")
        #expect(ClientEntry.phoneNumber("555-0142") == nil)
        #expect(ClientEntry.phoneNumber("087 555 0142") == nil)
        #expect(ClientEntry.phoneNumber("") == nil)
    }

    @Test("What was searched starts the form, as a phone number or a name")
    func draftFromSearch() {
        #expect(ClientDraft(search: "787 555 01").phone == "787 555 01")
        #expect(ClientDraft(search: "787 555 01").name == "")
        #expect(ClientDraft(search: " Elena ").name == "Elena")
        #expect(ClientDraft(search: "").language == .es)
    }

    @Test("Messages need the phone or the email they go to")
    func channel() {
        var draft = ContactDraft(nil, language: .es)
        draft.name = "Ana"
        draft.channel = .whatsapp
        #expect(draft.problems == [.channel])
        draft.phone = "787"
        #expect(draft.problems == [.phone])
        draft.phone = "7875550163"
        #expect(draft.fields?.phone == "+17875550163")
        draft.phone = ""
        draft.channel = .email
        draft.email = "ana"
        #expect(draft.problems == [.email])
        draft.email = "ana@rivera.example"
        #expect(draft.problems == [])
    }

    @Test("Pounds and dollars become grams and cents, and anything else is refused")
    func numbers() {
        #expect(ClientEntry.grams(pounds: "62") == 28_123)
        #expect(ClientEntry.grams(pounds: "7,5") == 3402)
        #expect(ClientEntry.grams(pounds: "heavy") == nil)
        #expect(ClientEntry.grams(pounds: "0") == nil)
        #expect(ClientEntry.cents(dollars: "45") == 4500)
        #expect(ClientEntry.cents(dollars: "$45.5") == 4550)
        #expect(ClientEntry.cents(dollars: "45.505") == nil)
        #expect(ClientEntry.cents(dollars: "-4") == nil)
    }

    @Test("A weight nobody touched goes back as it was, and an empty field is cleared")
    func weight() {
        var pet = Sample.maxInFull.pet
        pet.breed = "Goldendoodle"
        var draft = PetFactsDraft(pet, language: .es)
        #expect(draft.pounds == "61.7")
        draft.breed = " "
        let fields = draft.fields(before: pet, today: "2026-12-24")
        #expect(fields?.weightGrams == 28_000)
        #expect(fields != nil && fields?.breed == nil)
        draft.pounds = "50"
        #expect(draft.fields(before: pet, today: "2026-12-24")?.weightGrams == 22_680)
    }

    @Test("No pet is born after today")
    func birthDate() {
        var draft = PetFactsDraft(Sample.maxInFull.pet, language: .es)
        draft.birthDate = "2026-12-25"
        #expect(draft.problems(today: "2026-12-24") == [.birthDate])
        draft.birthDate = "2026-02-30"
        #expect(draft.problems(today: "2026-12-24") == [.birthDate])
        draft.birthDate = "2021-04-30"
        #expect(draft.problems(today: "2026-12-24") == [])
    }

    @Test("Saving prices keeps the ones for services that are not on screen")
    func prices() {
        let lines = [PriceLineDraft(serviceId: "s-1", dollars: "50"), PriceLineDraft(serviceId: "s-2")]
        #expect(PriceLineDraft.prices(lines, before: Sample.maxInFull.prices) == [
            PetPrice(serviceId: "s-old", priceCents: 3000),
            PetPrice(serviceId: "s-1", priceCents: 5000),
        ])
        #expect(PriceLineDraft.prices([PriceLineDraft(serviceId: "s-1", dollars: "a lot")], before: []) == nil)
    }

    @Test("An age is in months until two years, then in years")
    func age() {
        func age(_ birthDate: String, isApproximate: Bool = false) -> String {
            ClientWords.age(birthDate: birthDate, today: "2026-12-24", isApproximate: isApproximate)
        }
        let months = 17
        let years = 5
        #expect(age("2025-06-30") == String(localized: "\(months) months"))
        #expect(age("2021-04-30") == String(localized: "\(years) years"))
        let five = String(localized: "\(years) years")
        #expect(age("2021-04-30", isApproximate: true) == String(localized: "Around \(five)"))
    }
}

@MainActor
@Suite("The list of clients")
struct ClientListTests {
    @Test("Names go under their letter, with or without an accent")
    func letters() async {
        let setup = Setup(clients: [
            Sample.named("1", "Ángel Torres"), Sample.named("2", "Ana Rivera"), Sample.named("3", "3 Patas"), Sample.named("4", "Rosa Vélez"),
        ])
        let model = ClientListModel(session: setup.session, salon: setup.membership)
        await model.load()
        #expect(ClientListModel.letter(of: "Ángel") == "A")
        #expect(model.sections.map(\.letter) == ["A", "R", "#"])
        #expect(model.sections.first?.rows.map(\.name) == ["Ana Rivera", "Ángel Torres"])
    }

    @Test("The list reads page after page, and stops at the last one")
    func pages() async {
        let setup = Setup(clients: ["Ana", "Bea", "Carla", "Dina", "Eva"].map { Sample.named($0, $0) }, pageSize: 2)
        let model = ClientListModel(session: setup.session, salon: setup.membership)
        await model.load()
        #expect(model.rows?.count == 2)
        await model.loadMore()
        await model.loadMore()
        #expect(model.rows?.map(\.name) == ["Ana", "Bea", "Carla", "Dina", "Eva"])
        #expect(!model.hasMore)
        await model.loadMore()
        #expect(setup.api.searches.count == 3)
    }

    @Test("Reading the list again keeps every page that was on screen")
    func readAgain() async {
        let setup = Setup(clients: ["Ana", "Bea", "Carla", "Dina", "Eva"].map { Sample.named($0, $0) }, pageSize: 2)
        let model = ClientListModel(session: setup.session, salon: setup.membership)
        await model.load()
        await model.loadMore()
        await model.load()
        #expect(model.rows?.map(\.name) == ["Ana", "Bea", "Carla", "Dina"])
        #expect(model.hasMore)
        // Another search starts from its first page.
        model.search = "a"
        await model.load()
        #expect(model.rows?.count == 2)
    }

    @Test("A name is found with or without its accents", arguments: [
        ("Maria", "María Santiago"), ("munoz", "Rosa Muñoz"), ("muñoz", "Rosa Muñoz"), ("santiágo", "María Santiago"),
    ])
    func accents(search: String, name: String) async {
        let setup = Setup(clients: [Sample.maria, Sample.named("2", "Rosa Muñoz")])
        let model = ClientListModel(session: setup.session, salon: setup.membership, search: search)
        await model.load()
        #expect(model.rows?.map(\.name) == [name])
    }

    @Test("An answer to an older search never replaces a newer one")
    func older() async {
        let setup = Setup(clients: [Sample.maria, Sample.named("2", "Rosa Vélez")])
        let model = ClientListModel(session: setup.session, salon: setup.membership)
        setup.api.hold(.clients)
        model.search = "Rosa"
        let older = Task { await model.load() }
        while !model.isLoading { await Task.yield() }
        model.search = "Max"
        let newer = Task { await model.load() }
        for _ in 0..<20 { await Task.yield() }
        setup.api.release(.clients)
        await older.value
        await newer.value
        #expect(model.rows?.map(\.name) == ["María Santiago"])
        #expect(model.shownSearch == "Max")
    }

    @Test("A list that cannot be read again stays on screen")
    func stays() async {
        let setup = Setup()
        let model = ClientListModel(session: setup.session, salon: setup.membership)
        await model.load()
        setup.api.fail(.clients, with: .offline)
        await model.load()
        #expect(model.rows?.count == 1)
        #expect(model.failure == .offline)
    }
}

@MainActor
@Suite("A new client")
struct NewClientTests {
    @Test("The form needs a name, a phone number and a pet with its size")
    func needs() {
        let model = Setup().newClient()
        #expect(model.canSave)
        model.draft.pet.size = nil
        #expect(!model.canSave)
        model.draft.pet.size = .small
        model.draft.phone = "787"
        #expect(!model.canSave)
        #expect(model.isPhoneWrong)
    }

    @Test("A phone number that another client has shows who has it, and the new client can still be added")
    func samePhone() async {
        let model = Setup().newClient { $0.phone = "(787) 555-0177" }
        await model.checkPhone()
        #expect(model.matches.map(\.name) == ["María Santiago"])
        #expect(await model.save())
        #expect(model.created?.client.name == "Elena Cruz")
        #expect(model.created?.pet.name == "Toby")
    }

    @Test("Changing the phone number forgets the match")
    func forgets() async {
        let model = Setup().newClient { $0.phone = "7875550142" }
        await model.checkPhone()
        #expect(model.matches.count == 1)
        model.draft.phone = "787555014"
        #expect(model.matches == [])
    }

    @Test("The answers are saved after the client, for the contact who gave them")
    func answers() async {
        let setup = Setup()
        let model = setup.newClient {
            $0.messages = .yes
            $0.channel = .whatsapp
            $0.photos = .no
        }
        #expect(await model.save())
        let contact = model.created?.client.contacts.first
        #expect(contact?.channel == .whatsapp)
        #expect(setup.api.received.count == 4)
        let clientId = model.created?.client.id ?? ""
        func answer(_ kind: ConsentKind, _ granted: Bool, _ contactId: String?) -> ScriptedClients.Received.What {
            .change(.recordConsent(clientId: clientId, consent: kind, granted: granted, source: .inPerson, contactId: contactId))
        }
        #expect(setup.api.received.dropFirst().map(\.what) == [
            answer(.appointmentMessages, true, contact?.id),
            answer(.reportCardPhotos, false, nil),
            answer(.marketingPhotos, false, nil),
        ])
    }

    @Test("A question nobody asked records nothing")
    func notAsked() async {
        let setup = Setup()
        let model = setup.newClient()
        #expect(await model.save())
        #expect(setup.api.received.count == 1)
        #expect(model.created?.client.contacts.first?.channel == nil)
    }

    @Test("When an answer does not go through, the client stays saved and only the answers are sent again")
    func answersLeft() async {
        let setup = Setup()
        let model = setup.newClient {
            $0.messages = .yes
            $0.photos = .yes
        }
        setup.api.fail(.apply, with: .offline)
        #expect(await model.save() == false)
        #expect(model.created?.client.name == "Elena Cruz")
        #expect(model.sender.trouble == ClientsTrouble(work: .savingAnswers, failure: .offline))
        setup.api.succeed(.apply)
        #expect(await model.save())
        #expect(setup.api.calls.filter { $0 == .createClient }.count == 1)
        #expect(setup.api.received.count == 4)
    }

    @Test("A client whose answer was lost is not made twice, even when the form changed")
    func lostAnswer() async {
        let setup = Setup()
        let model = setup.newClient()
        setup.api.loseAnswers(1)
        #expect(await model.save() == false)
        #expect(model.created == nil)
        // It may be saved, so the form does not say it was not.
        #expect(model.sender.trouble?.notice.head == String(localized: "Not confirmed."))
        model.draft.name = "Elena Cruz Vega"
        #expect(await model.save())
        // The first try is the one that was saved.
        #expect(model.created?.client.name == "Elena Cruz")
    }

    @Test("A pet is added to a client once, however often it is sent")
    func pet() async {
        let setup = Setup()
        let model = NewPetModel(
            session: setup.session, salon: setup.membership, clientId: "c-1", draft: PetDraft(name: "Luna", species: .cat, size: .small)
        )
        setup.api.loseAnswers(1)
        #expect(await model.save() == false)
        #expect(await model.save())
        #expect(model.created?.name == "Luna")
        #expect(setup.api.received.first?.attempt == setup.api.received.last?.attempt)
        #expect(setup.api.detail(ofClient: "c-1")?.pets.map(\.name) == ["Max", "Luna"])
    }
}

@MainActor
@Suite("A client's page")
struct ClientPageTests {
    private func fields(_ contact: ClientContact, _ change: (inout ContactDraft) -> Void) throws -> ContactFields {
        var draft = ContactDraft(contact, language: .es)
        change(&draft)
        return try #require(draft.fields)
    }

    @Test("Visits to come are apart from past ones, the latest past visit first")
    func visits() async {
        let model = await Setup().client()
        #expect(model.coming.map(\.id) == ["a-3", "a-4"])
        #expect(model.past.map(\.id) == ["a-2", "a-1"])
    }

    @Test("A groomer reads the page and changes nothing")
    func groomer() async {
        let model = await Setup(roles: Roles(groomer: true)).client()
        #expect(model.client?.name == "María Santiago")
        #expect(!model.canEdit)
    }

    @Test("Who signed what is there when the page opens again")
    func signatures() async {
        let model = await Setup().client()
        #expect(model.toSign.map(\.id) == ["g-1"])
        #expect(model.signature(Sample.waiver)?.id == "n-3")
        // An agreement no longer in use, and a text that has changed since.
        #expect(model.earlierSignatures.map(\.id) == ["n-2", "n-1"])
    }

    @Test("A signature under an earlier text does not count for the one in force")
    func inForce() async throws {
        let setup = Setup()
        let model = await setup.client()
        let ticket = try await setup.api.openUpload("u-1", for: .signature, type: .png, size: 10, of: "b-1")
        try await setup.api.sendFile(Data(count: 10), to: ticket) { _ in }
        let sign = ClientsChange.sign(
            clientId: "c-1", versionId: "v-2", contactId: nil, name: "Carlos Santiago", language: .es, method: .onDevice, uploadId: "u-1"
        )
        try await setup.api.apply(sign, of: "b-1", attempt: Attempt(key: "n-4", at: Fixture.morning))
        model.tookSignature()
        await model.afterChange?.value
        #expect(model.signature(Sample.waiver)?.name == "Carlos Santiago")
        var next = Sample.waiver
        next.versionId = "v-3"
        #expect(model.signature(next) == nil)
        #expect(model.earlierSignatures.map(\.id) == ["n-3", "n-2", "n-1"])
    }

    @Test("Every signature is read, page after page, and a groomer asks for none")
    func everySignature() async {
        let model = await Setup(pageSize: 1).client()
        #expect(model.signatures.count == 3)
        let groomer = Setup(roles: Roles(groomer: true))
        let theirs = await groomer.client()
        #expect(!groomer.api.calls.contains(.signatures))
        #expect(theirs.signatures.isEmpty)
        #expect(theirs.restFailure == nil)
    }

    @Test("A contact that somebody else changed first is not overwritten")
    func conflict() async throws {
        let setup = Setup()
        let model = await setup.client()
        let carlos = model.contacts[1]
        var changed = Sample.maria
        changed.contacts[1].name = "Carlos S."
        changed.contacts[1].version = 4
        setup.api.set(changed)
        let edited = try fields(carlos) { $0.name = "Carlitos" }
        #expect(await model.save(edited, before: carlos) == false)
        #expect(model.sender.trouble?.notice.head == String(localized: "Already changed."))
        #expect(model.contacts[1].name == "Carlos S.")
    }

    @Test("The main contact cannot be removed until another one takes the place")
    func mainContact() async throws {
        let model = await Setup().client()
        let maria = try #require(model.primary)
        #expect(await model.remove(maria) == false)
        #expect(model.sender.trouble?.notice.detail == String(localized: "Make another person the main contact first."))
        let carlos = model.contacts[1]
        let edited = try fields(carlos) { $0.isPrimary = true }
        #expect(await model.save(edited, before: carlos))
        await model.afterChange?.value
        #expect(model.primary?.name == "Carlos Santiago")
    }

    @Test("The answer about messages is the main contact's, and the latest one counts")
    func answer() async throws {
        let clock = Clock()
        let model = await Setup().client(now: { clock.now })
        #expect(model.consent(.appointmentMessages) == nil)
        #expect(await model.answer(.appointmentMessages, granted: true, source: .phone))
        await model.afterChange?.value
        #expect(model.consent(.appointmentMessages)?.granted == true)
        #expect(model.consent(.appointmentMessages)?.source == .phone)
        #expect(model.consent(.appointmentMessages)?.contactId == "k-1")
        clock.now += 300
        #expect(await model.answer(.appointmentMessages, granted: false, source: .inPerson))
        await model.afterChange?.value
        #expect(model.consent(.appointmentMessages)?.granted == false)
        // Another main contact has not been asked.
        let carlos = model.contacts[1]
        let edited = try fields(carlos) { $0.isPrimary = true }
        #expect(await model.save(edited, before: carlos))
        await model.afterChange?.value
        #expect(model.consent(.appointmentMessages) == nil)
    }

    @Test("Merging moves everything to the client on screen")
    func merge() async throws {
        var twin = Sample.named("c-2", "Maria S.", phone: "+17875550142")
        twin.pets = [PetRow(id: "p-9", name: "Luna", species: .dog, size: .large)]
        let setup = Setup(clients: [Sample.maria, twin])
        let model = await setup.client()
        let found = try await model.duplicates()
        #expect(found.map(\.name) == ["Maria S."])
        let other = try #require(found.first)
        #expect(await model.takeOver(other))
        await model.afterChange?.value
        #expect(model.client?.pets.map(\.name) == ["Max", "Luna"])
        #expect(model.primary?.name == "María Santiago")
        #expect(setup.api.detail(ofClient: "c-2")?.mergedInto == "c-1")
    }

    @Test("What a client owes is added up, and moves with the client in a merge")
    func owes() async {
        var maria = Sample.maria
        maria.unpaid = [UnpaidVisit(id: "a-2", serviceDate: "2026-12-14", petName: "Max", dueCents: 3000)]
        var other = Sample.named("c-2", "Maria Santiago")
        other.unpaid = [UnpaidVisit(id: "a-9", serviceDate: "2026-10-01", petName: "Lola", dueCents: 1500)]
        let setup = Setup(clients: [maria, other])
        let model = await setup.client()
        #expect(ClientWords.owes(model.client?.unpaid) == String(localized: "Owes \("$30.00")"))
        #expect(await model.takeOver(ClientRow(id: other.id, name: other.name)))
        await model.afterChange?.value
        #expect(model.client?.unpaid?.map(\.petName) == ["Lola", "Max"])
        #expect(ClientWords.owes(model.client?.unpaid) == String(localized: "Owes \("$45.00")"))
        #expect(setup.api.detail(ofClient: "c-2")?.unpaid == [])
    }

    @Test("Nothing is said when nothing is owed, or to a groomer")
    func owesNothing() {
        #expect(ClientWords.owes([]) == nil)
        #expect(ClientWords.owes(nil) == nil)
    }

    @Test("The page no longer says a visit is owed once it was paid")
    func paid() async {
        var maria = Sample.maria
        maria.unpaid = [UnpaidVisit(id: "a-1", serviceDate: "2026-11-14", petName: "Max", dueCents: 4500)]
        let left = VisitDetail(
            visit: Fixture.visit("a-1", .completed, dueCents: 4500),
            contacts: [],
            events: [],
            acceptedTotalCents: 4500,
            missingAgreements: [],
            missingDocuments: []
        )
        let setup = Setup(clients: [maria], unpaid: [left])
        let model = await setup.client()
        #expect(model.client?.unpaid?.map(\.dueCents) == [4500])
        let visit = VisitModel(
            session: setup.session, salon: setup.membership, visitId: "a-1", detail: left,
            now: { Fixture.morning }, onChange: { _ in model.tookVisit() }
        )
        visit.payments.open(.takePayment, staff: [Fixture.kiara])
        visit.payments.change { $0.choice = .paid(.cash) }
        #expect(await visit.payments.finish() == .saved)
        await model.afterChange?.value
        #expect(model.client?.unpaid == [])
    }

    @Test("A change made right after another one starts from what the first one saved")
    func inOrder() async {
        let model = await Setup().client()
        #expect(await model.rename("María S."))
        #expect(await model.rename("María Santiago Vega"))
        await model.afterChange?.value
        #expect(model.client?.name == "María Santiago Vega")
    }

    @MainActor
    private final class Clock {
        var now = Fixture.morning
    }
}

@MainActor
@Suite("A pet's page")
struct PetPageTests {
    @Test("Someone who joined the salon can be chosen as the preferred groomer once Clients is opened again")
    func newGroomer() async throws {
        let setup = Setup()
        let salon = try #require(setup.session.salon as? ScriptedSalon)
        _ = await setup.pet()
        let marta = StaffMember(id: "m-9", name: "Marta Cruz", isGroomer: true)
        salon.set(locations: [Fixture.sanJuan], staff: [Fixture.kiara, Fixture.sonia, marta])
        _ = await setup.pet()
        #expect(setup.facts.staff == [Fixture.kiara, Fixture.sonia])
        setup.facts.renew()
        _ = await setup.pet()
        #expect(setup.facts.staff.last == marta)
        #expect(salon.calls.filter { $0 == .staff }.count == 2)
    }

    @Test("New photos belong to the latest visit that has begun")
    func photos() async {
        let model = await Setup().pet()
        #expect(model.latestVisit?.visitId == "a-3")
    }

    @Test("Every photo of the pet is listed, the newest first, page after page")
    func everyPhoto() async {
        let model = await Setup(pageSize: 2).pet()
        #expect(model.photos?.map(\.id) == ["f-1", "f-2"])
        await model.loadMorePhotos()
        #expect(model.photos?.map(\.id) == ["f-1", "f-2", "f-3"])
        #expect(!model.hasMorePhotos)
    }

    @Test("A photo added without a visit is on the page")
    func withoutVisit() async throws {
        let setup = Setup()
        let model = await setup.pet()
        let ticket = try await setup.api.openUpload("u-1", for: .photo, type: .jpeg, size: 10, of: "b-1")
        try await setup.api.sendFile(Data(count: 10), to: ticket) { _ in }
        let photo = ClientsChange.addPhoto(petId: "p-1", photo: .reportCard, uploadId: "u-1", visitId: nil)
        try await setup.api.apply(photo, of: "b-1", attempt: Attempt(key: "f-0", at: Fixture.morning))
        model.tookFile()
        await model.afterChange?.value
        #expect(model.photos?.first == PetPhoto(id: "f-0", kind: .reportCard, at: Fixture.morning))
    }

    @Test("An alert is offered once, except one the salon writes itself")
    func alerts() async {
        let model = await Setup().pet()
        #expect(!model.codesLeft.contains(.bites))
        #expect(model.codesLeft.contains(.other))
        #expect(await model.addAlert(.bites, detail: "", language: .es) == false)
        #expect(model.sender.trouble?.notice.detail == String(localized: "This pet already has that alert."))
    }

    @Test("Only an owner sets a pet's prices, and a groomer edits no facts")
    func roles() async {
        let owner = await Setup().pet()
        #expect(owner.canSetPrices)
        let desk = await Setup(roles: Roles(frontDesk: true)).pet()
        #expect(!desk.canSetPrices)
        #expect(desk.canEdit)
        let groomer = await Setup(roles: Roles(groomer: true)).pet()
        #expect(!groomer.canEdit)
    }

    @Test("A vaccination record is accepted with the date it expires")
    func review() async {
        let model = await Setup().pet()
        #expect(await model.acceptDocument("d-1", expiresOn: nil) == false)
        #expect(model.sender.trouble?.notice.detail == String(localized: "Write the date the record expires."))
        #expect(await model.acceptDocument("d-1", expiresOn: "2027-04-30"))
        await model.afterChange?.value
        #expect(model.detail?.documents.first?.state == .accepted)
        #expect(model.detail?.required.first?.state == .accepted)
    }

    @Test("A later answer about photos counts over an earlier one")
    func consent() async {
        let setup = Setup()
        let model = await setup.pet()
        #expect(!model.allows(.reportCardPhotos))
        var changed = Sample.maria
        changed.consents = [
            Consent(kind: .reportCardPhotos, granted: true, source: .inPerson, at: Fixture.morning.addingTimeInterval(60)),
            Consent(kind: .reportCardPhotos, granted: false, source: .inPerson, at: Fixture.morning),
        ]
        setup.api.set(changed)
        await model.load()
        #expect(model.allows(.reportCardPhotos))
    }
}

@MainActor
@Suite("Files")
struct ClientFilesTests {
    @Test("A file the server would refuse is drawn again smaller, or turned down with the reason")
    func ready() async {
        let photo = Data(count: 100)
        let drawn = ReadyFile(data: Data(count: 10), type: .jpeg)
        let small: ReadyFile.Redraw = { _, _ in Data(count: 10) }
        let none: ReadyFile.Redraw = { _, _ in nil }
        func make(
            _ data: Data, _ type: String, _ purpose: FilePurpose, _ redraw: ReadyFile.Redraw, limit: Int = ReadyFile.largest
        ) async -> Result<ReadyFile, FileRefusal> {
            await ReadyFile.make(data, type: type, for: purpose, limit: limit, redraw: redraw)
        }
        #expect(await make(photo, "image/jpeg", .photo, none) == .success(ReadyFile(data: photo, type: .jpeg)))
        #expect(await make(photo, "image/jpeg", .photo, small, limit: 50) == .success(drawn))
        #expect(await make(photo, "image/jpeg", .photo, none, limit: 50) == .failure(FileRefusal(.tooLarge)))
        #expect(await make(photo, "image/webp", .photo, small) == .success(drawn))
        #expect(await make(photo, "image/webp", .photo, none) == .failure(FileRefusal(.wrongType)))
        #expect(await make(photo, "image/heic", .photo, small) == .success(drawn))
        #expect(await make(photo, "image/heic", .photo, none) == .success(ReadyFile(data: photo, type: .heic)))
        #expect(await make(photo, "application/pdf", .document, none) == .success(ReadyFile(data: photo, type: .pdf)))
        #expect(await make(photo, "application/pdf", .document, none, limit: 50) == .failure(FileRefusal(.tooLarge)))
        #expect(await make(photo, "application/pdf", .photo, none) == .failure(FileRefusal(.wrongType)))
        #expect(await make(photo, "text/plain", .document, none) == .failure(FileRefusal(.wrongType)))
        #expect(await make(Data(), "image/jpeg", .photo, none) == .failure(FileRefusal(.unreadable)))
        #expect(ReadyFile.type("", name: "record.HEIC") == "image/heic")
    }

    private func document(_ uploadId: String) -> ClientsChange {
        .addDocument(petId: "p-1", document: .vaccinationRecord, uploadId: uploadId, label: nil, expiresOn: nil)
    }

    @Test("A file is sent first, and then the record that keeps it")
    func order() async {
        let setup = Setup()
        let model = await setup.file()
        #expect(model.step == .ready)
        #expect(await model.send(document))
        #expect(model.step == .saved)
        #expect(setup.api.calls == [.openUpload, .sendFile, .apply])
    }

    @Test("When the connection drops the file stays, and trying again finishes it")
    func dropped() async {
        let setup = Setup()
        let model = await setup.file()
        setup.api.fail(.sendFile, with: .noAnswer)
        #expect(await model.send(document) == false)
        #expect(model.step == .failed)
        #expect(model.file != nil)
        // The file never arrived whole, so nothing was saved.
        #expect(!model.maybeSaved)
        setup.api.succeed(.sendFile)
        #expect(await model.send(document))
        // The address still worked, so it was asked for once.
        #expect(setup.api.opened.count == 1)
    }

    @Test("A file that arrived is not sent again when only its record failed")
    func recordOnly() async {
        let setup = Setup()
        let model = await setup.file()
        setup.api.loseAnswers(1)
        #expect(await model.send(document) == false)
        #expect(model.maybeSaved)
        #expect(model.progress(.addingDocument).notice == .notConfirmed)
        #expect(await model.send(document))
        #expect(setup.api.calls.filter { $0 == .sendFile }.count == 1)
        #expect(setup.api.received.first?.attempt == setup.api.received.last?.attempt)
        #expect(setup.api.detail(ofPet: "p-1")?.documents.count == 2)
    }

    @Test("A file the server cannot find goes up again from the start")
    func again() async {
        let setup = Setup()
        let model = await setup.file()
        setup.api.fail(.apply, with: .invalid(fields: ["uploadId"]))
        #expect(await model.send(document) == false)
        setup.api.succeed(.apply)
        #expect(await model.send(document))
        #expect(Set(setup.api.opened).count == 2)
    }
}

@Suite("Client calls")
struct LiveClientsTests {
    private static let attempt = Attempt(key: "0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11", at: Date(timeIntervalSince1970: 1_798_117_500))

    private func live(_ answer: StubTransport.Answer) -> (LiveClients, StubTransport) {
        let transport = StubTransport(answer)
        return (LiveClients(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    /// Sends one change and returns the request that left. The answer does not matter here.
    private func request(_ change: ClientsChange) async throws -> StubTransport.Sent {
        let (clients, transport) = live(.json(500, "{}"))
        await #expect(throws: APIFailure.self) { try await clients.apply(change, of: "b-1", attempt: Self.attempt) }
        return try #require(await transport.sent.first)
    }

    private func address(_ sent: StubTransport.Sent) -> String {
        "\(sent.request.method.rawValue) \(sent.request.path ?? "")"
    }

    @Test("Each change goes to its own address, and a new record is named by the try")
    func addresses() async throws {
        let merge = try await request(.mergeClient(clientId: "c-2", intoId: "c-1"))
        #expect(address(merge).hasSuffix("/businesses/b-1/customers/c-2/merge"))
        #expect(merge.json as? [String: String] == ["intoCustomerId": "c-1"])
        let remove = try await request(.removeAlert(petId: "p-1", alertId: "x-1"))
        #expect(address(remove).hasSuffix("/businesses/b-1/pets/p-1/alerts/x-1/remove"))
        let refuse = try await request(.refuseDocument(documentId: "d-1", reason: "Blurry"))
        #expect(address(refuse).hasSuffix("/businesses/b-1/documents/d-1/review"))
        #expect(refuse.json as? [String: String] == ["decision": "rejected", "rejectionReason": "Blurry"])
        let photo = try await request(.addPhoto(petId: "p-1", photo: .condition, uploadId: "u-1", visitId: "a-1"))
        #expect(photo.json as? [String: String] == [
            "id": Self.attempt.key,
            "kind": "condition",
            "uploadId": "u-1",
            "takenAt": "2026-12-24T13:05:00.000Z",
            "appointmentId": "a-1",
        ])
    }

    @Test("A cleared field is sent as nothing, so the server forgets it")
    func cleared() async throws {
        var draft = ContactDraft(Sample.maria.contacts[0], language: .es)
        draft.email = ""
        draft.channel = nil
        let contact = try #require(draft.fields)
        let edited = try await request(.editContact(clientId: "c-1", contactId: "k-1", version: 1, contact: contact)).json
        #expect(edited["email"] is NSNull)
        #expect(edited["channel"] is NSNull)
        #expect(edited["phone"] as? String == "+17875550142")

        // Taking a contact away says nothing about their phone.
        let removed = try await request(.removeContact(clientId: "c-1", contactId: "k-1", version: 1)).json
        #expect(removed.keys.sorted() == ["archived", "version"])

        let max = Sample.maxInFull.pet
        let pet = try #require(PetFactsDraft(max, language: .es).fields(before: max, today: "2026-12-24"))
        let facts = try await request(.editPet(petId: "p-1", version: 2, pet: pet)).json
        #expect(facts["breed"] is NSNull)
        #expect(facts["preferencesLanguage"] == nil)

        let prices = try await request(.setPrices(petId: "p-1", prices: [PetPrice(serviceId: "s-1", priceCents: 5000)]))
        #expect(address(prices).hasPrefix("PUT "))
        let line = try #require((prices.json["prices"] as? [[String: Any]])?.first)
        #expect(line["durationMinutes"] is NSNull)
        #expect((line["priceCents"] as? NSNumber)?.intValue == 5000)
    }

    @Test("The unpaid visits come with the client, and are missing for a groomer")
    func unpaid() async throws {
        func answer(_ unpaid: String) -> StubTransport.Answer {
            .json(200, #"{"id":"c-1","name":"Ana","archivedAt":null,"mergedIntoId":null,"version":1,"contacts":[],"pets":[],"noShowCount":0,"consents":[],"unpaidVisits":"# + unpaid + "}")
        }
        let visits = #"[{"appointmentId":"a-1","serviceDate":"2026-12-14","petName":"Max","dueCents":4500}]"#
        let expected = [UnpaidVisit(id: "a-1", serviceDate: "2026-12-14", petName: "Max", dueCents: 4500)]
        #expect(try await live(answer(visits)).0.client("c-1", of: "b-1").unpaid == expected)
        #expect(try await live(answer("null")).0.client("c-1", of: "b-1").unpaid == nil)
        let booking = LiveBooking(client: Backend.client(token: { "token-123" }, transport: StubTransport(answer(visits))))
        #expect(try await booking.household("c-1", of: "b-1").unpaid == expected)
    }

    @Test("The search and the page go in the address, and empty ones are left out")
    func search() async throws {
        let answer = #"{"items":[{"id":"c-1","name":"Ana","archivedAt":null,"primaryContact":null,"pets":[]}],"nextCursor":null}"#
        let (clients, transport) = live(.json(200, answer))
        let page = try await clients.clients(matching: "Ana & Max", after: "next", of: "b-1")
        _ = try await clients.clients(matching: "", after: nil, of: "b-1")
        #expect(page == ListPage(items: [ClientRow(id: "c-1", name: "Ana")], next: nil))
        let paths = await transport.sent.map { $0.request.path ?? "" }
        #expect(paths.first?.hasSuffix("/businesses/b-1/customers?search=Ana%20%26%20Max&cursor=next") == true)
        #expect(paths.last?.hasSuffix("/businesses/b-1/customers") == true)
    }
}

@Suite("The camera")
struct CameraDoorTests {
    private func way(_ status: AVAuthorizationStatus, says yes: Bool = false) async -> CameraDoor.Way {
        await CameraDoor(status: { status }, ask: { yes }).open()
    }

    @Test("It opens for a person who said yes, before or just now")
    func opens() async {
        #expect(await way(.authorized) == .camera)
        #expect(await way(.notDetermined, says: true) == .camera)
    }

    @Test("A no always leads to how to turn it on, also the first time and when the phone does not allow it")
    func isOff() async {
        #expect(await way(.notDetermined, says: false) == .isOff)
        #expect(await way(.denied) == .isOff)
        #expect(await way(.restricted) == .isOff)
    }

    @Test("Only the first time asks")
    func asksOnce() async {
        await confirmation(expectedCount: 0) { asked in
            _ = await CameraDoor(status: { .denied }, ask: { asked(); return true }).open()
        }
    }
}

@Suite("Whose pet it is")
@MainActor
struct WhosePetTests {
    @Test("Two pets with the same name open with their own client's name, before anything is read")
    func sameName() async throws {
        let setup = Setup(clients: [
            ClientDetail(id: "c-1", name: "María Santiago", version: 1, contacts: [], pets: [Sample.max]),
            ClientDetail(id: "c-9", name: "Rosa Vélez", version: 1, contacts: [], pets: [PetRow(id: "p-9", name: "Max", species: .dog, size: .small)]),
        ])
        let shelf = ClientsShelf(session: setup.session, salon: setup.membership, start: nil)
        await shelf.list.load()
        #expect(shelf.pet("p-1", of: "c-1").knownClient == "María Santiago")
        #expect(shelf.pet("p-9", of: "c-9").knownClient == "Rosa Vélez")
        #expect(shelf.pet("p-9", of: "c-9").known?.name == "Max")
    }
}

@Suite("The options of a contact")
@MainActor
struct ContactWayTests {
    private func carlos(phone: String? = "+17875550177", email: String? = "carlos@santiago.example", channel: ContactChannel? = .sms) -> ClientContact {
        ClientContact(id: "k-1", name: "Carlos", phone: phone, email: email, channel: channel, language: .en, isPrimary: false, mayPickUp: true, isEmergency: true, version: 1)
    }

    @Test("Calling, writing and copying the number come in one order, each only when it applies")
    func order() {
        let ways = ContactWay.all(for: carlos())
        #expect(ways == [.call("+17875550177"), .text("+17875550177"), .email("carlos@santiago.example"), .copyNumber("+17875550177")])
        #expect(ways.map { $0.address?.absoluteString } == ["tel:+17875550177", "sms:+17875550177", "mailto:carlos@santiago.example", nil])
        #expect(ContactWay.all(for: carlos(phone: nil)) == [.email("carlos@santiago.example")])
        #expect(ContactWay.all(for: carlos(phone: nil, email: nil)).isEmpty)
    }

    @Test("A person who chose WhatsApp is written to there")
    func whatsApp() {
        let ways = ContactWay.all(for: carlos(email: nil, channel: .whatsapp))
        #expect(ways == [.call("+17875550177"), .whatsApp("+17875550177"), .copyNumber("+17875550177")])
        #expect(ways[1].address?.absoluteString == "https://wa.me/17875550177")
    }

    @Test("What cannot be opened is copied the way it is shown")
    func copies() {
        #expect(ContactWay.call("+17875550177").written == "(787) 555-0177")
        #expect(ContactWay.email("carlos@santiago.example").written == "carlos@santiago.example")
        #expect(ContactWay.call("+17875550177").copied != ContactWay.email("carlos@santiago.example").copied)
    }
}
