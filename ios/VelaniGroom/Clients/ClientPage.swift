import SwiftUI

enum ClientSheet: Identifiable {
    case name
    case contact(ClientContact?)
    case removeContact(ClientContact)
    case consent(ConsentKind)
    case sign(AgreementToSign)
    case newPet
    case newVisit
    case merge
    case archive

    var id: String {
        switch self {
        case .name: "name"
        case .contact(let contact): "contact-\(contact?.id ?? "new")"
        case .removeContact(let contact): "remove-\(contact.id)"
        case .consent(let kind): "consent-\(kind.rawValue)"
        case .sign(let agreement): "sign-\(agreement.id)"
        case .newPet: "newPet"
        case .newVisit: "newVisit"
        case .merge: "merge"
        case .archive: "archive"
        }
    }
}

/// One household: how to reach it, its pets, what it said yes to, and its visits.
struct ClientPage: View {
    /// How many past visits show before the person asks for the rest.
    private static let fewVisits = 5
    private static let fewSignatures = 3

    let model: ClientModel
    /// What the list knew, shown until the rest is read.
    let known: ClientRow?
    let done: String?
    let open: (ClientsRoute) -> Void

    @State private var opening: ClientSheet?
    @State private var sheet: ClientSheet?
    @State private var showsAll = false
    @State private var showsAllSignatures = false

    /// - Parameters:
    ///   - opening: A sheet that opens once the page is read, for a debug scene.
    ///   - done: That sheet was just confirmed.
    init(
        model: ClientModel,
        known: ClientRow? = nil,
        opening: ClientSheet? = nil,
        done: String? = nil,
        open: @escaping (ClientsRoute) -> Void
    ) {
        self.model = model
        self.known = known
        self.done = done
        self.open = open
        _opening = State(initialValue: opening)
    }

    private var pets: [PetRow] { model.client?.pets ?? known?.pets ?? [] }

    var body: some View {
        ClientsPage(title: model.client?.name ?? known?.name ?? "", info: info) {
            if let name = model.client?.name ?? known?.name {
                head(name)
                if let client = model.client {
                    if let other = client.mergedInto { merged(into: other) }
                    if let failure = model.failure { ClientsUnread(failure: failure, again: model.load) }
                }
                OwesPart(visits: model.client?.unpaid) { open(.visit(client: model.clientId, visit: $0)) }
                contacts
                petList
                if let client = model.client {
                    consents
                    if model.canEdit { agreements }
                    if !model.earlierSignatures.isEmpty, let zone = model.facts.zone { earlierSignatures(zone) }
                    if let failure = model.restFailure {
                        ClientsUnread(failure: failure, again: model.load)
                    } else {
                        visits
                    }
                    if model.canEdit { more(client) }
                }
            } else if model.failure == .notFound {
                ClientsLine("This client is not in your list.")
            } else if let failure = model.failure {
                ClientsUnread(failure: failure, again: model.load)
            } else {
                ClientsHeldRows(count: 1, label: "Getting the client", lines: 4)
                ClientsHeldRows(count: 2, label: "Getting the client")
                    .accessibilityHidden(true)
            }
        }
        .motion(Motion.noticeIn, value: model.failure)
        .refreshable { await model.load() }
        .task {
            await model.load()
            if let opening {
                sheet = opening
                self.opening = nil
            }
        }
        .sheet(item: $sheet, onDismiss: { model.sender.dismiss() }, content: content)
    }

    private var info: ScreenInfo {
        ScreenInfo(title: String(localized: "About this page"), items: [
            .init(head: String(localized: "Main contact"), text: String(localized: "The main contact gets the salon's messages. A client has one.")),
        ])
    }

    /// Opens a sheet, for a person who may change this client. Nobody else gets the button.
    private func edit(_ next: ClientSheet) -> (() -> Void)? {
        model.canEdit ? { sheet = next } : nil
    }

