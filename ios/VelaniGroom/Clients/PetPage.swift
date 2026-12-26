import SwiftUI

enum PetSheet: Identifiable {
    case facts
    case alert
    case removeAlert(PetAlertRecord)
    case note
    case prices
    case document(FileModel? = nil)
    case review(PetDocument)
    /// The document to look at, for a person who does not decide about it.
    case paper(PetDocument)
    case photo(FileModel? = nil)
    case picture(PetPhoto)
    case status(PetStatus)
    /// A next visit like the last one.
    case again

    var id: String {
        switch self {
        case .facts: "facts"
        case .alert: "alert"
        case .removeAlert(let alert): "remove-\(alert.id)"
        case .note: "note"
        case .prices: "prices"
        case .document: "document"
        case .review(let document): "review-\(document.id)"
        case .paper(let document): "paper-\(document.id)"
        case .photo: "photo"
        case .picture(let photo): "picture-\(photo.id)"
        case .status(let status): "status-\(status.rawValue)"
        case .again: "again"
        }
    }
}

/// One pet: what to know before touching it, how the last grooms went, and its papers.
struct PetPage: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var model: PetModel
    @State private var opening: PetSheet?
    @State private var sheet: PetSheet?
    let done: String?
    let onVisit: (String) -> Void

    /// - Parameters:
    ///   - opening: A sheet that opens once the page is read, for a debug scene.
    ///   - done: That sheet was just confirmed.
    init(model: PetModel, opening: PetSheet? = nil, done: String? = nil, onVisit: @escaping (String) -> Void) {
        _model = State(initialValue: model)
        _opening = State(initialValue: opening)
        self.done = done
        self.onVisit = onVisit
    }

    private var isUnlisted: Bool {
        switch model.failure {
        case .notFound, .refused: true
        default: false
        }
    }

    var body: some View {
        ClientsPage(title: name ?? "", info: info) {
            if name != nil {
                head
                if let failure = model.failure { ClientsUnread(failure: failure, again: model.load) }
                alerts
                if let detail = model.detail {
                    if let failure = model.restFailure { ClientsUnread(failure: failure, again: model.load) }
                    about(detail.pet)
                    groomCard(detail.pet)
                    photos
                    documents(detail)
                    notes
                    prices(detail)
                    if model.canEdit { more(detail.pet) }
                }
            } else if isUnlisted {
                ClientsLine("This pet is not in your list.")
            } else if let failure = model.failure {
                ClientsUnread(failure: failure, again: model.load)
            } else {
                ClientsHead(title: " ", lines: [" "])
                    .accessibilityHidden(true)
                ClientsHeldRows(count: 1, label: "Getting the pet")
                ClientsHeldRows(count: 2, label: "Getting the pet")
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

    private var name: String? { model.detail?.pet.name ?? model.known?.name }

    private var info: ScreenInfo {
        ScreenInfo(title: String(localized: "About this page"), items: [
            .init(head: String(localized: "Prices"), text: String(localized: "A service with no price here has the salon's price for the pet's size.")),
        ])
    }

    /// Opens a sheet once the page is read.
    private func open(_ next: PetSheet) -> (() -> Void)? {
        model.detail == nil ? nil : { sheet = next }
    }

    /// Opens a sheet, for a person who may change this pet. Nobody else gets the button.
    private func edit(_ next: PetSheet) -> (() -> Void)? {
        model.canEdit ? { sheet = next } : nil
    }

    // MARK: Who it is

    @ViewBuilder private var head: some View {
        if let pet = model.detail?.pet {
            ClientsHead(title: pet.name, lines: [clientName, ClientWords.petLine(pet.species, pet.size, breed: pet.breed), pet.status.name]) {
                portrait(of: pet.name)
            }
        } else if let pet = model.known {
            ClientsHead(title: pet.name, lines: [clientName, ClientWords.petLine(pet.species, pet.size), pet.status.name]) {
                portrait(of: pet.name)
            }
        }
    }

    /// Whose pet it is. Two clients can each have a Luna.
    private var clientName: String? {
        (model.client?.name ?? model.knownClient).map { String(localized: "\($0)'s pet") }
    }

    /// The newest photo beside the name. Its room is kept while the photos are read, so the name stays where it is.
    @ViewBuilder private func portrait(of name: String) -> some View {
        if model.photos?.isEmpty != true, model.restFailure == nil {
            Group {
                if let photo = model.photos?.first {
                    ClientsPicture(
                        session: model.session,
                        salon: model.salon,
                        file: .photo(photo.id),
                        label: String(localized: "Photo of \(name)"),
                        isPortrait: true,
                        onOpen: { sheet = .picture(photo) }
                    )
                } else {
                    Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                }
            }
            .frame(width: 104)
            .padding(.top, Metrics.space4)
        }
    }

    @ViewBuilder private var alerts: some View {
        ClientsPart(title: String(localized: "Handle with care"), adds: "Add an alert", onAct: open(.alert)) {
            if let detail = model.detail {
                if detail.alerts.isEmpty {
                    ClientsLine("No alerts for this pet.")
                } else {
                    ClientsRows(detail.alerts) { AlertRow(alert: $0.alert, onRemove: edit(.removeAlert($0))) }
                }
            } else if model.failure == nil {
                ClientsHeldRows(count: 1, label: "Getting the pet")
            }
        }
    }

    private func about(_ pet: PetFacts) -> some View {
        let missing = String(localized: "Not noted")
        return ClientsPart(title: String(localized: "About \(pet.name)"), action: "Edit", onAct: edit(.facts)) {
            EntryCard {
                EntryRow(label: "Breed", value: pet.breed ?? missing)
                EntryDivider()
                EntryRow(label: "Coat", value: pet.coat ?? missing)
                EntryDivider()
                EntryRow(label: "Weight", value: pet.weightGrams.map { ClientWords.weight($0) } ?? missing)
                EntryDivider()
                EntryRow(
                    label: "Age",
                    value: age(of: pet) ?? missing,
                    note: pet.birthDate.map { String(localized: "Born \(ClientWords.day($0))") }
                )
                if let weeks = pet.intervalWeeks {
                    EntryDivider()
                    EntryRow(label: "Comes back", value: String(localized: "Every \(weeks) weeks"))
                }
                if let groomer = pet.preferredGroomerId {
                    EntryDivider()
                    EntryRow(label: "Preferred groomer", value: model.facts.name(of: groomer) ?? String(localized: "Someone who left the salon"))
                }
            }
        }
    }

    private func age(of pet: PetFacts) -> String? {
        guard let birthDate = pet.birthDate, let today = model.today else { return nil }
        return ClientWords.age(birthDate: birthDate, today: today, isApproximate: pet.isBirthDateApproximate)
    }

    // MARK: How it is groomed

    /// Only for a pet that comes, once it came, and for whoever books.
    private func bookAgain(_ pet: PetFacts) -> (() -> Void)? {
        pet.status == .active && model.card?.latest != nil && model.salon.isOffice ? open(.again) : nil
    }

    private func groomCard(_ pet: PetFacts) -> some View {
        ClientsPart(title: String(localized: "Groom card"), action: "Same as last time", onAct: bookAgain(pet)) {
            VStack(alignment: .leading, spacing: Metrics.space12) {
                if let preferences = pet.preferences {
                    EntryCard {
                        WrittenWords(
                            title: String(localized: "How the client likes it"),
                            words: ClientWords.translated(preferences, from: pet.preferencesLanguage, pet.preferencesTranslation)
                        )
                    }
                }
                if let card = model.card {
                    let visits = [card.latest].compactMap(\.self) + card.earlier
                    if visits.isEmpty {
                        ClientsLine("No finished visit yet.")
                    } else {
                        RowCard {
                            ForEach(Array(visits.enumerated()), id: \.element.visitId) { index, visit in
                                if index > 0 { EntryDivider() }
                                ClientsRow(onOpen: { onVisit(visit.visitId) }) {
                                    ClientsLines(title: ClientWords.day(visit.serviceDate), lines: [
                                        index == 0 && card.latest != nil ? .init(text: String(localized: "Last visit")) : nil,
                                        .init(text: DayWords.services(visit.services), isPlain: true),
                                        visit.outcome.flatMap {
                                            $0 == .complete ? nil : .init(text: $0.name, tone: $0 == .notPerformed ? .bad : .warning)
                                        },
                                    ])
                                }
                            }
                        }
                    }
                } else if model.restFailure == nil {
                    ClientsHeldRows(count: 2, label: "Getting the last grooms", lines: 3)
                }
            }
        }
    }

    // MARK: Photos

    private var photos: some View {
        ClientsPart(title: String(localized: "Photos"), adds: "Add a photo", onAct: model.photos == nil ? nil : open(.photo())) {
            if let photos = model.photos, let zone = model.facts.zone {
                if photos.isEmpty {
                    ClientsLine("No photos yet.")
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 270 : 150), spacing: Metrics.space12, alignment: .top)], spacing: Metrics.space12) {
                        ForEach(photos) { photo in
                            let day = ClientWords.date(photo.at, in: zone)
                            VStack(alignment: .leading, spacing: Metrics.space4) {
                                ClientsPicture(
                                    session: model.session,
                                    salon: model.salon,
                                    file: .photo(photo.id),
                                    label: "\(photo.kind.name), \(day), \(DayWords.time(photo.at, in: zone))",
                                    onOpen: { sheet = .picture(photo) }
                                )
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(verbatim: photo.kind.name)
                                        .font(.subheadline)
                                    Text(verbatim: day)
                                        .font(.footnote)
                                }
                                .foregroundStyle(Palette.secondaryText.color)
                                .padding(.horizontal, Metrics.space4)
                                .accessibilityHidden(true)
                            }
                            .transition(.opacity)
                        }
                    }
                    .motion(Motion.noticeIn, value: photos.map(\.id))
                }
            } else if model.restFailure == nil {
                ClientsHeldRows(count: 1, label: "Getting the photos")
            }
            if model.hasMorePhotos {
                ClientsLink(model.isLoadingPhotos ? "Getting older photos" : "Show older photos") {
                    Task { await model.loadMorePhotos() }
                }
                .disabled(model.isLoadingPhotos)
            }
        }
    }

    // MARK: Papers

    private func documents(_ detail: PetDetail) -> some View {
        let missing = detail.required.filter { $0.state == .missing }
        return ClientsPart(title: String(localized: "Documents"), adds: "Add a document", onAct: open(.document())) {
            VStack(alignment: .leading, spacing: Metrics.space12) {
                if !missing.isEmpty {
                    EntryCard {
                        ForEach(Array(missing.enumerated()), id: \.element.kind) { index, paper in
                            if index > 0 { EntryDivider() }
                            ClientsRow {
                                ClientsLines(title: paper.kind.name, isStrong: false, lines: [
                                    .init(text: String(localized: "Missing"), tone: .bad),
                                ])
                            }
                        }
                    }
                }
                if !detail.documents.isEmpty {
                    ClientsRows(detail.documents) { document in
                        let line = document.state.line(expiresOn: document.expiresOn)
                        ClientsRow(onOpen: edit(.review(document)) ?? open(.paper(document))) {
                            ClientsLines(title: document.title, isStrong: false, lines: [
                                .init(text: line.text, tone: line.tone),
                                document.state == .rejected ? document.rejectionReason.map { .init(text: $0) } : nil,
                            ])
                        }
                    }
                } else if missing.isEmpty {
                    ClientsLine("No documents yet.")
                }
            }
        }
    }

    private var notes: some View {
        ClientsPart(title: String(localized: "Notes"), adds: "Add a note", onAct: open(.note)) {
            if let notes = model.notes {
                if notes.isEmpty {
                    ClientsLine("No notes yet.")
                } else {
                    ClientsRows(notes) { note in
                        WrittenWords(
                            title: note.kind.name,
                            words: ClientWords.translated(note.text, from: note.language, note.translation),
                            foot: model.facts.zone.map { zone in
                                [model.facts.name(of: note.authorId), ClientWords.date(note.at, in: zone)].compactMap(\.self).joined(separator: ", ")
                            }
                        )
                    }
                }
            } else if model.restFailure == nil {
                ClientsHeldRows(count: 2, label: "Getting the notes")
            }
            if model.hasMoreNotes {
                ClientsLink(model.isLoadingNotes ? "Getting older notes" : "Show older notes") {
                    Task { await model.loadMoreNotes() }
                }
                .disabled(model.isLoadingNotes)
            }
        }
    }

    @ViewBuilder
    private func prices(_ detail: PetDetail) -> some View {
        if let services = model.services {
            let own = detail.prices.compactMap { price in services.first { $0.id == price.serviceId }.map { (price: price, service: $0) } }
            ClientsPart(title: String(localized: "Prices for \(detail.pet.name)"), action: "Edit", onAct: model.canSetPrices ? open(.prices) : nil) {
                if own.isEmpty {
                    ClientsLine("The salon's prices for this size.")
                } else {
                    EntryCard {
                        ForEach(Array(own.enumerated()), id: \.element.service.id) { index, line in
                            if index > 0 { EntryDivider() }
                            EntryRow(
                                verbatim: line.service.name.text(in: .current),
                                value: line.price.priceCents.map { DayWords.money($0) } ?? String(localized: "The salon's price"),
                                note: line.price.minutes.map { String(localized: "\($0) minutes") }
                            )
                        }
                    }
                }
            }
        }
    }

    private func more(_ pet: PetFacts) -> some View {
        ActionRows(rows: pet.status == .active
            ? [
                ActionRow(id: "archived", title: "\(pet.name) no longer comes") { sheet = .status(.archived) },
                ActionRow(id: "deceased", title: "\(pet.name) passed away") { sheet = .status(.deceased) },
            ]
            : [ActionRow(id: "active", title: "\(pet.name) comes to the salon again") { sheet = .status(.active) }])
    }

    // MARK: Sheets

    @ViewBuilder
    private func content(_ sheet: PetSheet) -> some View {
        switch sheet {
        case .facts:
            if let pet = model.detail?.pet { PetFactsSheet(model: model, before: pet, done: done) }
        case .again:
            if let pet = model.detail?.pet {
                NewBookingView(session: model.session, salon: model.salon, start: .init(customerId: pet.clientId, petId: pet.id, again: .init())) { _ in }
            }
        case .alert: AddAlertSheet(model: model, done: done)
        case .removeAlert(let alert): RemoveAlertSheet(model: model, record: alert, done: done)
        case .note: AddNoteSheet(model: model, done: done)
        case .prices: PetPricesSheet(model: model, done: done)
        case .document(let file): AddDocumentSheet(model: model, file: file, done: done)
        case .review(let document): ReviewDocumentSheet(model: model, document: document, done: done)
        case .paper(let document):
            ClientsSheet(title: document.title, text: document.state.line(expiresOn: document.expiresOn).text) {
                ClientsPicture(session: model.session, salon: model.salon, file: .document(document.id), label: document.title, isWhole: true)
            }
        case .photo(let file): AddPhotoSheet(model: model, file: file, done: done)
        case .picture(let photo):
            ClientsSheet(
                title: photo.kind.name,
                text: model.facts.zone.map { "\(ClientWords.date(photo.at, in: $0)), \(DayWords.time(photo.at, in: $0))" }
            ) {
                ClientsPicture(session: model.session, salon: model.salon, file: .photo(photo.id), label: photo.kind.name, isWhole: true)
            }
        case .status(let status): PetStatusSheet(model: model, status: status, done: done)
        }
    }
}

