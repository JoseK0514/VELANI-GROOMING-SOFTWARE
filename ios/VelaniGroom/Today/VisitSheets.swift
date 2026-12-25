import SwiftUI

/// The decisions a visit asks for, each on its own sheet.
enum VisitSheet: String, Identifiable {
    case price
    case ready
    case undoCheckIn
    case startAnyway

    var id: String { rawValue }
}

extension VisitModel {
    /// What a sheet shows about its own step: the line while it saves and once it is saved, and the reason when it failed.
    func progress(of work: Work, pet: String, in zone: TimeZone) -> (saving: Saving?, notice: Notice?) {
        if (working ?? done) == work { return (saving(pet: pet), nil) }
        guard let trouble, trouble.work == work, !trouble.isOvertaken else { return (nil, nil) }
        return (nil, trouble.notice(in: zone))
    }

    /// The step on its way to the server, or the one it just confirmed.
    func saving(pet: String) -> Saving? {
        (working ?? done).map { Saving(working: $0.line(pet: pet), done: $0.doneLine(pet: pet), isDone: working == nil) }
    }
}

/// The price staff and the client agree on before grooming starts.
struct PriceSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var draft: PriceDraft
    @Environment(\.dismiss) private var dismiss

    init(model: VisitModel, detail: VisitDetail, zone: TimeZone) {
        self.model = model
        self.zone = zone
        _draft = State(initialValue: PriceDraft(detail))
    }

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: .savingPrice, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "Price for \(pet)"),
            action: String(localized: "Accept \(DayWords.money(draft.totalCents))"),
            saving: progress.saving,
            notice: progress.notice,
            onAct: save
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Services")
                EntryCard {
                    ForEach(Array(draft.services.enumerated()), id: \.element.id) { index, line in
                        if index > 0 { EntryDivider() }
                        if line.isRange {
                            AmountStepper(
                                title: line.service.name.text(in: .current),
                                note: String(localized: "Quoted \(DayWords.money(line.service.fromCents)) to \(DayWords.money(line.service.toCents))"),
                                value: DayWords.money(line.cents),
                                canLower: draft.canLower(line.id),
                                canRaise: draft.canRaise(line.id),
                                lower: { draft.lower(line.id) },
                                raise: { draft.raise(line.id) }
                            )
                        } else {
                            EntryRow(verbatim: line.service.name.text(in: .current), value: DayWords.money(line.cents))
                        }
                    }
                }
            }
            extras
            EntryCard {
                HStack(alignment: .firstTextBaseline) {
                    Text("Total")
                    Spacer(minLength: Metrics.space16)
                    Text(verbatim: DayWords.money(draft.totalCents))
                        .monospacedDigit()
                }
                .font(.body.weight(.semibold))
                .foregroundStyle(Palette.text.color)
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .frame(minHeight: Metrics.minimumTarget)
                .accessibilityElement(children: .combine)
            }
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Accepted by")
                RowCard {
                    ForEach(Array(draft.people.enumerated()), id: \.element.id) { index, person in
                        if index > 0 { EntryDivider() }
                        PickRow(title: person.name, isChosen: draft.acceptedBy == person) { draft.acceptedBy = person }
                    }
                }
            }
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("How they accepted")
                RowCard {
                    ForEach(Array(AcceptanceMethod.allCases.enumerated()), id: \.element) { index, method in
                        if index > 0 { EntryDivider() }
                        PickRow(title: method.name, isChosen: draft.method == method) { draft.method = method }
                    }
                }
            }
        }
        .task { await model.loadSurcharges() }
        .onChange(of: model.surcharges, initial: true) { _, list in
            if let list { draft.surcharges = list }
        }
    }

    @ViewBuilder private var extras: some View {
        if model.surcharges == nil {
            if model.surchargesFailure != nil {
                StatusNote(
                    .failed,
                    title: "Extra charges not read.",
                    detail: String(localized: "The price can be saved without them."),
                    actionTitle: "Try again"
                ) {
                    Task { await model.loadSurcharges() }
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space8)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            } else {
                WorkingLine("Getting the extra charges")
            }
        }
        if !draft.surcharges.isEmpty {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Extra charges")
                RowCard {
                    ForEach(Array(draft.surcharges.enumerated()), id: \.element.id) { index, surcharge in
                        if index > 0 { EntryDivider() }
                        PickRow(
                            title: surcharge.name.text(in: .current),
                            value: DayWords.money(surcharge.amountCents),
                            isChosen: draft.includes(surcharge)
                        ) {
                            draft.toggle(surcharge)
                        }
                    }
                }
            }
        }
    }

    private func save() {
        Task {
            if await model.accept(draft.accepted(in: .current)) == .overtaken { dismiss() }
        }
    }
}