    /// An archived client is restored before a new appointment.
    private var book: (() -> Void)? {
        model.client?.isArchived == false ? edit(.newVisit) : nil
    }

    // MARK: Parts

    private func head(_ name: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ClientsHead(title: name, lines: [
                model.client?.isArchived ?? known?.isArchived == true ? String(localized: "Archived") : nil,
            ])
            noShows
        }
    }

    /// The line keeps its height with nothing to say, so the contacts under it stay where they are once the client is read.
    private var noShows: some View {
        let count = model.client?.noShows ?? 0
        return (count > 0 ? Text("No-shows: \(count)") : Text(verbatim: " "))
            .font(.body)
            .monospacedDigit()
            .foregroundStyle(Palette.secondaryText.color)
            .padding(.horizontal, Metrics.space4)
            .accessibilityHidden(count == 0)
    }

    private func merged(into other: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("This client was merged into another one, with every pet and visit.")
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Metrics.space4)
            ClientsLink("Open that client") { open(.client(other)) }
        }
        .padding(.horizontal, Metrics.space12)
        .padding(.top, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }

    private var contacts: some View {
        ClientsPart(title: String(localized: "Contacts"), adds: "Add a contact", onAct: edit(.contact(nil))) {
            if model.client != nil {
                ClientsRows(model.contacts) { contact in
                    ClientContactRow(
                        contact: contact,
                        onEdit: edit(.contact(contact)),
                        onRemove: contact.isPrimary ? nil : edit(.removeContact(contact))
                    )
                }
            } else if let failure = model.failure {
                ClientsUnread(failure: failure, again: model.load)
            } else {
                ClientsHeldRows(count: 1, label: "Getting the client", lines: 4)
            }
        }
    }

    private var petList: some View {
        ClientsPart(title: String(localized: "Pets"), adds: "Add a pet", onAct: edit(.newPet)) {
            if pets.isEmpty {
                ClientsLine("No pets yet.")
            } else {
                ClientsRows(pets) { pet in
                    ClientsRow(onOpen: { open(.pet(client: model.clientId, pet: pet.id)) }) {
                        ClientsLines(title: pet.name, lines: [
                            .init(text: ClientWords.petLine(pet.species, pet.size)),
                            pet.status.name.map { .init(text: $0) },
                            pet.alerts.isEmpty ? nil : .init(text: pet.alerts.map(\.name).joined(separator: ", "), tone: .warning),
                        ])
                    }
                }
            }
        }
    }

    private var consents: some View {
        ClientsPart(title: String(localized: "Messages and photos")) {
            RowCard {
                ForEach(Array(ConsentKind.allCases.enumerated()), id: \.element) { index, kind in
                    if index > 0 { EntryDivider() }
                    ClientsRow(onOpen: edit(.consent(kind))) { ConsentLines(kind: kind, consent: model.consent(kind), zone: model.facts.zone) }
                }
            }
        }
    }

    @ViewBuilder private var agreements: some View {
        if model.agreements != nil {
            ClientsPart(title: String(localized: "Agreements")) {
                if model.toSign.isEmpty {
                    ClientsLine("The salon has no agreements yet.")
                } else {
                    RowCard {
                        ForEach(Array(model.toSign.enumerated()), id: \.element.id) { index, agreement in
                            if index > 0 { EntryDivider() }
                            let signed = model.signature(agreement).flatMap(signedLine)
                            ClientsRow(onOpen: edit(.sign(agreement))) {
                                ClientsLines(title: agreement.name.text(in: .current), isStrong: false, lines: [
                                    signed.map { .init(text: $0, tone: .good) },
                                    signed == nil && agreement.isRequired ? .init(text: String(localized: "Required before grooming")) : nil,
                                ])
                            }
                        }
                    }
                    .motion(Motion.noticeIn, value: model.signatures)
                }
            }
        } else if model.restFailure == nil {
            ClientsPart(title: String(localized: "Agreements")) {
                ClientsHeldRows(count: 1, label: "Getting the agreements")
            }
        }
    }

    /// Who signed and when. Nil until the salon's clock is known.
    private func signedLine(_ signature: AgreementSignature) -> String? {
        model.facts.zone.map { String(localized: "Signed by \(signature.name), \(ClientWords.date(signature.at, in: $0))") }
    }

    /// What was signed before: under an earlier text, more than once, or under an agreement no longer in use.
    private func earlierSignatures(_ zone: TimeZone) -> some View {
        let all = model.earlierSignatures
        return ClientsPart(title: String(localized: "Earlier signatures")) {
            ClientsRows(showsAllSignatures ? all : Array(all.prefix(Self.fewSignatures))) { signature in
                let agreement = model.agreements?.first { $0.id == signature.agreementId }
                ClientsRow {
                    ClientsLines(title: agreement?.name.text(in: .current) ?? String(localized: "Agreement"), isStrong: false, lines: [
                        signedLine(signature).map { .init(text: $0) },
                        agreement.flatMap {
                            $0.versionId == signature.versionId ? nil : .init(text: String(localized: "The text has changed since"))
                        },
                    ])
                }
            }
            if !showsAllSignatures, all.count > Self.fewSignatures {
                ClientsLink("Show all \(all.count) earlier signatures") { showsAllSignatures = true }
            }
        }
    }

    @ViewBuilder private var visits: some View {
        if let all = model.visits, let zone = model.facts.zone {
            if all.isEmpty {
                ClientsPart(title: String(localized: "Visits"), action: "New appointment", onAct: book) { ClientsLine("No visits yet.") }
            } else {
                ClientsPart(title: String(localized: "Coming visits"), action: "New appointment", onAct: book) {
                    if model.coming.isEmpty {
                        ClientsLine("No visit booked.")
                    } else {
                        visitCard(model.coming, zone)
                    }
                }
                let past = model.past
                if !past.isEmpty {
                    ClientsPart(title: String(localized: "Past visits")) {
                        visitCard(showsAll ? past : Array(past.prefix(Self.fewVisits)), zone)
                        if !showsAll, past.count > Self.fewVisits {
                            ClientsLink("Show all \(past.count) past visits") { showsAll = true }
                        }
                    }
                }
            }
        } else {
            ClientsPart(title: String(localized: "Visits")) {
                ClientsHeldRows(count: 2, label: "Getting the visits", lines: 3)
            }
        }
    }

    private func visitCard(_ visits: [DayVisit], _ zone: TimeZone) -> some View {
        ClientsRows(visits) { visit in
            let line = visit.status == .scheduled
                ? (text: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone), tone: LineTone.quiet)
                : visit.statusLine(in: zone)
            ClientsRow(onOpen: { open(.visit(client: model.clientId, visit: visit.id)) }) {
                ClientsLines(title: ClientWords.date(visit.dropOffFrom, in: zone), lines: [
                    .init(text: "\(visit.petName), \(DayWords.services(visit.services))"),
                    .init(text: line.text, tone: line.tone),
                ])
            }
        }
    }

    private func more(_ client: ClientDetail) -> some View {
        let name = ActionRow(id: "name", title: "Change the name") { sheet = .name }
        let merge = ActionRow(id: "merge", title: "Merge with a duplicate") { sheet = .merge }
        let archive = ActionRow(id: "archive", title: client.isArchived ? "Restore the client" : "Archive the client") { sheet = .archive }
        return ActionRows(rows: client.isArchived ? [name, archive] : [name, merge, archive])
    }

    // MARK: Sheets

    @ViewBuilder
    private func content(_ sheet: ClientSheet) -> some View {
        switch sheet {
        case .name: ClientNameSheet(model: model, done: done)
        case .contact(let contact):
            ClientContactSheet(model: model, contact: contact, done: done) { self.sheet = .removeContact($0) }
        case .removeContact(let contact): RemoveContactSheet(model: model, contact: contact, done: done)
        case .consent(let kind): ConsentSheet(model: model, kind: kind, done: done)
        case .sign(let agreement): SignSheet(model: model, agreement: agreement, done: done)
        case .newPet:
            NewPetForm(session: model.session, salon: model.salon, clientId: model.clientId, clientName: model.client?.name ?? "") { pet in
                open(.pet(client: model.clientId, pet: pet.id))
            }
        case .newVisit:
            NewBookingView(session: model.session, salon: model.salon, start: .init(customerId: model.clientId)) { _ in
                Task { await model.load() }
            }
        case .merge: MergeSheet(model: model, done: done)
        case .archive: ArchiveClientSheet(model: model, done: done)
        }
    }
}

