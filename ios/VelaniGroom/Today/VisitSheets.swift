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
    /// The step on its way to the server, or the one it just confirmed.
    func saving(pet: String) -> Saving? {
        (working ?? done).map { Saving(working: $0.line(pet: pet), done: $0.doneLine(pet: pet), isDone: working == nil) }
    }
}

/// A sheet for one step of a visit: its button, what is being saved, what was,
/// or why it was not. While nobody knows whether it was saved, the button
/// reads the visit, and the same step can be sent again under it.
struct StepSheet<Content: View>: View {
    let model: VisitModel
    let zone: TimeZone
    let work: VisitModel.Work
    let title: String
    var text: String?
    let action: String
    var canAct = true
    /// Something the person has to know before they press the button.
    var notice: Notice?
    var line: BarLine?
    var closeTitle: String?
    let send: () async -> VisitModel.Outcome
    @ViewBuilder let content: Content

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let isMine = (model.working ?? model.done) == work
        let trouble = model.trouble.flatMap { $0.work == work && !$0.isOvertaken ? $0 : nil }
        let isLost = trouble?.isUnconfirmed ?? false
        let before = isLost ? nil : notice
        SheetPage(
            title: title,
            text: text,
            action: isLost ? work.checkTitle : trouble != nil && !work.isPrice ? String(localized: "Try again") : action,
            canAct: isLost || canAct,
            working: model.isChecking ? String(localized: "Checking the visit") : nil,
            saving: isMine ? model.saving(pet: model.visit?.petName ?? "") : nil,
            notice: before ?? trouble?.notice(in: zone),
            noticeIsReview: isLost || before != nil,
            closeTitle: closeTitle,
            second: isLost ? BarStep(title: String(localized: "Send it again")) { run { await model.sendAgain() } } : nil,
            line: isLost || before != nil ? nil : line,
            onAct: { if isLost { run { await model.check() } } else { run(send) } }
        ) {
            content
        }
    }

    /// Someone else changed the visit first. The page behind says where it stands.
    private func run(_ step: @escaping () async -> VisitModel.Outcome) {
        Task {
            if await step() == .overtaken { dismiss() }
        }
    }
}

/// The price staff and the client agree on. Until the pet is ready the
/// services can change with it. After that an owner can only lower it.
///
/// The visit keeps what is filled in, so it is still there after another visit
/// was opened, or after the agreements were signed.
struct PriceSheet: View {
    let model: VisitModel
    let staff: [StaffMember]
    let zone: TimeZone
    @State private var draft: PriceDraft
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// - Parameter start: For a debug scene: the price as it is filled in.
    init(model: VisitModel, detail: VisitDetail, staff: [StaffMember], zone: TimeZone, start: PriceDraft? = nil) {
        self.model = model
        self.staff = staff
        self.zone = zone
        _draft = State(initialValue: start ?? model.openPrice() ?? PriceDraft(detail))
    }

    private var isOwner: Bool { model.salon.roles.owner }
    private var needsOwner: Bool { !isOwner && draft.needsOwner }

