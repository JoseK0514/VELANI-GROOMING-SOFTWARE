import SwiftUI

struct ClientNameSheet: View {
    let model: ClientModel
    @State private var name: String
    @State private var done: String?

    init(model: ClientModel, done: String? = nil) {
        self.model = model
        _name = State(initialValue: model.client?.name ?? "")
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Change the name"),
            action: String(localized: "Save"),
            canAct: ClientEntry.filled(name).map { $0 != model.client?.name } ?? false,
            progress: model.sender.progress(.savingClient),
            done: done,
            onAct: { if await model.rename(name) { done = String(localized: "Name saved") } }
        ) {
            ClientsField(label: "Name", kind: .name, text: $name, focuses: true)
        }
    }
}

struct ClientContactSheet: View {
    let model: ClientModel
    let contact: ClientContact?
    let onRemove: (ClientContact) -> Void
    @State private var draft: ContactDraft
    @State private var left: Set<ContactDraft.Field> = []
    @State private var done: String?

    init(model: ClientModel, contact: ClientContact?, done: String? = nil, onRemove: @escaping (ClientContact) -> Void) {
        self.model = model
        self.contact = contact
        self.onRemove = onRemove
        _draft = State(initialValue: ContactDraft(contact, language: model.primary?.language ?? .current))
        _done = State(initialValue: done)
    }

    var body: some View {
        let problems = draft.problems
        ClientsSheet(
            title: contact == nil ? String(localized: "Add a contact") : String(localized: "Edit the contact"),
            text: contact == nil ? model.client?.name : nil,
            action: contact == nil ? String(localized: "Add contact") : String(localized: "Save"),
            canAct: draft.fields != nil,
            progress: model.sender.progress(.savingContact),
            info: ScreenInfo(title: String(localized: "About contacts"), items: [
                .init(
                    head: String(localized: "Main contact"),
                    text: String(localized: "The main contact gets the salon's messages. A client has one. To change it, make another person the main contact.")
                ),
            ]),
            done: done,
            onAct: save
        ) {
            ClientsField(label: "Name", kind: .name, text: $draft.name, focuses: contact == nil)
            ClientsField(
                label: "Phone",
                kind: .phone,
                text: $draft.phone,
                problem: left.contains(.phone) && problems.contains(.phone)
                    ? String(localized: "Write ten digits, or a plus sign and the country code.") : nil,
                maxLength: 24
            ) { left.insert(.phone) }
            ClientsField(
                label: "Email",
                kind: .email,
                text: $draft.email,
                problem: left.contains(.email) && problems.contains(.email) ? String(localized: "That email does not look right.") : nil,
                maxLength: 254
            ) { left.insert(.email) }
            ClientsLanguage(title: "Language", chosen: $draft.language)
            VStack(alignment: .leading, spacing: Metrics.space8) {
                ClientsChoice(
                    "How messages are sent",
                    [ContactChannel?.none] + ContactChannel.allCases.map(Optional.some),
                    name: ClientWords.channel,
                    chosen: .some(draft.channel)
                ) { draft.channel = $0 }
                if problems.contains(.channel) {
                    ClientsProblem(text: String(localized: "Messages need the phone or the email they go to."))
                }
            }
            .motion(Motion.noticeIn, value: problems)
            RowCard {
                PickRow(title: String(localized: "May pick up the pets"), picksSeveral: true, isChosen: draft.mayPickUp) { draft.mayPickUp.toggle() }
                EntryDivider()
                PickRow(title: String(localized: "Call in an emergency"), picksSeveral: true, isChosen: draft.isEmergency) { draft.isEmergency.toggle() }
                if contact?.isPrimary != true {
                    EntryDivider()
                    PickRow(title: String(localized: "Main contact"), picksSeveral: true, isChosen: draft.isPrimary) { draft.isPrimary.toggle() }
                }
            }
            if let contact, !contact.isPrimary {
                ActionRows(rows: [
                    ActionRow(id: "remove", title: "Remove the contact", isDestructive: true) { onRemove(contact) },
                ])
                .disabled(model.sender.working != nil || done != nil)
            }
        }
    }

    private func save() async {
        guard let fields = draft.fields, await model.save(fields, before: contact) else { return }
        done = contact == nil ? String(localized: "\(fields.name) was added") : String(localized: "Contact saved")
    }
}

struct RemoveContactSheet: View {
    let model: ClientModel
    let contact: ClientContact
    @State private var done: String?

    init(model: ClientModel, contact: ClientContact, done: String? = nil) {
        self.model = model
        self.contact = contact
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Remove \(contact.name)?"),
            text: String(localized: "They leave this client's contacts. What they signed or answered stays on file."),
            action: String(localized: "Remove"),
            isDestructive: true,
            progress: model.sender.progress(.savingContact),
            done: done,
            isShort: true,
            onAct: { if await model.remove(contact) { done = String(localized: "\(contact.name) was removed") } }
        ) {}
    }
}

