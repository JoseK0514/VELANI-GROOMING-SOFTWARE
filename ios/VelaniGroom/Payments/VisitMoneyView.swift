import SwiftUI

/// What was paid on a visit, line by line, and who took the pet.
struct VisitMoneyView: View {
    let model: VisitModel
    let staff: [StaffMember]
    let zone: TimeZone

    var body: some View {
        if let visit = model.visit, model.detail != nil, let payments = model.payments {
            let entries = payments.money.listed
            let quiet = payments.quietStep
            if !entries.isEmpty || quiet != nil {
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    GroupTitle(title: String(localized: "Payments"))
                    if !entries.isEmpty {
                        RowCard {
                            ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                                VStack(spacing: 0) {
                                    if index > 0 { EntryDivider() }
                                    MoneyRow(entry: entry, payments: payments, staff: staff, visitDay: visit.dropOffFrom, zone: zone)
                                }
                                .transition(.opacity)
                            }
                        }
                    }
                    if let from = payments.giveBackFrom {
                        Button {
                            payments.open(.refund(from.id), staff: staff)
                        } label: {
                            Text("Give back \(DayWords.money(payments.giveBackCents))")
                                .multilineTextAlignment(.leading)
                                .frame(minHeight: Metrics.minimumTarget)
                                .contentShape(Rectangle())
                        }
                        .tint(Palette.accentText.color)
                        .padding(.horizontal, Metrics.space4)
                        .transition(.opacity)
                    }
                    if let quiet {
                        Button {
                            payments.open(.takePayment, staff: staff)
                        } label: {
                            Text(verbatim: quiet == .addTip ? String(localized: "Add a tip") : String(localized: "Take payment"))
                                .multilineTextAlignment(.leading)
                                .frame(minHeight: Metrics.minimumTarget)
                                .contentShape(Rectangle())
                        }
                        .tint(Palette.accentText.color)
                        .padding(.horizontal, Metrics.space4)
                        .transition(.opacity)
                    }
                }
                .settles(with: entries)
                .settles(with: quiet)
                .transition(.opacity)
            }
            if let release = payments.money.release {
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    GroupTitle(title: String(localized: "Pickup"))
                    EntryCard {
                        EntryRow(label: "Taken by", value: release.name)
                        if let authorizedBy = release.authorizedBy {
                            EntryDivider()
                            EntryRow(label: "Authorized by", value: authorizedBy)
                        }
                    }
                }
                .transition(.opacity)
            }
        }
    }
}

/// One entry: what it was, how it was paid, and who wrote it down and when. An undone one stays, crossed out.
private struct MoneyRow: View {
    let entry: MoneyEntry
    let payments: PaymentsModel
    let staff: [StaffMember]
    let visitDay: Date
    let zone: TimeZone

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let undo = payments.money.undo(of: entry)
        Group {
            if payments.undoRule(entry) != .no || payments.refundableCents(entry) > 0 {
                Button {
                    payments.open(.entry(entry.id), staff: staff)
                } label: {
                    row(undo, opens: true)
                }
                .buttonStyle(RowPressStyle())
            } else {
                row(undo, opens: false)
            }
        }
        .modifier(Arriving(isNew: isNew(undo)))
    }

    private func isNew(_ undo: MoneyEntry?) -> Bool {
        let ids = payments.done?.entryIds ?? []
        return ids.contains(entry.id) || undo.map { ids.contains($0.id) } == true
    }

    private func row(_ undo: MoneyEntry?, opens: Bool) -> some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: 2) {
                if typeSize.isAccessibilitySize {
                    title(undo)
                    amount(undo)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                        title(undo)
                        Spacer(minLength: 0)
                        amount(undo)
                            .fixedSize()
                    }
                }
                quiet(entry.method.name)
                if let reference = entry.reference {
                    quiet(String(localized: "Reference \(reference)"))
                }
                quiet(entry.recordedLine(staff, visitDay: visitDay, in: zone))
                if let undo {
                    Text(verbatim: undo.undoneLine(staff, visitDay: visitDay, in: zone))
                        .font(.subheadline)
                        .foregroundStyle(Palette.caution.color)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            if opens { RowArrow() }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func title(_ undo: MoneyEntry?) -> some View {
        Text(verbatim: entry.title(staff))
            .font(.headline)
            .strikethrough(undo != nil)
            .foregroundStyle(undo == nil ? Palette.text.color : Palette.secondaryText.color)
    }

    private func amount(_ undo: MoneyEntry?) -> some View {
        Text(verbatim: entry.amountText)
            .font(.body)
            .monospacedDigit()
            .strikethrough(undo != nil)
            .foregroundStyle(undo == nil ? Palette.text.color : Palette.secondaryText.color)
    }

    private func quiet(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
    }
}

