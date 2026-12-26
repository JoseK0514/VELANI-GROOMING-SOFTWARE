#if DEBUG
import SwiftUI

/// Clients, their pets and their files, in every state. The web app shows the same ones by the same names.
@MainActor
enum ClientsScenes {
    static let all: [String: () -> AnyView] = [
        // The list
        "clients": { scene() },
        "clientsLoading": { scene(waiting: [.clients]) },
        "clientsEmpty": { scene(isEmpty: true) },
        "clientsNoMatch": { scene(search: "Canela") },
        "clientsOffline": { scene(fails: [.clients: .offline]) },
        "clientsGroomerEmpty": { scene(as: DebugScene.groomerOnly, isEmpty: true) },
        // A new client
        "clientsNew": { scene(form: ClientDraft()) },
        "clientsNewSamePhone": { scene(form: elena(phone: "787 555 0142")) },
        "clientsNewSaving": { scene(form: elena(), formWorking: .addingClient) },
        "clientsNewSaved": { scene(form: elena(), done: String(localized: "\("Elena Cruz Vega") is a client now")) },
        "clientsNewNotConfirmed": { scene(form: elena(), formTrouble: .noAnswer) },
        "clientsNewAnswersLeft": { scene(form: elena(), answersLeft: true) },
        // A client's page
        "clientsClient": { scene(maria) },
        "clientsClientEnd": { atPart(scene(maria), 0.62) },
        "clientsClientLoading": { scene(maria, waiting: [.client]) },
        "clientsClientGroomer": { scene(maria, as: DebugScene.groomerOnly) },
        "clientsOwes": { scene(maria, owes: true) },
        "clientsOwesMany": { scene([.client(SampleClients.long.id)], owes: true) },
        "clientsLongNames": { scene([.client(SampleClients.long.id)]) },
        "clientsContact": { scene(maria, client: .contact(SampleClients.carlos)) },
        "clientsContactSaving": { scene(maria, client: .contact(SampleClients.carlos), working: .savingContact) },
        "clientsContactSaved": { scene(maria, client: .contact(SampleClients.carlos), done: String(localized: "Contact saved")) },
        "clientsAnswer": { scene(maria, client: .consent(.marketingMessages)) },
        "clientsSign": { scene(maria, client: .sign(SampleClients.waiver)) },
        "clientsSigned": {
            scene(maria, client: .sign(SampleClients.waiver), done: String(localized: "Signed by \(SampleClients.maria.name)"))
        },
        "clientsSignDot": { signing([[CGPoint(x: 150, y: 80)]]) },
        "clientsSignDrawn": { signing([[CGPoint(x: 40, y: 90), CGPoint(x: 110, y: 40), CGPoint(x: 160, y: 120), CGPoint(x: 250, y: 60)]]) },
        "clientsMerge": { scene([.client(SampleClients.twin.id)], client: .merge) },
        // A pet's page
        "clientsPet": { scene(max) },
        "clientsPetEnd": { atPart(scene(max), 0.55) },
        "clientsPetLoading": { scene(max, waiting: [.pet]) },
        "clientsPetNew": { scene(maria + [.pet(client: SampleClients.maria.id, pet: SampleClients.lola.id)]) },
        "clientsPetGroomer": { scene(max, as: DebugScene.groomerOnly) },
        "clientsPetLongNames": {
            scene([.client(SampleClients.long.id), .pet(client: SampleClients.long.id, pet: SampleClients.princesa.id)])
        },
        "clientsPetEdit": { scene(max, pet: .facts) },
        "clientsAlert": { scene(max, pet: .alert) },
        "clientsAlertRemoving": { scene(max, pet: .removeAlert(SampleClients.bites), working: .removingAlert) },
        "clientsAlertRemoved": { scene(max, pet: .removeAlert(SampleClients.bites), done: String(localized: "Alert removed")) },
        "clientsPrices": { scene(max, pet: .prices) },
        "clientsReview": { scene(max, pet: .review(SampleClients.submitted)) },
        "clientsPaper": { scene(max, as: DebugScene.groomerOnly, pet: .paper(SampleClients.submitted)) },
        // Files
        "clientsDocument": { scene(max, file: .document) { file($0, .document, record) } },
        "clientsDocumentSending": { scene(max, file: .document) { file($0, .document, record, step: .sending, progress: 0.6) } },
        "clientsDocumentFailed": { scene(max, file: .document) { file($0, .document, record, step: .failed, failure: .noAnswer) } },
        "clientsDocumentTooLarge": { scene(max, file: .document) { file($0, .document, nil, problem: .tooLarge) } },
        "clientsPhoto": { scene(max, file: .photo) { file($0, .photo, snapshot) } },
        "clientsCameraOff": { cameraOff() },
        "clientsPhotoSaved": {
            scene(max, done: String(localized: "Photo saved"), file: .photo) { file($0, .photo, snapshot, step: .saved, progress: 1) }
        },
    ]

    private static let maria: [ClientsRoute] = [.client(SampleClients.maria.id)]
    private static let max: [ClientsRoute] = maria + [.pet(client: SampleClients.maria.id, pet: SampleClients.max.id)]

    private static func elena(phone: String = "787 555 0120") -> ClientDraft {
        var draft = ClientDraft()
        draft.name = "Elena Cruz Vega"
        draft.phone = phone
        draft.pet = PetDraft(name: "Toby", species: .dog, size: .small)
        draft.messages = .yes
        draft.channel = .whatsapp
        draft.photos = .yes
        return draft
    }

