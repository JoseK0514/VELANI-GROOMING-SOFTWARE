import SwiftUI

/// Pickup, or a payment on its own: what is owed, how they paid, the tip, who takes the pet, and what to collect.
struct PaymentForm: View {
    let payments: PaymentsModel
    let draft: PaymentDraft
    let staff: [StaffMember]
    let done: PaymentsModel.Confirmation?
    /// Opens another visit that is still owed. Nil where there is no page to go to.
    var onVisit: ((UnpaidVisit) -> Void)?

    /// Where what was just saved is said.
    static let saved = "saved"
    /// The two fields for a person the household did not list.
    static let someoneElse = "someoneElse"

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space24) {
            VStack(alignment: .leading, spacing: Metrics.space12) {
                owed
                if let done {
                    DoneNote(notice: done.notice(pet: draft.petName))
                        .padding(.horizontal, Metrics.space4)
                        .comesIntoView(as: Self.saved)
                        .transition(.opacity)
                }
            }
            if draft.dueCents > 0 {
                payment
            }
            tip
            if draft.handsOver {
                taker
            }
            total
            earlier
        }
    }

    /// The text of the draft as it stands now. A field reads it again before the sheet is drawn again.
    private func text(_ path: WritableKeyPath<PaymentDraft, String> & Sendable, limit: Int = 12) -> Binding<String> {
        Binding(
            get: { (payments.draft ?? draft)[keyPath: path] },
            set: { text in payments.change { $0[keyPath: path] = String(text.prefix(limit)) } }
        )
    }

    /// The price, what was already paid, and what is owed now.
    private var owed: some View {
        EntryCard {
            EntryRow(label: "Price", value: DayWords.money(draft.chargeCents))
            ForEach(draft.counted) { entry in
                VStack(spacing: 0) {
                    EntryDivider()
                    EntryRow(
                        verbatim: entry.line(staff),
                        value: entry.kind == .refund ? DayWords.money(entry.cents) : "−" + DayWords.money(entry.cents)
                    )
                }
                .transition(.opacity)
            }
            EntryDivider()
            SumRow(label: "Owed now", cents: draft.dueCents, isStrong: true)
        }
        .monospacedDigit()
    }

    private var payment: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            Asked(for: .method, in: draft) {
                FieldTitle("How they paid")
                ways
            }
            if draft.choice == .paid(.athMovil) {
                Text(verbatim: PaymentDraft.athText)
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
            if draft.paysNow {
                EntryCard {
                    AmountField(
                        label: "Amount",
                        text: text(\.amount),
                        problem: draft.amountProblem.flatMap { $0 == .nothing && draft.asks == 0 ? nil : $0 }?.note(most: draft.dueCents, pet: draft.petName)
                    )
                }
                .id(PaymentDraft.Need.amount)
                .transition(.opacity)
            }
            if draft.asksReference {
                reference
                    .id(PaymentDraft.Need.reference)
                    .transition(.opacity)
            }
            if draft.canAddAnother {
                QuietButton(title: "Save \(DayWords.money(draft.amountCents)) and add another payment") {
                    closesKeyboard()
                    Task { await payments.addAnother() }
                }
                .transition(.opacity)
            }
        }
    }

    /// How they paid. The three ways most clients use are large and first. Going
    /// home without paying is under them, and the few other ways open when asked for.
    @ViewBuilder private var ways: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space8))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Metrics.space8))
        layout {
            ForEach(PaymentMethod.main, id: \.self) { method in
                WayButton(title: method.name, isChosen: draft.choice == .paid(method)) { choose(.paid(method)) }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        let rows = (draft.showsOtherWays ? PaymentMethod.others.map(PaymentDraft.Choice.paid) : []) + (draft.handsOver ? [.later] : [])
        if !rows.isEmpty {
            RowCard {
                ForEach(Array(rows.enumerated()), id: \.element) { index, choice in
                    if index > 0 { EntryDivider() }
                    PickRow(title: choice.name, isChosen: draft.choice == choice) { choose(choice) }
                }
            }
        }
        if !draft.showsOtherWays {
            QuietButton(title: "Other ways to pay") { payments.change { $0.hasOtherWaysOpen = true } }
        }
    }

    private func choose(_ choice: PaymentDraft.Choice) {
        payments.change { $0.choice = choice }
    }

    /// What the client owes from before. The button here never counts it in, so it is only said, with a way to it.
    @ViewBuilder private var earlier: some View {
        if payments.earlierFailed {
            StatusNote(
                .review,
                title: "Earlier visits not read.",
                detail: String(localized: "This client may owe something from before."),
                actionTitle: "Try again"
            ) {
                Task { await payments.loadEarlier() }
            }
            .padding(.horizontal, Metrics.space4)
        } else if let visits = payments.earlier, !visits.isEmpty {
            OwesPart(visits: visits, onOpen: onVisit.map { open in { id in visits.first { $0.id == id }.map(open) } })
        }
    }

    private var reference: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            EntryField(label: "Reference (optional)", text: text(\.reference, limit: 500))
                .autocorrectionDisabled()
            if draft.hasCardNumber {
                FieldProblem(text: String(localized: "This looks like a card number. Write only the last four digits."))
            }
        }
    }

    private var tip: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            EntryCard {
                AmountField(
                    label: draft.handsOver || draft.dueCents > 0 ? "Tip (optional)" : "Tip",
                    text: text(\.tip),
                    prompt: "0.00",
                    problem: draft.isTipWrong ? PaymentDraft.AmountProblem.notAnAmount.note()
                        : draft.missing == .tip ? draft.needText(.tip) : nil
                )
            }
            .id(PaymentDraft.Need.tip)
            if draft.tipCents > 0 {
                EntryCard {
                    ChoiceRow(label: "Tip for", options: staff.map { ChoiceOption(id: $0.id, title: $0.name) }, chosen: draft.tipFor) { id in
                        payments.change { $0.tipFor = id }
                    }
                    EntryDivider()
                    ChoiceRow(
                        label: "Tip paid with",
                        options: PaymentMethod.allCases.map { ChoiceOption(id: $0, title: $0.name) },
                        chosen: draft.tipPaidWith
                    ) { method in
                        payments.change { $0.tipMethod = method }
                    }
                }
                .id(PaymentDraft.Need.tipFor)
                .transition(.opacity)
                if let need = draft.missing, need == .tipFor || need == .tipMethod, let text = draft.needText(need) {
                    FieldProblem(text: text)
                        .id(PaymentDraft.Need.tipMethod)
                }
            }
        }
    }

    private var taker: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            Asked(for: .taker, in: draft) {
                FieldTitle("Who takes \(draft.petName)")
                RowCard {
                    ForEach(draft.takers) { person in
                        PickRow(title: person.name, isChosen: draft.taker == .contact(person.id)) {
                            payments.change { $0.taker = .contact(person.id) }
                        }
                        EntryDivider()
                    }
                    PickRow(title: String(localized: "Someone else"), isChosen: draft.taker == .someoneElse) {
                        payments.change { $0.taker = .someoneElse }
                    }
                }
            }
            if draft.taker == .someoneElse {
                VStack(alignment: .leading, spacing: Metrics.space12) {
                    Asked(for: .takerName, in: draft) {
                        EntryField(label: "Name (required)", prompt: "First and last name", text: text(\.takerName, limit: 120))
                    }
                    Asked(for: .authorizedBy, in: draft) {
                        EntryField(label: "Authorized by (required)", prompt: "Who gave permission", text: text(\.authorizedBy, limit: 120))
                    }
                }
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .id(Self.someoneElse)
                .transition(.opacity)
            }
        }
    }

    private var total: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            EntryCard {
                SumRow(label: "Collect now", cents: draft.collectCents, isStrong: true)
                if draft.dueCents > 0 {
                    EntryDivider()
                    SumRow(
                        label: "Still owed after this",
                        cents: draft.leftCents,
                        isWarning: draft.handsOver && draft.choice != nil && draft.leftCents > 0
                    )
                }
            }
        }
    }
}

