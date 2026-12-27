import SwiftUI

/// Pickup, a payment on its own, one entry, or a refund. They share one
/// sheet, so a press that stops changes the inside and nothing slides again.
struct MoneySheet: View {
    let model: VisitModel
    let payments: PaymentsModel
    let staff: [StaffMember]
    let zone: TimeZone
    /// Opens another visit that is still owed.
    var onVisit: ((UnpaidVisit) -> Void)?

    /// What the sheet drew last, so its words stay while it slides away.
    @State private var last: Shown?
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.moneySheetStartsAtEnd) private var startsAtEnd

    struct Shown: Equatable {
        var sheet: PaymentsModel.Sheet
        var stuck: PaymentsModel.Plan?
        var draft: PaymentDraft?
        var refund: RefundDraft?
        var entry: MoneyEntry?
        var rule: VisitMoney.UndoRule
        var refundableCents: Int
        var balance: Balance
        var working: PaymentsModel.PartKind?
        var trouble: PaymentsModel.Trouble?
        var done: PaymentsModel.Confirmation?
        var isChecking = false
    }

    private var live: Shown? {
        guard let sheet = payments.sheet else { return nil }
        let entry = payments.entry
        return Shown(
            sheet: sheet,
            stuck: payments.stuck,
            draft: payments.draft,
            refund: payments.refund,
            entry: entry,
            rule: entry.map { payments.undoRule($0) } ?? .no,
            refundableCents: entry.map { payments.refundableCents($0) } ?? 0,
            balance: payments.money.balance,
            working: payments.working,
            trouble: payments.trouble.flatMap { $0.isPast ? nil : $0 },
            done: payments.done,
            isChecking: payments.isChecking
        )
    }

    var body: some View {
        let now = live
        Group {
            if let shown = now ?? last {
                page(shown)
            }
        }
        .onChange(of: now, initial: true) { _, now in
            if let now { last = now }
        }
        .presentationDragIndicator(.visible)
    }

    private struct Frame {
        var title = ""
        var info: ScreenInfo?
        var action = ""
        var canAct = true
        var closeTitle: String?
        var isShort = false
    }

    private func makeFrame(_ shown: Shown, pet: String) -> Frame {
        if let plan = shown.stuck {
            return Frame(title: plan.job.title(pet: pet), action: plan.retryTitle, closeTitle: String(localized: "Close"))
        }
        switch shown.sheet {
        case .pickUp, .takePayment:
            return Frame(
                title: shown.draft?.sheetTitle ?? "",
                info: shown.draft?.info,
                action: shown.draft?.finishTitle ?? "",
                canAct: shown.draft?.amountProblem != .moreThanOwed,
                closeTitle: shown.done == nil ? nil : String(localized: "Close")
            )
        case .entry:
            return Frame(
                title: shown.entry.map { $0.kind.amountTitle($0.cents) } ?? "",
                info: ScreenInfo(
                    title: String(localized: "About this entry"),
                    items: [.init(text: String(localized: "If this is a mistake, undo it. It stays on the visit, marked as undone."))]
                ),
                action: String(localized: "Undo this entry"),
                canAct: shown.rule == .yes,
                isShort: true
            )
        case .refund:
            return Frame(
                title: String(localized: "Record a refund"),
                info: ScreenInfo(
                    title: String(localized: "About this refund"),
                    items: [
                        .init(text: String(localized: "This only records it. Give the money back yourself.")),
                        .init(text: String(localized: "The client does not owe this money again. If the payment itself was a mistake, undo it instead.")),
                    ]
                ),
                action: String(localized: "Record \(DayWords.money(shown.refund?.cents ?? 0))"),
                isShort: true
            )
        }
    }

    private func page(_ shown: Shown) -> some View {
        let pet = model.visit?.petName ?? ""
        let frame = makeFrame(shown, pet: pet)
        let mayRetry = shown.trouble.map { $0.cause != .paymentsChanged } ?? false
        return ScrollViewReader { scroll in
            sheetPage(shown, frame, pet: pet, mayRetry: mayRetry)
                .defaultScrollAnchor(startsAtEnd ? .bottom : nil)
                .task(id: shown.draft?.asks) {
                    // Brings what the press found missing into view, once the words under it have their place.
                    guard let asks = shown.draft?.asks, asks > 0, let need = shown.draft?.missing else { return }
                    try? await Task.sleep(for: .milliseconds(80))
                    guard !Task.isCancelled else { return }
                    // It is said under a list, so the end of a long one is what has to be seen.
                    let anchor: UnitPoint = need == .method || need == .taker ? .bottom : .center
                    withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(need, anchor: anchor) }
                }
                .task(id: shown.draft?.taker) {
                    // The two fields open under the last person, and one of them would be behind the bar.
                    guard shown.draft?.taker == .someoneElse, [.takerName, .authorizedBy].contains(shown.draft?.need) else { return }
                    try? await Task.sleep(for: .milliseconds(80))
                    guard !Task.isCancelled else { return }
                    withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(PaymentForm.someoneElse) }
                }
                .task(id: shown.done) {
                    // Brings what was just saved into view, when the sheet stays open for one more payment.
                    guard shown.done != nil else { return }
                    // It cannot be scrolled to before it has its place.
                    try? await Task.sleep(for: .milliseconds(80))
                    guard !Task.isCancelled else { return }
                    withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(PaymentForm.saved, anchor: .bottom) }
                }
        }
        .settles(with: Layout(shown))
        .presentationDetents(frame.isShort && !typeSize.isAccessibilitySize ? [.medium, .large] : [.large])
    }

    private func sheetPage(_ shown: Shown, _ frame: Frame, pet: String, mayRetry: Bool) -> some View {
        SheetPage(
            title: frame.title,
            action: mayRetry && shown.stuck == nil ? String(localized: "Try again") : frame.action,
            canAct: frame.canAct,
            working: shown.isChecking ? String(localized: "Checking the visit") : shown.working?.line(pet: pet),
            notice: shown.trouble?.notice(dueCents: payments.dueCents, pet: pet, in: zone),
            noticeIsReview: shown.trouble?.isUnconfirmed ?? false,
            closeTitle: frame.closeTitle,
            info: frame.info,
            second: shown.stuck?.parts.contains { $0.state == .notConfirmed } == true
                ? BarStep(title: String(localized: "Check the visit")) { Task { await payments.check() } }
                : nil,
            line: readyLine(shown),
            onAct: { act(shown) }
        ) {
            inside(shown)
                .disabled(shown.working != nil || shown.isChecking)
        }
    }

    private func readyLine(_ shown: Shown) -> BarLine? {
        guard shown.stuck == nil, shown.trouble == nil, shown.sheet == .pickUp else { return nil }
        return shown.draft?.readyLine.map { BarLine(text: $0) }
    }

    /// What moves things around in the sheet. Typing alone does not.
    private struct Layout: Equatable {
        let sheet: PaymentsModel.Sheet
        let stuck: PaymentsModel.Plan?
        let working: PaymentsModel.PartKind?
        let trouble: PaymentsModel.Trouble?
        let done: PaymentsModel.Confirmation?
        let counted: [String]?
        let choice: PaymentDraft.Choice?
        let taker: PaymentDraft.Taker?
        let marks: [Bool]
        let missing: PaymentDraft.Need?

        init(_ shown: Shown) {
            let draft = shown.draft
            sheet = shown.sheet
            stuck = shown.stuck
            working = shown.working
            trouble = shown.trouble
            done = shown.done
            counted = draft?.counted.map(\.id)
            choice = draft?.choice
            taker = draft?.taker
            marks = [
                draft?.canAddAnother ?? false,
                draft?.hasCardNumber ?? false,
                (draft?.tipCents ?? 0) > 0,
                (draft?.leftCents ?? 0) > 0,
                draft?.showsOtherWays ?? false,
            ]
            missing = draft?.missing
        }
    }

    private func act(_ shown: Shown) {
        closesKeyboard()
        Task {
            if shown.stuck != nil {
                await payments.retry()
                return
            }
            switch shown.sheet {
            case .pickUp, .takePayment: await payments.finish()
            case .entry: if let entry = shown.entry { await payments.undo(entry) }
            case .refund: await payments.giveRefund()
            }
        }
    }

    @ViewBuilder
    private func inside(_ shown: Shown) -> some View {
        if let plan = shown.stuck {
            StuckForm(payments: payments, plan: plan, working: shown.working)
                .transition(.opacity)
        } else {
            switch shown.sheet {
            case .pickUp, .takePayment:
                if let draft = shown.draft {
                    PaymentForm(payments: payments, draft: draft, staff: staff, done: shown.done, onVisit: onVisit)
                        .transition(.opacity)
                }
            case .entry:
                if let entry = shown.entry {
                    entryPage(entry, shown)
                        .transition(.opacity)
                }
            case .refund:
                if let refund = shown.refund {
                    refundPage(refund, shown.balance)
                        .transition(.opacity)
                }
            }
        }
    }

    // MARK: One entry

    @ViewBuilder
    private func entryPage(_ entry: MoneyEntry, _ shown: Shown) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space24) {
            EntryCard {
                EntryRow(label: "Paid with", value: entry.method.name)
                if let reference = entry.reference {
                    EntryDivider()
                    EntryRow(label: "Reference", value: reference)
                }
                if entry.kind == .tip, let name = staff.first(where: { $0.id == entry.tipForId })?.name {
                    EntryDivider()
                    EntryRow(label: "Tip for", value: name)
                }
                if let who = staff.first(where: { $0.id == entry.byId })?.name {
                    EntryDivider()
                    EntryRow(
                        label: "Recorded",
                        value: who,
                        note: DayWords.moment(entry.at, visitDay: model.visit?.dropOffFrom ?? entry.at, in: zone)
                    )
                }
            }
            if shown.rule == .refundFirst {
                StatusNote(
                    .review,
                    title: "Money was returned from this.",
                    detail: String(localized: "The owner undoes the refund first. Then this can be undone.")
                )
                .padding(.horizontal, Metrics.space4)
            }
            if shown.refundableCents > 0 {
                QuietButton(title: "Record a refund") { payments.open(.refund(entry.id), staff: staff) }
            }
        }
    }

    // MARK: A refund

    private func refundPage(_ refund: RefundDraft, _ balance: Balance) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            EntryCard {
                AmountField(
                    label: "Amount",
                    text: Binding(
                        get: { payments.refund?.amount ?? refund.amount },
                        set: { text in payments.changeRefund { $0.amount = String(text.prefix(12)) } }
                    ),
                    problem: refund.problem.flatMap { $0 == .nothing && refund.asks == 0 ? nil : $0 }?.note(most: refund.mostCents)
                )
                EntryDivider()
                ChoiceRow(
                    label: "Returned with",
                    options: PaymentMethod.allCases.map { ChoiceOption(id: $0, title: $0.name) },
                    chosen: refund.method
                ) { method in
                    payments.changeRefund { $0.method = method }
                }
            }
            if balance.dueCents > 0 {
                EntryCard {
                    SumRow(label: "Still owed after this", cents: balance.dueCents, isWarning: false)
                }
            }
        }
    }
}