    private static let record = ReadyFile(data: Data(count: 3_400_000), type: .pdf)
    private static var snapshot: ReadyFile {
        ReadyFile(data: SampleClients.dog(fur: 0xC99A69, ears: 0xA5764A).jpegData(compressionQuality: 0.9) ?? Data(), type: .jpeg)
    }

    private static func file(
        _ session: Session,
        _ purpose: FilePurpose,
        _ file: ReadyFile?,
        step: FileModel.Step? = nil,
        progress: Double = 0,
        problem: FileProblem? = nil,
        failure: APIFailure? = nil
    ) -> FileModel {
        FileModel(
            session: session, salon: DebugScene.ownerSalon, purpose: purpose, redraw: { _, _ in nil },
            file: file, step: step, progress: progress, problem: problem, failure: failure
        )
    }

    /// The pad after a dot, or after a line. Only a finger can draw on the real page.
    private static func signing(_ strokes: [[CGPoint]]) -> AnyView {
        let model = SigningModel(
            session: DebugScene.session(), salon: DebugScene.ownerSalon, agreement: SampleClients.waiver, contact: SampleClients.maria.contacts.first,
            redraw: { _, _ in nil }
        )
        var ink = SignatureInk()
        for stroke in strokes {
            ink.start(at: stroke[0], on: CGSize(width: 343, height: 176))
            for point in stroke.dropFirst() { ink.move(to: point) }
            ink.end()
        }
        model.startLine()
        model.endLine(ink)
        return AnyView(Color.clear.sheet(isPresented: .constant(true)) {
            ClientsSheet(title: model.agreement.name.text(in: model.language), action: String(localized: "Save the signature"), canAct: model.mark == .signed) {
                SignatureField(signing: model)
            }
        })
    }

    /// What "Take a photo" says once the person told the phone no. A simulator has no camera, so it opens by itself.
    private static func cameraOff() -> AnyView {
        let model = file(DebugScene.session(), .photo, nil)
        return AnyView(Color.clear.sheet(isPresented: .constant(true)) {
            ClientsSheet(title: String(localized: "Add a photo"), action: String(localized: "Save the photo"), canAct: false) {
                ClientsFileField(model: model, label: "Photo", isCameraOff: true)
            }
        })
    }

    /// The same screen further down, for what does not fit in one picture.
    private static func atPart(_ screen: AnyView, _ share: CGFloat) -> AnyView {
        AnyView(screen.defaultScrollAnchor(UnitPoint(x: 0.5, y: share)))
    }

    /// The four tabs with Clients in front.
    private static func scene(
        _ path: [ClientsRoute] = [],
        as membership: Membership = DebugScene.ownerSalon,
        isEmpty: Bool = false,
        owes: Bool = false,
        waiting: [ScriptedClients.Call] = [],
        fails: [ScriptedClients.Call: APIFailure] = [:],
        search: String? = nil,
        form: ClientDraft? = nil,
        formWorking: ClientsWork? = nil,
        formTrouble: APIFailure? = nil,
        answersLeft: Bool = false,
        client: ClientSheet? = nil,
        pet: PetSheet? = nil,
        working: ClientsWork? = nil,
        done: String? = nil,
        file purpose: FilePurpose? = nil,
        _ makeFile: ((Session) -> FileModel)? = nil
    ) -> AnyView {
        let salon = SampleDay.salon()
        var script: ScriptedClients.Script = isEmpty ? .init() : owes ? SampleClients.owing : SampleClients.script
        script.salon = salon
        if owes { SampleClients.unpaidVisits.forEach { salon.set($0) } }
        let clients = ScriptedClients(script)
        waiting.forEach(clients.hold)
        fails.forEach { clients.fail($0.key, with: $0.value) }
        let session = DebugScene.session(
            DebugScene.person(salons: [membership]),
            salon: salon,
            desk: Desk(payments: ScriptedPayments(salon, me: membership.memberId, isOwner: membership.roles.owner), clients: clients)
        )
        var start = ClientsStart(path: path, clientSheet: client, petSheet: pet, working: working, done: done)
        if let search { start.list = ClientListModel(session: session, salon: membership, search: search) }
        if let form {
            let created = answersLeft ? SampleClients.created(named: form.name) : nil
            let model = NewClientModel(session: session, salon: membership, draft: form, created: created)
            model.sender.working = formWorking
            if let formTrouble { model.sender.trouble = ClientsTrouble(work: .addingClient, failure: formTrouble) }
            if answersLeft { model.sender.trouble = ClientsTrouble(work: .savingAnswers, failure: .noAnswer) }
            start.form = model
        }
        if let made = makeFile?(session) { start.petSheet = purpose == .photo ? .photo(made) : .document(made) }
        return AnyView(
            TabView(selection: .constant(MainTabs.Place.clients)) {
                Tab("Today", systemImage: "list.bullet", value: MainTabs.Place.today) { Color.clear }
                Tab("Calendar", systemImage: "calendar", value: MainTabs.Place.calendar) { Color.clear }
                Tab("Clients", systemImage: "dog", value: MainTabs.Place.clients) {
                    ClientsView(session: session, salon: membership, start: start)
                }
                Tab("More", systemImage: "ellipsis", value: MainTabs.Place.more) { Color.clear }
            }
        )
    }
}
#endif