    var body: some View {
        let pet = model.visit?.petName ?? ""
        ScrollViewReader { scroll in
            StepSheet(
                model: model,
                zone: zone,
                work: draft.onlyLowers ? .loweringPrice : .savingPrice,
                title: draft.onlyLowers ? String(localized: "Lower the price for \(pet)") : String(localized: "Price for \(pet)"),
                action: action,
                canAct: !needsOwner,
                notice: needsOwner ? draft.ownerNotice(staff) : nil,
                line: draft.agreementLine.map { BarLine(text: $0, onEdit: draft.need == nil ? { show(.person, scroll) } : nil) },
                // Closing it loses nothing.
                closeTitle: String(localized: "Close"),
                send: save
            ) {
                Group {
                    services
                    if !draft.onlyLowers { extras }
                    if isOwner { discount.id(PriceDraft.Need.discount) }
                    total
                    acceptance
                }
                .environment(\.linksLead, true)
            }
            .task(id: draft.asks) {
                guard draft.asks > 0, let need = draft.missing else { return }
                // What is missing is said under it, and cannot be scrolled to before it has its place.
                try? await Task.sleep(for: .milliseconds(80))
                guard !Task.isCancelled else { return }
                show(need, scroll)
            }
            .onChange(of: draft.acceptedBy) {
                // The second question stands under the first, with its title and its answers together.
                guard draft.need == .method else { return }
                withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(PriceDraft.Need.method) }
            }
            .animation(reduceMotion ? nil : Motion.noticeIn.animation, value: draft.agreementLine == nil)
        }
        .task { await model.loadSurcharges() }
        .onChange(of: model.surcharges, initial: true) { _, list in
            if let list { draft.list(list) }
        }
        .offering(model, to: $draft)
        .onChange(of: draft) { _, draft in model.priceEdited(draft) }
    }

    /// Brings what the press found missing into view.
    private func show(_ need: PriceDraft.Need, _ scroll: ScrollViewProxy) {
        // It is said under a list, so the end of a long one is what has to be seen.
        let anchor: UnitPoint = need == .person || need == .method ? .bottom : .center
        withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(need, anchor: anchor) }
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
                            PriceRow(draft: $draft, line: line)
                                .id(draft.amountProblem(line.id) == nil ? AnyHashable(line.id) : AnyHashable(PriceDraft.Need.amount))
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
                            picksSeveral: true,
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
                if draft.missing == .discount, draft.discountProblem == .noReason {
                    FieldProblem(text: String(localized: "Write why it costs less."))
                }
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
            if draft.missing == .person { FieldProblem(text: String(localized: "Choose who accepts the price.")) }
        }
        .id(PriceDraft.Need.person)
        VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle("How they accepted")
            RowCard {
                ForEach(Array(AcceptanceMethod.allCases.enumerated()), id: \.element) { index, method in
                    if index > 0 { EntryDivider() }
                    PickRow(title: method.name, isChosen: draft.method == method) { draft.method = method }
                }
            }
            if draft.missing == .method { FieldProblem(text: String(localized: "Choose how they accepted.")) }
        }
        .id(PriceDraft.Need.method)
    }

    private func save() async -> VisitModel.Outcome {
        closesKeyboard()
        guard draft.need == nil else {
            draft.asks += 1
            return .notSaved
        }
        return await model.accept(draft.accepted(in: .current))
    }
}

/// A service quoted as a range: its price moves in steps, or is typed to the cent.
private struct PriceRow: View {
    @Binding var draft: PriceDraft
    let line: PriceDraft.ServiceLine