/// A field with what is missing in it said under it, once staff pressed the button.
private struct Asked<Content: View>: View {
    let need: PaymentDraft.Need
    let text: String?
    let content: Content

    init(for need: PaymentDraft.Need, in draft: PaymentDraft, @ViewBuilder content: () -> Content) {
        self.need = need
        text = draft.missing == need ? draft.needText(need) : nil
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            content
            if let text { FieldProblem(text: text) }
        }
        .id(need)
    }
}

/// One of the large ways to pay, side by side.
private struct WayButton: View {
    let title: String
    let isChosen: Bool
    let action: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(HStackLayout(spacing: Metrics.space12))
            : AnyLayout(VStackLayout(spacing: Metrics.space4))
        Button(action: action) {
            layout {
                Image(systemName: isChosen ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isChosen ? Palette.text.color : Palette.secondaryText.color)
                    .accessibilityHidden(true)
                // The heavier letters keep their room before they are chosen, so no word wraps when it is pressed.
                Text(verbatim: title)
                    .fontWeight(.semibold)
                    .hidden()
                    .overlay {
                        Text(verbatim: title).fontWeight(isChosen ? .semibold : .regular)
                    }
                    .font(.body)
                    .foregroundStyle(Palette.text.color)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, typeSize.isAccessibilitySize ? Metrics.space16 : Metrics.space4)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: 76, maxHeight: .infinity, alignment: typeSize.isAccessibilitySize ? .leading : .center)
            .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .overlay {
                if isChosen {
                    RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous)
                        .strokeBorder(Palette.text.color, lineWidth: 2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}

/// What is wrong or missing in the field above it.
struct FieldProblem: View {
    let text: String

    var body: some View {
        Text(verbatim: text)
            .font(.subheadline)
            .foregroundStyle(Palette.danger.color)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Metrics.space4)
            .transition(.opacity)
            .onAppear { AccessibilityNotification.Announcement(text).post() }
    }
}

/// A sum at the foot of a card.
struct SumRow: View {
    let label: LocalizedStringKey
    let cents: Int
    var isStrong = false
    /// The visit is about to be left with this owed.
    var isWarning = false

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                name
                Spacer(minLength: 0)
                amount
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name
                amount
            }
        }
        .font(.body.weight(isStrong || isWarning ? .semibold : .regular))
        .foregroundStyle(isWarning ? Palette.caution.color : Palette.text.color)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            if isWarning {
                Image(systemName: "exclamationmark.circle")
                    .accessibilityHidden(true)
            }
            Text(label)
        }
    }

    private var amount: some View {
        Text(verbatim: DayWords.money(cents))
            .monospacedDigit()
            .contentTransition(.numericText())
    }
}
