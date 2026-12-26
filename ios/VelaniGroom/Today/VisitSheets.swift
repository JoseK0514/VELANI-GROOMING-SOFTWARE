import SwiftUI

/// The decisions a visit asks for, each on its own sheet.
enum VisitSheet: String, Identifiable {
    case price
    /// The same price, once the pet is ready and it can only go down.
    case lowerPrice
    case ready
    case returning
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

/// The price staff and the client agree on. Until the pet is ready the
/// services can change with it. After that an owner can only lower it.
struct PriceSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var draft: PriceDraft
    @Environment(\.dismiss) private var dismiss

    /// - Parameter start: For a debug scene: the price as it is filled in.
    init(model: VisitModel, detail: VisitDetail, zone: TimeZone, start: PriceDraft? = nil) {
        self.model = model
        self.zone = zone
        _draft = State(initialValue: start ?? PriceDraft(detail))
    }

    private var isOwner: Bool { model.salon.roles.owner }
    private var needsOwner: Bool { !isOwner && draft.needsOwner }

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: draft.onlyLowers ? .loweringPrice : .savingPrice, pet: pet, in: zone)
        SheetPage(
            title: draft.onlyLowers ? String(localized: "Lower the price for \(pet)") : String(localized: "Price for \(pet)"),
            action: action,
            canAct: !needsOwner && draft.discountProblem == nil,
            saving: progress.saving,
            notice: needsOwner
                ? Notice(head: String(localized: "An owner has to accept this."), detail: String(localized: "Part of it costs less than what was agreed."))
                : progress.notice,
            noticeIsReview: needsOwner,
            onAct: save
        ) {
            Group {
                services
                if !draft.onlyLowers { extras }
                if isOwner { discount }
                total
                acceptance
            }
            .environment(\.linksLead, true)
        }
        .task { await model.loadSurcharges() }
        .onChange(of: model.surcharges, initial: true) { _, list in
            if let list { draft.list(list) }
        }
        .offering(model, to: $draft)
    }

    private var action: String {
        let total = DayWords.money(draft.totalCents)
        if !draft.onlyLowers { return String(localized: "Accept \(total)") }
        return draft.discountProblem == nil ? String(localized: "Lower to \(total)") : String(localized: "Lower the price")
    }

    // MARK: Services

    private var services: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle("Services")
            if draft.isChoosing {
                ServiceChoices(visit: model, draft: $draft)
            } else {
                EntryCard {
                    ForEach(Array(draft.services.enumerated()), id: \.element.id) { index, line in
                        if index > 0 { EntryDivider() }
                        if line.isRange, !draft.onlyLowers {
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
                            AgreedLine(title: line.service.name.text(in: .current), cents: line.cents)
                        }
                    }
                    if draft.onlyLowers {
                        ForEach(draft.surcharges.filter(draft.includes)) { extra in
                            EntryDivider()
                            AgreedLine(title: extra.name.text(in: .current), cents: extra.amountCents)
                        }
                    }
                }
            }
            if !draft.onlyLowers {
                LinkButton(draft.isChoosing ? "Done choosing" : "Change the services") {
                    if !draft.isChoosing { Task { await model.loadOffers() } }
                    draft.isChoosing.toggle()
                }
            }
        }
    }

    // MARK: Extra charges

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

    // MARK: What an owner takes off

    @ViewBuilder private var discount: some View {
        if let discount = draft.discount {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Discount")
                Picker("Discount", selection: Binding(
                    get: { discount.way },
                    set: { way in
                        // An amount in dollars says nothing in percent.
                        guard way != discount.way else { return }
                        draft.discount?.way = way
                        draft.discount?.amount = ""
                    }
                )) {
                    Text("Dollars").tag(PriceDraft.Discount.Way.dollars)
                    Text("Percent").tag(PriceDraft.Discount.Way.percent)
                }
                .pickerStyle(.segmented)
                EntryCard {
                    AmountField(
                        label: "Take off",
                        text: Binding(get: { discount.amount }, set: { draft.discount?.amount = $0 }),
                        prompt: "0",
                        unit: discount.way == .percent ? "%" : "$",
                        problem: draft.discountText
                    )
                }
                EntryField(
                    label: "Reason",
                    prompt: "Why it costs less",
                    text: Binding(get: { discount.reason }, set: { draft.discount?.reason = String($0.prefix(500)) })
                )
                .padding(.top, Metrics.space8)
                if !draft.onlyLowers {
                    LinkButton("Remove the discount") { draft.discount = nil }
                }
            }
        } else {
            LinkButton("Give a discount") { draft.discount = PriceDraft.Discount() }
        }
    }

    // MARK: The total

    private var total: some View {
        EntryCard {
            if draft.onlyLowers, let before = draft.beforeCents {
                AgreedLine(title: String(localized: "Price accepted"), cents: before)
                EntryDivider()
            }
            if draft.discountCents > 0 {
                AgreedLine(title: String(localized: "Discount"), cents: -draft.discountCents)
                EntryDivider()
            }
            AgreedLine(
                title: draft.onlyLowers ? String(localized: "New price") : String(localized: "Total"),
                cents: draft.totalCents,
                isTotal: true
            )
            if draft.giveBackCents > 0, draft.discountProblem == nil {
                EntryDivider()
                AgreedLine(title: String(localized: "To give back"), cents: draft.giveBackCents)
            }
        }
    }

    @ViewBuilder private var acceptance: some View {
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

    private func save() {
        Task {
            if await model.accept(draft.accepted(in: .current)) == .overtaken { dismiss() }
        }
    }
}

/// One line of a price: what it is for, and how much. The total stands out.
struct AgreedLine: View {
    let title: String
    let amount: String
    var isTotal = false

    init(title: String, amount: String, isTotal: Bool = false) {
        self.title = title
        self.amount = amount
        self.isTotal = isTotal
    }

    init(title: String, cents: Int, isTotal: Bool = false) {
        self.init(title: title, amount: cents < 0 ? "−" + DayWords.money(-cents) : DayWords.money(cents), isTotal: isTotal)
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                name
                Spacer(minLength: 0)
                value
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name
                value
            }
        }
        .fontWeight(isTotal ? .semibold : nil)
        .foregroundStyle(Palette.text.color)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        Text(verbatim: title)
            .foregroundStyle(isTotal ? Palette.text.color : Palette.secondaryText.color)
    }

    private var value: some View {
        Text(verbatim: amount).monospacedDigit()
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

/// Sends a ready pet back for more work. The reason stays in the visit's history.
struct ReturnSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason: ReturnReason?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let pet = model.visit?.petName ?? ""
        let progress = model.progress(of: .returning, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "Return \(pet) to grooming"),
            text: String(localized: "Call the client if they already know \(pet) was ready."),
            action: progress.notice == nil ? String(localized: "Return to grooming") : String(localized: "Try again"),
            canAct: reason != nil,
            saving: progress.saving,
            notice: progress.notice,
            onAct: save
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Reason")
                RowCard {
                    ForEach(Array(ReturnReason.allCases.enumerated()), id: \.element) { index, choice in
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
            if await model.returnToGrooming(reason: reason.text) == .overtaken { dismiss() }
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