// MARK: Rows

/// One person of the household: who they are, what they may do and how to
/// reach them. Everything that can be done is under the three dots.
private struct ClientContactRow: View {
    let contact: ClientContact
    let onEdit: (() -> Void)?
    /// Nil for the main contact, who is not removed.
    let onRemove: (() -> Void)?

    /// The number was just copied, said for a moment where the number stands.
    @State private var hasCopied = false
    /// What this device could not open.
    @State private var unopened: ContactWay?
    @Environment(\.openURL) private var openURL

    private var ways: [ContactWay] { ContactWay.all(for: contact) }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: contact.name)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                line(ClientWords.roles(contact))
                reach
                line("\(ClientWords.channel(contact.channel)), \(contact.language.name)")
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if !ways.isEmpty || onEdit != nil || onRemove != nil { menu }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space4)
        .padding(.bottom, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .alert(
            Text("This device could not open it"),
            isPresented: Binding { unopened != nil } set: { if !$0 { unopened = nil } },
            presenting: unopened
        ) { _ in
            Button("OK") {}
        } message: { way in
            Text(verbatim: way.copied)
        }
    }

    private func line(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
    }

    /// The number, to be read out loud. A person with no phone shows their email.
    @ViewBuilder private var reach: some View {
        if let phone = contact.phone {
            line(hasCopied ? String(localized: "Number copied") : ClientWords.unbroken(DayWords.phone(phone)))
                .monospacedDigit()
        } else if let email = contact.email {
            line(email)
        }
    }

    private var menu: some View {
        OptionsMenu(label: String(localized: "Options for \(contact.name)")) {
            Section {
                ForEach(ways) { way in
                    Button(way.title) { take(way) }
                }
            }
            Section {
                if let onEdit { Button("Edit the contact", action: onEdit) }
                if let onRemove { Button("Remove the contact", role: .destructive, action: onRemove) }
            }
        }
    }

    private func take(_ way: ContactWay) {
        guard let address = way.address else {
            UIPasteboard.general.string = way.written
            AccessibilityNotification.Announcement(String(localized: "Number copied")).post()
            Task {
                hasCopied = true
                try? await Task.sleep(for: .seconds(2))
                hasCopied = false
            }
            return
        }
        openURL(address) { isOpen in
            guard !isOpen else { return }
            UIPasteboard.general.string = way.written
            unopened = way
        }
    }
}

private struct ConsentLines: View {
    let kind: ConsentKind
    let consent: Consent?
    let zone: TimeZone?

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Metrics.space12) {
                words
                Spacer(minLength: 0)
                answer.fixedSize()
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                words
                answer
            }
        }
    }

    private var words: some View {
        ClientsLines(title: kind.name, isStrong: false, lines: [
            consent.flatMap { consent in
                zone.map { .init(text: "\(consent.source.name), \(ClientWords.date(consent.at, in: $0))") }
            },
        ])
    }

    private var answer: some View {
        Text(verbatim: (consent.map { $0.granted ? Answer.yes : .no } ?? .notAsked).name)
            .font(.body)
            .foregroundStyle(consent == nil ? Palette.secondaryText.color : Palette.text.color)
    }
}
