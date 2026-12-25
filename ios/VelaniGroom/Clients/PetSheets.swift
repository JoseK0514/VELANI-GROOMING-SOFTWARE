import SwiftUI

struct PetFactsSheet: View {
    let model: PetModel
    /// The pet as it was when the sheet opened.
    @State private var before: PetFacts
    @State private var draft: PetFactsDraft
    @State private var done: String?

    init(model: PetModel, before: PetFacts, done: String? = nil) {
        self.model = model
        _before = State(initialValue: before)
        _draft = State(initialValue: PetFactsDraft(before, language: .current))
        _done = State(initialValue: done)
    }

    private var today: String { model.today ?? "9999-12-31" }

    var body: some View {
        let problems = draft.problems(today: today)
        let groomers = model.facts.staff.filter(\.isGroomer)
        ClientsSheet(
            title: String(localized: "Edit \(before.name)"),
            action: String(localized: "Save"),
            canAct: draft.fields(before: before, today: today) != nil,
            progress: model.sender.progress(.savingPet),
            done: done,
            onAct: save
        ) {
            ClientsField(label: "Name", kind: .name, text: $draft.name)
            ClientsChoice("Kind of animal", Species.allCases, name: \.name, chosen: draft.species) { draft.species = $0 }
            ClientsChoice("Size", PetSize.allCases, name: \.shortName, chosen: draft.size) { draft.size = $0 }
            ClientsField(label: "Breed", text: $draft.breed)
            ClientsField(label: "Coat", text: $draft.coat, prompt: String(localized: "Curly, double, long"))
            ClientsField(
                label: "Weight in pounds",
                kind: .number,
                text: $draft.pounds,
                problem: problems.contains(.pounds) ? String(localized: "Write a number, such as 62 or 7.5.") : nil,
                maxLength: 7
            )
            ClientsDateField(
                label: "Birth date",
                text: $draft.birthDate,
                today: model.today,
                isPast: true,
                problem: problems.contains(.birthDate) ? String(localized: "A birth date is today or earlier.") : nil
            )
            RowCard {
                PickRow(title: String(localized: "The date is a guess"), isChosen: draft.isBirthDateApproximate) { draft.isBirthDateApproximate.toggle() }
            }
            ClientsField(label: "How the client likes it", kind: .lines, text: $draft.preferences, maxLength: 4000)
            if ClientEntry.filled(draft.preferences) != nil {
                ClientsLanguage(title: "Written in", chosen: $draft.preferencesLanguage)
            }
            ClientsField(
                label: "Weeks between visits",
                kind: .number,
                text: $draft.weeks,
                problem: problems.contains(.weeks) ? String(localized: "Write a whole number of weeks.") : nil,
                maxLength: 3
            )
            if !groomers.isEmpty {
                ClientsChoice(
                    "Preferred groomer",
                    [String?.none] + groomers.map { Optional($0.id) },
                    name: { id in groomers.first { $0.id == id }?.name ?? String(localized: "Anyone") },
                    chosen: .some(draft.preferredGroomerId)
                ) { draft.preferredGroomerId = $0 }
            }
        }
    }

    private func save() async {
        guard let fields = draft.fields(before: before, today: today), await model.save(fields) else { return }
        done = String(localized: "\(fields.name) is saved")
    }
}

struct AddAlertSheet: View {
    let model: PetModel
    /// The choices stay as they were when the sheet opened, so the chosen one is still there after it is saved.
    @State private var codes: [PetAlert.Code]
    @State private var code: PetAlert.Code?
    @State private var detail = ""
    @State private var language = AppLanguage.current
    @State private var done: String?

    init(model: PetModel, done: String? = nil) {
        self.model = model
        _codes = State(initialValue: model.codesLeft)
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Add an alert"),
            action: String(localized: "Add alert"),
            canAct: code.map { $0 != .other || ClientEntry.filled(detail) != nil } ?? false,
            progress: model.sender.progress(.addingAlert),
            done: done,
            onAct: {
                guard let code, await model.addAlert(code, detail: detail, language: language) else { return }
                done = String(localized: "Alert added")
            }
        ) {
            ClientsChoice(
                "What to know",
                codes,
                name: { $0 == .other ? String(localized: "Something else") : $0.name },
                chosen: code
            ) { code = $0 }
            ClientsField(
                label: code == .other ? "What it is" : "More about it",
                kind: .lines,
                text: $detail,
                prompt: code == .other ? nil : String(localized: "When it happens, what helps"),
                maxLength: 500
            )
            if ClientEntry.filled(detail) != nil {
                ClientsLanguage(title: "Written in", chosen: $language)
            }
        }
    }
}

struct RemoveAlertSheet: View {
    let model: PetModel
    let record: PetAlertRecord
    @State private var done: String?

    init(model: PetModel, record: PetAlertRecord, done: String? = nil) {
        self.model = model
        self.record = record
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Remove this alert?"),
            text: String(localized: "\(record.alert.code.name) will no longer show before a groom."),
            action: String(localized: "Remove alert"),
            isDestructive: true,
            progress: model.sender.progress(.removingAlert),
            done: done,
            isShort: true,
            onAct: { if await model.removeAlert(record.id) { done = String(localized: "Alert removed") } }
        ) {}
    }
}