// MARK: Rows

private struct AlertRow: View {
    let alert: PetAlert
    let onRemove: (() -> Void)?

    var body: some View {
        let note = alert.note(for: .current)
        // An alert of its own kind is named by what the salon wrote.
        let isOwn = alert.code == .other && note != nil
        let name = isOwn ? note?.main ?? alert.code.name : alert.code.name
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                Image(systemName: "exclamationmark.triangle")
                    .fontWeight(.medium)
                    .foregroundStyle(Palette.caution.color)
                    .accessibilityLabel("Alert")
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: name)
                        .font(.headline)
                        .foregroundStyle(Palette.text.color)
                    if !isOwn, let note {
                        Text(verbatim: note.main)
                            .font(.body)
                            .foregroundStyle(Palette.text.color)
                    }
                    if let original = note?.original { AsWritten(text: original) }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if let onRemove {
                OptionsMenu(label: String(localized: "Options for \(name)")) {
                    Button("Remove the alert", role: .destructive, action: onRemove)
                }
            }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space4)
        .padding(.vertical, Metrics.space4)
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
    }
}

/// The words as they were written, under their automatic translation.
private struct AsWritten: View {
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Translated automatically. As it was written:")
            Text(verbatim: text)
        }
        .font(.footnote)
        .foregroundStyle(Palette.secondaryText.color)
    }
}

/// Something a person wrote, under what it is about.
private struct WrittenWords: View {
    let title: String
    let words: (main: String, original: String?)
    var foot: String?

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            Text(verbatim: title)
                .font(.headline)
            Text(verbatim: words.main)
                .font(.body)
            if let original = words.original { AsWritten(text: original) }
            if let foot {
                Text(verbatim: foot)
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .foregroundStyle(Palette.text.color)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
