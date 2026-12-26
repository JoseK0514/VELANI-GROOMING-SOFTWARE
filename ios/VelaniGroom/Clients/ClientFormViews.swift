import SwiftUI

/// The new-client form in a sheet: who they are, how to reach them and one
/// pet. It stands on its own, so any screen can present it. It closes itself.
struct NewClientForm: View {
    @State private var model: NewClientModel
    @State private var done: String?
    @State private var leftPhone = false
    @State private var isInPhone = false
    private let focuses: Bool
    private let onCreated: (ClientDetail, PetRow) -> Void
    private let onUseExisting: (ClientRow) -> Void
    @Environment(\.dismiss) private var dismiss

    /// - Parameters:
    ///   - search: What was typed in a search before this opened. It starts the name or the phone number.
    ///   - model: A form that is already filled in, for a debug scene.
    ///   - onCreated: After the server saved the client and the pet, and the form said so.
    ///   - onUseExisting: The phone number belongs to a client the salon already has, and the person chose that one.
    init(
        session: Session,
        salon: Membership,
        search: String = "",
        model: NewClientModel? = nil,
        done: String? = nil,
        onCreated: @escaping (ClientDetail, PetRow) -> Void,
        onUseExisting: @escaping (ClientRow) -> Void
    ) {
        _model = State(initialValue: model ?? NewClientModel(session: session, salon: salon, draft: ClientDraft(search: search)))
        _done = State(initialValue: done)
        focuses = model == nil
        self.onCreated = onCreated
        self.onUseExisting = onUseExisting
    }

    var body: some View {
        let created = model.created
        ClientsSheet(
            title: String(localized: "New client"),
            text: created.map { String(localized: "\($0.client.name) is saved. Only the answers about messages and photos are left.") },
            action: created == nil ? String(localized: "Add client") : String(localized: "Save the answers"),
            canAct: model.canSave,
            progress: model.sender.progress(.addingClient, .savingAnswers),
            info: ScreenInfo(title: String(localized: "About a new client"), items: [
                .init(
                    head: String(localized: "Messages and photos"),
                    text: String(localized: "The answer about photos covers the report card and the salon's posts. Each answer can change later on the client's page.")
                ),
            ]),
            done: done,
            // Once the client is saved, leaving without the answers still opens it.
            holds: created != nil,
            // The keyboard and the bar would cover it while the person is still in the field.
            showing: isInPhone && !model.matches.isEmpty ? Self.samePhone : nil,
            onAct: save,
            onDone: finish,
            onClose: finish
        ) {
            if created == nil { client }
            ClientsChoice("May we send messages about appointments?", Answer.allCases, name: \.name, chosen: model.draft.messages) {
                model.draft.messages = $0
            }
            if model.draft.messages == .yes, created == nil {
                ClientsChoice("How messages are sent", [ContactChannel.sms, .whatsapp], name: \.name, chosen: model.draft.channel) {
                    model.draft.channel = $0
                }
                .transition(.opacity)
            }
            ClientsChoice("May we take photos of the pet and use them?", Answer.allCases, name: \.name, chosen: model.draft.photos) {
                model.draft.photos = $0
            }
        }
        .motion(Motion.noticeIn, value: model.draft.messages)
        .motion(Motion.noticeIn, value: model.matches)
        .task(id: model.draft.phone) {
            // The number is looked up once the typing rests.
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await model.checkPhone()
        }
    }

    private static let samePhone = "samePhone"

    @ViewBuilder private var client: some View {
        ClientsField(label: "Name", kind: .name, text: $model.draft.name, focuses: focuses)
        ClientsField(
            label: "Phone",
            kind: .phone,
            text: $model.draft.phone,
            problem: leftPhone && model.isPhoneWrong ? String(localized: "Write ten digits, or a plus sign and the country code.") : nil,
            maxLength: 24,
            onLeave: {
                isInPhone = false
                leftPhone = true
            },
            onEnter: {
                isInPhone = true
                // What was wrong is not said over a number that is being put right.
                leftPhone = false
            }
        )
        if !model.matches.isEmpty {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                Text("This phone number already belongs to a client. Open them, or keep going to add a new one.")
                    .font(.body)
                    .foregroundStyle(Palette.text.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView(as: Self.samePhone)
                ClientsRows(model.matches) { row in
                    ClientsRow(onOpen: {
                        onUseExisting(row)
                        dismiss()
                    }) { ClientLines(row: row) }
                }
                .disabled(model.sender.working != nil)
            }
            .transition(.opacity)
        }
        ClientsLanguage(title: "Language", chosen: $model.draft.language)
        NewPetFields(draft: $model.draft.pet, nameLabel: "Pet's name")
    }

    private func save() async {
        if await model.save() {
            done = String(localized: "\(model.created?.client.name ?? model.draft.name) is a client now")
        }
    }

    private func finish() {
        if let created = model.created { onCreated(created.client, created.pet) }
    }
}

/// The form that adds a pet to a client, in a sheet. It stands on its own, so
/// any screen can present it. It closes itself.
struct NewPetForm: View {
    @State private var model: NewPetModel
    @State private var done: String?
    private let clientName: String
    private let focuses: Bool
    private let onCreated: (PetRow) -> Void

    /// - Parameters:
    ///   - model: A form that is already filled in, for a debug scene.
    ///   - onCreated: After the server saved the pet, and the form said so.
    init(
        session: Session,
        salon: Membership,
        clientId: String,
        clientName: String,
        model: NewPetModel? = nil,
        done: String? = nil,
        onCreated: @escaping (PetRow) -> Void
    ) {
        _model = State(initialValue: model ?? NewPetModel(session: session, salon: salon, clientId: clientId))
        _done = State(initialValue: done)
        focuses = model == nil
        self.clientName = clientName
        self.onCreated = onCreated
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "New pet"),
            text: clientName,
            action: String(localized: "Add pet"),
            canAct: model.canSave,
            progress: model.sender.progress(.addingPet),
            done: done,
            onAct: {
                if await model.save() { done = String(localized: "\(model.created?.name ?? model.draft.name) was added") }
            },
            onDone: {
                if let created = model.created { onCreated(created) }
            }
        ) {
            NewPetFields(draft: $model.draft, nameLabel: "Name", focuses: focuses)
        }
    }
}

private struct NewPetFields: View {
    @Binding var draft: PetDraft
    let nameLabel: LocalizedStringKey
    var focuses = false

    var body: some View {
        ClientsField(label: nameLabel, kind: .name, text: $draft.name, focuses: focuses)
        ClientsChoice("Kind of animal", Species.allCases, name: \.name, chosen: draft.species) { draft.species = $0 }
        ClientsChoice("Size", PetSize.allCases, name: \.shortName, chosen: draft.size) { draft.size = $0 }
    }
}
