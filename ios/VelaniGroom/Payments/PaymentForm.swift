import SwiftUI

/// Pickup, or a payment on its own: what is owed, how they paid, the tip, who takes the pet, and what to collect.
struct PaymentForm: View {
    let payments: PaymentsModel
    let draft: PaymentDraft
    let staff: [StaffMember]
    let done: PaymentsModel.Confirmation?

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space24) {
            VStack(alignment: .leading, spacing: Metrics.space12) {
                owed
                if let done {
                    DoneNote(notice: done.notice(pet: draft.petName))
                        .padding(.horizontal, Metrics.space4)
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
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("How they paid")
                RowCard {
                    ForEach(Array(choices.enumerated()), id: \.element) { index, choice in
                        if index > 0 { EntryDivider() }
                        PickRow(title: choice.name, isChosen: draft.choice == choice) {
                            payments.change { $0.choice = choice }
                        }
                    }
                }
            }
            if draft.paysNow {
                EntryCard {
                    AmountField(label: "Amount", text: text(\.amount), problem: draft.amountProblem?.note(most: draft.dueCents))
                }
                .transition(.opacity)
            }
            if draft.asksReference {
                reference
                    .transition(.opacity)
            }
            if draft.canAddAnother {
                VStack(alignment: .leading, spacing: 0) {
                    QuietButton(title: "Add another payment") {
                        closesKeyboard()
                        Task { await payments.addAnother() }
                    }
                    Text("This saves \(DayWords.money(draft.amountCents)) now. \(DayWords.money(draft.leftCents)) is left to pay.")
                        .font(.footnote)
                        .foregroundStyle(Palette.secondaryText.color)
                        .padding(.horizontal, Metrics.space4)
                }
                .transition(.opacity)
            }
        }
    }

    private var choices: [PaymentDraft.Choice] {
        PaymentMethod.allCases.map { .paid($0) } + (draft.handsOver ? [.later] : [])
    }

    private var reference: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            EntryField(label: "Reference (optional)", text: text(\.reference, limit: 500))
                .autocorrectionDisabled()
            if draft.hasCardNumber {
                Text("This looks like a card number. Write only the last four digits.")
                    .font(.subheadline)
                    .foregroundStyle(Palette.danger.color)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
            if draft.choice == .paid(.card) {
                Text("Charge the card on your terminal. The app only records it.")
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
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
                    problem: draft.isTipWrong ? PaymentDraft.AmountProblem.notAnAmount.note(most: 0) : nil
                )
            }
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
                .transition(.opacity)
            }
        }
    }

    private var taker: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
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
                    EntryField(label: "Name", prompt: "First and last name", text: text(\.takerName, limit: 120))
                    EntryField(label: "Authorized by", prompt: "Who gave permission", text: text(\.authorizedBy, limit: 120))
                }
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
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
                    SumRow(label: "Still owed after this", cents: draft.leftCents)
                }
            }
            if draft.handsOver, draft.choice != nil, draft.leftCents > 0 {
                StatusNote(
                    .review,
                    notice: Notice(
                        head: String(localized: "\(DayWords.money(draft.leftCents)) still owed."),
                        detail: String(localized: "\(draft.petName) can go home. The balance stays on this visit to collect later.")
                    )
                )
                .padding(.horizontal, Metrics.space4)
                .transition(.opacity)
            }
            if let need = draft.needText {
                Text(verbatim: need)
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
        }
    }
}

/// A sum at the foot of a card.
private struct SumRow: View {
    let label: LocalizedStringKey
    let cents: Int
    var isStrong = false

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                Text(label)
                Spacer(minLength: 0)
                amount
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                Text(label)
                amount
            }
        }
        .font(.body.weight(isStrong ? .semibold : .regular))
        .foregroundStyle(Palette.text.color)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var amount: some View {
        Text(verbatim: DayWords.money(cents))
            .monospacedDigit()
            .contentTransition(.numericText())
    }
}