    @FocusState private var isFocused: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let title = line.service.name.text(in: .current)
        // Chosen by text size and not by width, so typing never moves the field and closes the keyboard.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: Metrics.space8))
        let quote = String(localized: "Quoted \(DayWords.money(line.service.fromCents)) to \(DayWords.money(line.service.toCents))")
        let problem = draft.typedPriceText(line.id)
        VStack(alignment: .leading, spacing: Metrics.space4) {
            layout {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: title)
                        .font(.body)
                        .foregroundStyle(Palette.text.color)
                    Text(verbatim: quote)
                        .font(.footnote)
                        .foregroundStyle(Palette.secondaryText.color)
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                HStack(spacing: 0) {
                    turn("minus", String(localized: "Lower \(title)"), isOn: draft.canLower(line.id)) { draft.lower(line.id) }
                    field(title, quote, problem)
                    turn("plus", String(localized: "Raise \(title)"), isOn: draft.canRaise(line.id)) { draft.raise(line.id) }
                }
            }
            if let problem { FieldProblem(text: problem).padding(.horizontal, -Metrics.space4) }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space8)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .onChange(of: isFocused) { _, isFocused in
            // The whole amount is chosen, so typing replaces it.
            guard isFocused else { return }
            Task { @MainActor in
                UIApplication.shared.sendAction(#selector(UIResponder.selectAll(_:)), to: nil, from: nil, for: nil)
            }
        }
        .settles(with: problem)
        .keepsInSight(problem, while: isFocused)
    }

    private func field(_ title: String, _ quote: String, _ problem: String?) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(verbatim: "$")
                .fixedSize()
                .accessibilityHidden(true)
            // The hidden words give the field the width of what is typed.
            Text(verbatim: draft.typedText(line.id).isEmpty ? "0" : draft.typedText(line.id))
                .lineLimit(1)
                // The amount is always whole. The name beside it takes the room that is left.
                .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
                .padding(.trailing, 4)
                .frame(minWidth: 48, alignment: .leading)
                .hidden()
                .overlay {
                    TextField(
                        text: Binding(
                            get: { draft.typedText(line.id) },
                            set: { draft.type(String($0.prefix(9)), for: line.id) }
                        ),
                        prompt: Text(verbatim: "0").foregroundStyle(Palette.secondaryText.color)
                    ) { Text(verbatim: title) }
                        // At the largest text on the smallest iPhone the figures shrink and are never cut.
                        .minimumScaleFactor(0.5)
                        .keyboardType(.decimalPad)
                        .focused($isFocused)
                        .accessibilityLabel(Text(verbatim: title))
                        .accessibilityHint(Text(verbatim: problem ?? quote))
                }
        }
        .font(.body.weight(.semibold))
        .monospacedDigit()
        .foregroundStyle(Palette.text.color)
        .padding(.horizontal, Metrics.space8)
        .frame(minHeight: Metrics.minimumTarget)
        .background(Palette.fill.color, in: RoundedRectangle(cornerRadius: Metrics.space8, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
    }

    private func turn(_ symbol: String, _ label: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                // The sign stays inside its circle at the largest text sizes.
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .foregroundStyle(isOn ? Palette.accentText.color : Palette.onFill.color)
                .frame(width: Metrics.minimumTarget, height: Metrics.minimumTarget)
                .background(Palette.fill.color.opacity(isOn ? 1 : 0.5), in: Circle().inset(by: 5))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isOn)
        .accessibilityLabel(Text(verbatim: label))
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

    var body: some View {
        let pet = model.visit?.petName ?? ""
        StepSheet(
            model: model,
            zone: zone,
            work: .markingReady,
            title: String(localized: "\(pet) is ready"),
            action: String(localized: "Mark ready"),
            canAct: outcome == .complete || !said.isEmpty,
            send: { await model.markReady(outcome, reason: outcome == .complete ? nil : said) }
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
}

/// Takes back a check-in made by mistake. The reason stays in the visit's history.
struct UndoCheckInSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason: UndoReason?

    var body: some View {
        let pet = model.visit?.petName ?? ""
        StepSheet(
            model: model,
            zone: zone,
            work: .undoingCheckIn,
            title: String(localized: "Undo check-in"),
            text: String(localized: "\(pet) returns to Arriving. The check-in stays in the history."),
            action: String(localized: "Undo check-in"),
            canAct: reason != nil,
            send: save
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

    private func save() async -> VisitModel.Outcome {
        guard let reason else { return .notSaved }
        return await model.undoCheckIn(reason: reason.text)
    }
}

/// Sends a ready pet back for more work. The reason stays in the visit's history.
struct ReturnSheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason: ReturnReason?

    var body: some View {
        let pet = model.visit?.petName ?? ""
        StepSheet(
            model: model,
            zone: zone,
            work: .returning,
            title: String(localized: "Return \(pet) to grooming"),
            text: String(localized: "Call the client if they already know \(pet) was ready."),
            action: String(localized: "Return to grooming"),
            canAct: reason != nil,
            send: save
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

    private func save() async -> VisitModel.Outcome {
        guard let reason else { return .notSaved }
        return await model.returnToGrooming(reason: reason.text)
    }
}

/// An owner starts grooming while something required is missing, and says why.
struct StartAnywaySheet: View {
    let model: VisitModel
    let zone: TimeZone
    @State private var reason = ""

    var body: some View {
        StepSheet(
            model: model,
            zone: zone,
            work: .starting,
            title: String(localized: "Start without these?"),
            text: String(localized: "Your reason stays in the history of this visit."),
            action: String(localized: "Start grooming"),
            canAct: !said.isEmpty,
            send: { await model.start(exceptionReason: said) }
        ) {
            if let detail = model.detail {
                MissingCard(detail: detail)
            }
            EntryField(label: "Reason", prompt: "Why grooming can start", text: $reason)
        }
    }

    private var said: String { reason.trimmingCharacters(in: .whitespacesAndNewlines) }
}

/// What the salon still needs before grooming may start. A row opens where it is signed or added.
struct MissingCard: View {
    let detail: VisitDetail
    var onAgreement: (() -> Void)?
    var onDocument: (() -> Void)?

    var body: some View {
        let rows = detail.missingDocuments.map { ($0.name, onDocument) }
            + detail.missingAgreements.map { ($0.text(in: .current), onAgreement) }
        RowCard {
            ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                if index > 0 { EntryDivider() }
                ClientsRow(onOpen: row.1) {
                    HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                        Image(systemName: "exclamationmark.circle")
                            .fontWeight(.medium)
                            .foregroundStyle(Palette.danger.color)
                            .accessibilityLabel("Missing")
                        Text(verbatim: row.0)
                            .font(.body)
                            .foregroundStyle(Palette.text.color)
                    }
                }
            }
        }
    }
}