struct ConsentSheet: View {
    let model: ClientModel
    let kind: ConsentKind
    @State private var answer: Answer?
    @State private var source = ConsentSource.inPerson
    @State private var done: String?

    init(model: ClientModel, kind: ConsentKind, done: String? = nil) {
        self.model = model
        self.kind = kind
        _answer = State(initialValue: model.consent(kind).map { $0.granted ? .yes : .no })
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: kind.question,
            // Messages go to one person, so the answer has to be theirs.
            text: kind.isAboutMessages ? model.primary?.name : nil,
            action: String(localized: "Save the answer"),
            canAct: answer != nil,
            progress: model.sender.progress(.savingAnswers),
            done: done,
            onAct: {
                guard let answer, await model.answer(kind, granted: answer == .yes, source: source) else { return }
                done = String(localized: "Answer saved")
            }
        ) {
            ClientsChoice("Answer", [Answer.yes, .no], name: \.name, chosen: answer) { answer = $0 }
            ClientsChoice("How they answered", ConsentSource.allCases, name: \.name, chosen: source) { source = $0 }
        }
    }
}

struct MergeSheet: View {
    let model: ClientModel
    @State private var search = ""
    @State private var rows: [ClientRow]?
    @State private var failure: APIFailure?
    @State private var chosen: ClientRow?
    @State private var done: String?

    init(model: ClientModel, done: String? = nil) {
        self.model = model
        _done = State(initialValue: done)
    }

    /// What was found, with the chosen client kept in sight after another search.
    private var shown: [ClientRow]? {
        guard let chosen, rows?.contains(where: { $0.id == chosen.id }) != true else { return rows }
        return [chosen] + (rows ?? [])
    }

    var body: some View {
        let name = model.client?.name ?? ""
        let text = ClientEntry.trimmed(search)
        ClientsSheet(
            title: String(localized: "Merge with a duplicate"),
            text: name,
            action: String(localized: "Merge"),
            isDestructive: true,
            canAct: chosen != nil,
            progress: model.sender.progress(.merging),
            warning: chosen.map {
                String(localized: "The pets, visits, records and balance of \($0.name) move to \(name). The duplicate is removed. This cannot be undone.")
            },
            done: done,
            onAct: {
                guard let chosen, await model.takeOver(chosen) else { return }
                done = String(localized: "The two clients are one now")
            }
        ) {
            ClientsField(label: "Find the duplicate", text: $search, prompt: String(localized: "Owner, pet or phone"))
                .autocorrectionDisabled()
            if let failure {
                ClientsUnread(failure: failure) { await look() }
            } else if let shown {
                if shown.isEmpty {
                    if text.isEmpty {
                        ClientsLine("No other client has this phone number.")
                    } else {
                        ClientsLine("No client matches “\(text)”")
                    }
                } else {
                    VStack(alignment: .leading, spacing: Metrics.space8) {
                        FieldTitle(text.isEmpty ? "Same phone" : "Clients")
                        ClientsRows(shown) { row in choice(row) }
                    }
                }
            } else {
                ClientsHeldRows(count: 1, label: "Looking for clients with the same phone")
            }
        }
        .task(id: text) {
            if !text.isEmpty {
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
            }
            await look()
        }
    }

    private func look() async {
        let text = ClientEntry.trimmed(search)
        do {
            let found = text.isEmpty ? try await model.duplicates() : try await model.find(text)
            guard !Task.isCancelled else { return }
            rows = found
            failure = nil
        } catch {
            guard !Task.isCancelled else { return }
            failure = error
        }
    }

    private func choice(_ row: ClientRow) -> some View {
        let isChosen = row.id == chosen?.id
        return Button { chosen = row } label: {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                Image(systemName: isChosen ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isChosen ? Palette.text.color : Palette.secondaryText.color)
                    .accessibilityHidden(true)
                ClientLines(row: row)
            }
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

struct ArchiveClientSheet: View {
    let model: ClientModel
    /// The question stays as it was asked while the page behind it moves on.
    @State private var wasArchived: Bool
    @State private var done: String?

    init(model: ClientModel, done: String? = nil) {
        self.model = model
        _wasArchived = State(initialValue: model.client?.isArchived ?? false)
        _done = State(initialValue: done)
    }

    var body: some View {
        let name = model.client?.name ?? ""
        ClientsSheet(
            title: wasArchived ? String(localized: "Restore \(name)?") : String(localized: "Archive \(name)?"),
            text: wasArchived ? nil : String(localized: "Nothing is erased. The client shows as archived until someone restores it."),
            action: wasArchived ? String(localized: "Restore the client") : String(localized: "Archive the client"),
            isDestructive: !wasArchived,
            progress: model.sender.progress(.savingClient),
            done: done,
            isShort: true,
            onAct: {
                guard await model.setArchived(!wasArchived) else { return }
                done = wasArchived ? String(localized: "Client restored") : String(localized: "Client archived")
            }
        ) {}
    }
}