/// What the visit says after a step: what went wrong, or what was saved.
struct VisitOutcome: Equatable {
    var notice: Notice?
    var isReview = false
    var done: Notice?
}

extension PaymentsModel {
    /// What was saved is said once the sheet has left, so its check closes in front of the person.
    func outcome(of visit: DayVisit, in zone: TimeZone) -> VisitOutcome {
        let trouble = trouble.flatMap { !isCovered || $0.isPast ? $0 : nil }
        return VisitOutcome(
            notice: trouble?.notice(dueCents: visit.dueCents, pet: visit.petName, in: zone),
            isReview: trouble.map { $0.isPast || $0.isUnconfirmed } ?? false,
            done: isCovered ? nil : done?.notice(pet: visit.petName)
        )
    }
}

/// The foot of the visit when its next step is money: the button, what was just saved, or what was not.
struct MoneyFoot: View {
    let model: VisitModel
    let staff: [StaffMember]
    let zone: TimeZone

    var body: some View {
        if let visit = model.visit, let payments = model.payments {
            let outcome = payments.outcome(of: visit, in: zone)
            let title = buttonTitle(payments, pet: visit.petName)
            if outcome.notice != nil || outcome.done != nil || title != nil {
                ActionBar(
                    title: title,
                    notice: outcome.notice,
                    noticeIsReview: outcome.isReview,
                    done: outcome.done
                ) {
                    payments.open(payments.step == .pickUp ? .pickUp : .takePayment, staff: staff)
                }
                .settles(with: outcome)
                .transition(.opacity)
            }
        }
    }

    private func buttonTitle(_ payments: PaymentsModel, pet: String) -> String? {
        if let stuck = payments.stuck { return stuck.retryTitle }
        switch payments.step {
        case .pickUp: return String(localized: "Hand over \(pet)")
        case .takePayment: return String(localized: "Take payment")
        case nil: return nil
        }
    }
}

/// The sheets of payments and pickup on a visit, and what a person feels and hears when one is saved.
struct MoneySheets: ViewModifier {
    let model: VisitModel
    let staff: [StaffMember]
    let zone: TimeZone
    /// Opens another visit that is still owed.
    var onVisit: ((UnpaidVisit) -> Void)?

    func body(content: Content) -> some View {
        if let payments = model.payments {
            content
                .sheet(isPresented: Binding(
                    get: { payments.sheet != nil },
                    set: { isOpen in
                        if !isOpen { Task { await payments.close() } }
                    }
                ), onDismiss: { payments.uncover() }) {
                    MoneySheet(model: model, payments: payments, staff: staff, zone: zone, onVisit: onVisit.map { open in
                        { visit in
                            Task {
                                await payments.close()
                                open(visit)
                            }
                        }
                    })
                }
                .sensoryFeedback(.success, trigger: payments.saves)
                .sensoryFeedback(trigger: payments.trouble) { _, trouble in trouble == nil ? nil : .error }
                .onChange(of: payments.saves) {
                    if let done = payments.done, let pet = model.visit?.petName {
                        AccessibilityNotification.Announcement(done.notice(pet: pet).spoken).post()
                    }
                }
        } else {
            content
        }
    }
}