struct AddNoteSheet: View {
    let model: PetModel
    @State private var kind = NoteKind.internal
    @State private var text = ""
    @State private var language = AppLanguage.current
    @State private var done: String?

    init(model: PetModel, done: String? = nil) {
        self.model = model
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Add a note"),
            text: String(localized: "A saved note cannot be changed or erased."),
            action: String(localized: "Save the note"),
            canAct: ClientEntry.filled(text) != nil,
            progress: model.sender.progress(.savingNote),
            done: done,
            onAct: { if await model.addNote(kind, text: text, language: language) { done = String(localized: "Note saved") } }
        ) {
            ClientsField(label: "Note", kind: .lines, text: $text, maxLength: 4000, focuses: true)
            ClientsLanguage(title: "Written in", chosen: $language)
            ClientsChoice("What it is about", NoteKind.allCases, name: \.name, chosen: kind) { kind = $0 }
        }
    }
}

struct PetPricesSheet: View {
    let model: PetModel
    @State private var before: [PetPrice]
    @State private var lines: [PriceLineDraft]
    @State private var done: String?

    init(model: PetModel, done: String? = nil) {
        self.model = model
        let prices = model.detail?.prices ?? []
        _before = State(initialValue: prices)
        _lines = State(initialValue: PriceLineDraft.lines(model.services ?? [], prices))
        _done = State(initialValue: done)
    }

    var body: some View {
        let prices = PriceLineDraft.prices(lines, before: before)
        ClientsSheet(
            title: String(localized: "Prices for \(model.detail?.pet.name ?? "")"),
            action: String(localized: "Save the prices"),
            canAct: prices != nil,
            progress: model.sender.progress(.savingPrices),
            info: ScreenInfo(title: String(localized: "About these prices"), items: [
                .init(text: String(localized: "Leave a field empty to use the salon's price or time.")),
            ]),
            done: done,
            onAct: {
                guard let prices, await model.setPrices(prices) else { return }
                done = String(localized: "Prices saved")
            }
        ) {
            if lines.isEmpty { ClientsLine("The salon has no services yet.") }
            ForEach($lines) { $line in
                PetPriceFields(line: $line, service: model.services?.first { $0.id == line.serviceId }, size: model.detail?.pet.size)
            }
        }
    }
}

private struct PetPriceFields: View {
    @Binding var line: PriceLineDraft
    let service: PricedService?
    let size: PetSize?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let usual = service?.prices.first { $0.size == size }
        let sides = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space12))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Metrics.space12))
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(verbatim: service?.name.text(in: .current) ?? "")
                .font(.headline)
                .foregroundStyle(Palette.text.color)
                .padding(.horizontal, Metrics.space4)
                .accessibilityAddTraits(.isHeader)
            sides {
                ClientsField(
                    label: "Price in dollars",
                    kind: .number,
                    text: $line.dollars,
                    prompt: usual.map { DayWords.price(from: $0.fromCents, to: $0.toCents) },
                    maxLength: 11
                )
                ClientsField(label: "Minutes", kind: .number, text: $line.minutes, maxLength: 4)
            }
            if line.hasProblem {
                ClientsProblem(text: String(localized: "Write a price such as 45 or 45.50, and whole minutes."))
            }
        }
        .animation(.easeOut(duration: 0.2), value: line.hasProblem)
    }
}

struct AddDocumentSheet: View {
    let model: PetModel
    @State private var file: FileModel
    @State private var kind = DocumentKind.vaccinationRecord
    @State private var label = ""
    @State private var expiresOn = ""
    @State private var done: String?

    init(model: PetModel, file: FileModel? = nil, done: String? = nil) {
        self.model = model
        _file = State(initialValue: file ?? FileModel(session: model.session, salon: model.salon, purpose: .document, redraw: PhotoDrawing.jpeg))
        _done = State(initialValue: done)
    }

    var body: some View {
        ClientsSheet(
            title: String(localized: "Add a document"),
            action: String(localized: "Save the document"),
            canAct: file.file != nil && !file.isBusy && (kind != .other || ClientEntry.filled(label) != nil),
            progress: file.progress(.addingDocument),
            done: done,
            onAct: save
        ) {
            ClientsFileField(model: file, label: "Photo or PDF", takesPDF: true)
            ClientsChoice("What it is", [DocumentKind.vaccinationRecord, .other], name: \.name, chosen: kind) { kind = $0 }
            if kind == .other {
                ClientsField(label: "Name of the document", text: $label, maxLength: 500)
            }
            ClientsDateField(label: "Expires on (optional)", text: $expiresOn, today: model.today)
        }
    }

    private func save() async {
        let saved = await file.send { uploadId in
            .addDocument(
                petId: model.petId,
                document: kind,
                uploadId: uploadId,
                label: kind == .other ? ClientEntry.filled(label) : nil,
                expiresOn: ClientEntry.date(expiresOn)
            )
        }
        guard saved else { return }
        done = String(localized: "Document saved")
        model.tookFile()
    }
}