/// How the grooming ended, said once when the pet is ready.
struct ReadySheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var outcome: ServiceOutcome = .complete
    @State private var reason = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: .markingReady, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "\(pet) is ready"),
            action: progress.notice == nil ? String(localized: "Mark ready") : String(localized: "Try again"),
            canAct: outcome == .complete || !said.isEmpty,
            saving: progress.saving,
            notice: progress.notice,
            onAct: save
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Outcome")
                RowCard {
                    ForEach(Array(ServiceOutcome.allCases.enumerated()), id: \.element) { index, choice in
                        if index > 0 { EntryDivider() }
                        PickRow(title: choice.name, isChosen: outcome == choice) { outcome = choice }
                    }
                }
            }
            if outcome != .complete {
                EntryField(label: "Reason", prompt: "What happened", text: $reason)
            }
            Text(verbatim: callLine)
                .font(.footnote)
                .foregroundStyle(Palette.secondaryText.color)
                .padding(.horizontal, Metrics.space4)
        }
    }

    private var said: String { reason.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// Nothing messages the client yet, so the sheet says who to call.
    private var callLine: String {
        let contacts = model.detail?.contacts ?? []
        if let name = (contacts.first(where: \.isPrimary) ?? contacts.first)?.name {
            return String(localized: "The app does not message clients yet. Call \(name) once this is saved.")
        }
        return String(localized: "The app does not message clients yet. Call the client once this is saved.")
    }

    private func save() {
        Task {
            if await model.markReady(outcome, reason: outcome == .complete ? nil : said) == .overtaken { dismiss() }
        }
    }
}

/// Takes back a check-in made by mistake. The reason stays in the visit's history.
struct UndoCheckInSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason: UndoReason?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: .undoingCheckIn, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "Undo check-in"),
            text: String(localized: "\(pet) returns to Arriving. The check-in stays in the history."),
            action: progress.notice == nil ? String(localized: "Undo check-in") : String(localized: "Try again"),
            canAct: reason != nil,
            saving: progress.saving,
            notice: progress.notice,
            onAct: save
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Reason")
                RowCard {
                    ForEach(Array(UndoReason.allCases.enumerated()), id: \.element) { index, choice in
                        if index > 0 { EntryDivider() }
                        PickRow(title: choice.text, isChosen: reason == choice) { reason = choice }
                    }
                }
            }
        }
    }

    private func save() {
        guard let reason else { return }
        Task {
            if await model.undoCheckIn(reason: reason.text) == .overtaken { dismiss() }
        }
    }
}

/// An owner starts grooming while something required is missing, and says why.
struct StartAnywaySheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: .starting, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "Start without these?"),
            text: String(localized: "Your reason stays in the history of this visit."),
            action: progress.notice == nil ? String(localized: "Start grooming") : String(localized: "Try again"),
            canAct: !said.isEmpty,
            saving: progress.saving,
            notice: progress.notice,
            onAct: save
        ) {
            if let detail = model.detail {
                MissingCard(detail: detail)
            }
            EntryField(label: "Reason", prompt: "Why grooming can start", text: $reason)
        }
    }

    private var said: String { reason.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func save() {
        Task {
            if await model.start(exceptionReason: said) == .overtaken { dismiss() }
        }
    }
}

/// What the salon still needs before grooming may start.
struct MissingCard: View {
    let detail: VisitDetail

    var body: some View {
        let names = detail.missingDocuments.map(\.name) + detail.missingAgreements.map { $0.text(in: .current) }
        EntryCard {
            ForEach(Array(names.enumerated()), id: \.offset) { index, name in
                if index > 0 { EntryDivider() }
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                    Image(systemName: "exclamationmark.circle")
                        .fontWeight(.medium)
                        .foregroundStyle(Palette.danger.color)
                        .accessibilityHidden(true)
                    Text(verbatim: name)
                        .font(.body)
                        .foregroundStyle(Palette.text.color)
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
        }
    }
}