/// A smaller step inside a sheet, as plain text at the start of its line.
struct QuietButton: View {
    let title: Text
    let action: () -> Void

    init(title: LocalizedStringKey, action: @escaping () -> Void) {
        self.title = Text(title)
        self.action = action
    }

    /// For words that are already in the person's language.
    init(verbatim title: String, action: @escaping () -> Void) {
        self.title = Text(verbatim: title)
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            title
                .font(.body)
                .multilineTextAlignment(.leading)
                .frame(minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        .tint(Palette.accentText.color)
        .padding(.horizontal, Metrics.space4)
    }
}

/// A press that was saved in part, or that got no answer: what is saved, what is not, and one way to finish.
private struct StuckForm: View {
    let payments: PaymentsModel
    let plan: PaymentsModel.Plan
    let working: PaymentsModel.PartKind?

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space12) {
            EntryCard {
                ForEach(Array(plan.parts.enumerated()), id: \.element.id) { index, one in
                    if index > 0 { EntryDivider() }
                    row(one)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("What was saved"))
            if plan.parts.contains(where: { $0.state == .saved }) {
                PartNote(String(localized: "If you close this, what is saved stays on the visit."))
            }
            if plan.job != .undo {
                QuietButton(verbatim: plan.editTitle) { Task { await payments.edit() } }
            }
        }
    }

    private func row(_ one: PaymentsModel.PlannedPart) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                title(one)
                Spacer(minLength: 0)
                state(one)
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                title(one)
                state(one)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func title(_ one: PaymentsModel.PlannedPart) -> some View {
        Text(verbatim: one.part.title)
            .font(.body)
            .foregroundStyle(Palette.text.color)
    }

    @ViewBuilder
    private func state(_ one: PaymentsModel.PlannedPart) -> some View {
        if working == one.part.kind, one.state != .saved {
            HStack(spacing: Metrics.space8) {
                PawProgress(size: 18)
                Text("Saving")
            }
            .font(.body)
            .foregroundStyle(Palette.secondaryText.color)
        } else {
            Text(verbatim: one.state.name)
                .font(.body)
                .fontWeight(.medium)
                .foregroundStyle(color(one.state))
        }
    }

    private func color(_ state: PaymentsModel.PlannedPart.State) -> Color {
        switch state {
        case .saved: Palette.positive.color
        case .notConfirmed: Palette.caution.color
        case .waiting: Palette.secondaryText.color
        }
    }
}