struct ReviewDocumentSheet: View {
    let model: PetModel
    let document: PetDocument
    @State private var expiresOn: String
    @State private var reason = ""
    @State private var isRefusing = false
    @State private var hasTried = false
    @State private var done: String?

    init(model: PetModel, document: PetDocument, done: String? = nil) {
        self.model = model
        self.document = document
        _expiresOn = State(initialValue: document.expiresOn ?? "")
        _done = State(initialValue: done)
    }

    private var lacksDate: Bool { document.kind == .vaccinationRecord && ClientEntry.date(expiresOn) == nil }

    var body: some View {
        ClientsSheet(
            title: document.title,
            text: document.state.line(expiresOn: document.expiresOn).text,
            action: isRefusing ? String(localized: "Do not accept") : String(localized: "Accept the document"),
            isDestructive: isRefusing,
            canAct: !isRefusing || ClientEntry.filled(reason) != nil,
            progress: model.sender.progress(.reviewing),
            done: done,
            extra: ClientsExtra(title: isRefusing ? "Back to accepting it" : "Something is wrong with it") {
                isRefusing.toggle()
            },
            onAct: save
        ) {
            ClientsPicture(session: model.session, salon: model.salon, file: .document(document.id), label: document.title, isWhole: true)
            if isRefusing {
                ClientsField(
                    label: "What is wrong",
                    kind: .lines,
                    text: $reason,
                    prompt: String(localized: "The date cannot be read"),
                    maxLength: 500,
                    focuses: true
                )
                .transition(.opacity)
            } else {
                ClientsDateField(
                    label: "Expires on",
                    text: $expiresOn,
                    today: model.today,
                    problem: hasTried && lacksDate ? String(localized: "Write the date the record expires.") : nil
                )
                .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: isRefusing)
    }

    private func save() async {
        if isRefusing {
            if await model.refuseDocument(document.id, reason: reason) { done = String(localized: "Marked as not accepted") }
        } else if lacksDate {
            hasTried = true
        } else if await model.acceptDocument(document.id, expiresOn: ClientEntry.date(expiresOn)) {
            done = String(localized: "Document accepted")
        }
    }
}

struct AddPhotoSheet: View {
    let model: PetModel
    @State private var file: FileModel
    /// The visit the photo belongs to, as it was when the sheet opened.
    @State private var visit: PetModel.VisitPhotos?
    @State private var kind = PhotoKind.condition
    @State private var done: String?

    init(model: PetModel, file: FileModel? = nil, done: String? = nil) {
        self.model = model
        _file = State(initialValue: file ?? FileModel(session: model.session, salon: model.salon, purpose: .photo, redraw: PhotoDrawing.jpeg))
        _visit = State(initialValue: model.latestVisit)
        _done = State(initialValue: done)
    }

    var body: some View {
        let day = visit.flatMap { visit in model.facts.zone.map { ClientWords.date(visit.at, in: $0) } }
        ClientsSheet(
            title: String(localized: "Add a photo"),
            text: day.map { String(localized: "For the visit on \($0)") },
            action: String(localized: "Save the photo"),
            canAct: visit != nil && file.file != nil && !file.isBusy,
            progress: file.progress(.addingPhoto),
            done: done,
            onAct: save
        ) {
            ClientsFileField(model: file, label: "Photo")
            VStack(alignment: .leading, spacing: Metrics.space8) {
                ClientsChoice("When it was taken", PhotoKind.allCases, name: \.name, chosen: kind) { kind = $0 }
                if kind == .reportCard, !model.allows(.reportCardPhotos) {
                    ClientsProblem(
                        text: String(localized: "This client has not said yes to photos for the report card."),
                        color: Palette.caution.color
                    )
                }
            }
            .animation(.easeOut(duration: 0.2), value: kind)
        }
    }

    private func save() async {
        guard let visit else { return }
        let saved = await file.send { .addPhoto(petId: model.petId, photo: kind, uploadId: $0, visitId: visit.visitId) }
        guard saved else { return }
        done = String(localized: "Photo saved")
        model.tookFile()
    }
}

struct PetStatusSheet: View {
    let model: PetModel
    let status: PetStatus
    @State private var done: String?

    init(model: PetModel, status: PetStatus, done: String? = nil) {
        self.model = model
        self.status = status
        _done = State(initialValue: done)
    }

    var body: some View {
        let name = model.detail?.pet.name ?? ""
        ClientsSheet(
            title: title(name),
            text: status == .active ? nil : String(localized: "No new visits can be booked for \(name). Every visit and document stays on file."),
            action: String(localized: "Save"),
            progress: model.sender.progress(.savingPet),
            done: done,
            isShort: true,
            onAct: { if await model.setStatus(status) { done = String(localized: "\(name) is saved") } }
        ) {}
    }

    private func title(_ name: String) -> String {
        switch status {
        case .active: String(localized: "Does \(name) come again?")
        case .archived: String(localized: "\(name) no longer comes?")
        case .deceased: String(localized: "\(name) passed away?")
        }
    }
}
