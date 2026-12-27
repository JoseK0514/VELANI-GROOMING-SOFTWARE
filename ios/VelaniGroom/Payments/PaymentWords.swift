import Foundation

/// The words of payments and pickup.

extension PaymentMethod {
    var name: String {
        switch self {
        case .cash: String(localized: "Cash")
        case .athMovil: String(localized: "ATH Móvil")
        case .card: String(localized: "Card")
        case .bankTransfer: String(localized: "Bank transfer")
        case .check: String(localized: "Check")
        case .other: String(localized: "Other method")
        }
    }
}

extension PaymentDraft.Choice {
    var name: String {
        switch self {
        case .paid(let method): method.name
        case .later: String(localized: "Not paying now")
        }
    }
}

extension MoneyEntry {
    /// What an entry is, such as "Tip for Sonia Rosario".
    func title(_ staff: [StaffMember]) -> String {
        switch kind {
        case .deposit: return String(localized: "Deposit")
        case .tip:
            guard let who = staff.first(where: { $0.id == tipForId })?.name else { return String(localized: "Tip") }
            return String(localized: "Tip for \(who)")
        case .refund: return String(localized: "Refund")
        case .payment, .reversal: return String(localized: "Payment")
        }
    }

    /// An entry on one line with how it was paid, such as "Payment, cash".
    func line(_ staff: [StaffMember]) -> String {
        "\(title(staff)), \(method == .athMovil ? method.name : method.name.lowercased())"
    }

    /// "Recorded by Andrés Colón, 10:46 AM".
    func recordedLine(_ staff: [StaffMember], visitDay: Date, in zone: TimeZone) -> String {
        let when = DayWords.moment(at, visitDay: visitDay, in: zone)
        guard let who = staff.first(where: { $0.id == byId })?.name else { return when }
        return String(localized: "Recorded by \(who), \(when)")
    }

    /// Who undid an entry and when, said of the reversal that did it.
    func undoneLine(_ staff: [StaffMember], visitDay: Date, in zone: TimeZone) -> String {
        let when = DayWords.moment(at, visitDay: visitDay, in: zone)
        guard let who = staff.first(where: { $0.id == byId })?.name else { return String(localized: "Undone, \(when)") }
        return String(localized: "Undone by \(who), \(when)")
    }

    /// The amount as the list shows it. Returned money carries a minus.
    var amountText: String { DayWords.signedMoney(kind == .refund ? -cents : cents) }
}

extension DayWords {
    /// An amount that can be below zero, with the real minus sign.
    static func signedMoney(_ cents: Int) -> String {
        cents < 0 ? "−" + money(-cents) : money(cents)
    }
}

extension PaymentKind {
    /// "Payment of $55.00"
    func amountTitle(_ cents: Int) -> String {
        let amount = DayWords.money(cents)
        return switch self {
        case .deposit: String(localized: "Deposit of \(amount)")
        case .tip: String(localized: "Tip of \(amount)")
        case .refund: String(localized: "Refund of \(amount)")
        case .payment, .reversal: String(localized: "Payment of \(amount)")
        }
    }
}

extension PaymentsModel.PartKind {
    /// Shown where the button was until the server answers.
    func line(pet: String) -> String {
        switch self {
        case .payment: String(localized: "Saving the payment")
        case .tip: String(localized: "Saving the tip")
        case .undo: String(localized: "Undoing it")
        case .refund: String(localized: "Saving the refund")
        case .handOver: String(localized: "Handing over \(pet)")
        }
    }
}

extension PaymentsModel.Part {
    /// One part of a press, in the list of what is saved and what is not.
    var title: String {
        switch self {
        case .handOver(let release): String(localized: "Pickup by \(release.name)")
        case .undo(let entry): String(localized: "Undo the entry of \(DayWords.money(entry.cents))")
        case .payment(let entry), .tip(let entry), .refund(let entry): entry.kind.amountTitle(entry.cents)
        }
    }

    func savedSentence(pet: String) -> String {
        switch self {
        case .handOver: String(localized: "\(pet) handed over.")
        case .payment(let entry): String(localized: "Payment of \(DayWords.money(entry.cents)) saved.")
        case .tip(let entry): String(localized: "Tip of \(DayWords.money(entry.cents)) saved.")
        case .undo(let entry): String(localized: "Entry of \(DayWords.money(entry.cents)) undone.")
        case .refund(let entry): String(localized: "Refund of \(DayWords.money(entry.cents)) saved.")
        }
    }
}

extension PaymentsModel.PlannedPart.State {
    var name: String {
        switch self {
        case .saved: String(localized: "Saved")
        case .notConfirmed: String(localized: "No answer")
        case .waiting: String(localized: "Not saved")
        }
    }
}

extension PaymentsModel.Trouble {
    func notice(dueCents: Int, pet: String, in zone: TimeZone) -> Notice {
        let failure: APIFailure
        switch cause {
        case .failure(let one):
            failure = one
        case .paymentsChanged:
            return Notice(
                head: String(localized: "Nothing was saved."),
                detail: String(localized: "The payments on this visit changed while this was open. It now owes \(DayWords.money(dueCents)).")
            )
        case .interrupted:
            return Notice(head: head, detail: String(localized: "The app closed before this was finished.") + next)
        case .notThere:
            return Notice(head: head, detail: String(localized: "The visit was checked and does not show it. What you chose is still here.") + next)
        }
        let why = reason(failure, dueCents: dueCents, pet: pet, in: zone)
        switch failure {
        case .notFound:
            return Notice(head: String(localized: "Not found."), detail: why)
        case .moved, .conflict:
            let sentences = saved.map { $0.savedSentence(pet: pet) } + [why]
            return Notice(head: String(localized: "Already changed."), detail: sentences.joined(separator: " "))
        default:
            return Notice(head: head, detail: why + next)
        }
    }

    /// What the same press had already saved, and then what it had not.
    private var head: String {
        let what = isUnconfirmed ? notConfirmed : notSaved
        let kinds = saved.map(\.kind)
        let before: String? = switch (kinds.contains(.payment), kinds.contains(.tip)) {
        case (true, true): String(localized: "Payment and tip saved.")
        case (true, false): String(localized: "Payment saved.")
        case (false, true): String(localized: "Tip saved.")
        case (false, false): nil
        }
        return [before, what].compactMap { $0 }.joined(separator: " ")
    }

    /// Exactly what the button sends, once a part of the press was saved.
    private var next: String {
        guard !saved.isEmpty else { return "" }
        let sent = part == .handOver
            ? String(localized: "Trying again sends only the pickup.")
            : String(localized: "Trying again sends only what is not saved yet.")
        return " " + sent + " " + String(localized: "Nothing is recorded twice.")
    }

    private var notConfirmed: String {
        switch part {
        case .payment: String(localized: "Payment not confirmed.")
        case .tip: String(localized: "Tip not confirmed.")
        case .undo: String(localized: "Undo not confirmed.")
        case .refund: String(localized: "Refund not confirmed.")
        case .handOver: String(localized: "Pickup not confirmed.")
        }
    }

    private var notSaved: String {
        switch part {
        case .payment: String(localized: "Payment not saved.")
        case .tip: String(localized: "Tip not saved.")
        case .undo: String(localized: "Not undone.")
        case .refund: String(localized: "Refund not saved.")
        case .handOver: String(localized: "Not handed over.")
        }
    }

    /// Once a part was saved, what trying again does is said on its own.
    private func lost(_ failure: APIFailure) -> String {
        saved.isEmpty ? failure.lostText : failure.lostWhy
    }

    private func reason(_ failure: APIFailure, dueCents: Int, pet: String, in zone: TimeZone) -> String {
        switch failure {
        case .moved(let conflict):
            if let name = conflict.byName, !name.isEmpty, let at = conflict.at {
                let time = DayWords.clock(at, in: zone)
                return String(localized: "\(name) changed this visit at \(time). This screen shows where it stands now.")
            }
            return String(localized: "Someone else changed this visit first. This screen shows where it stands now.")
        case .conflict:
            return String(localized: "Someone else changed this visit first. This screen shows where it stands now.")
        case .notFound:
            return String(localized: "This visit is no longer in your list.")
        case .offline:
            return isUnconfirmed ? lost(failure) : String(localized: "The phone has no connection.")
        case .wait:
            return String(localized: "The server is busy. Try again in a moment.")
        case .invalid(let fields) where part == .payment && fields.contains("amountCents"):
            return PaymentDraft.AmountProblem.aboveOwed(dueCents, pet: pet)
        case .invalid:
            return String(localized: "The server did not accept it. Pull down to read the visit again, then try.")
        case .refused(let refusal):
            return refusal.text
        case .booking(let refusal):
            return refusal.text(pet: "")
        case .noAnswer, .unexpected, .signedOut, .wrongCode, .tooManyTries, .account:
            return isUnconfirmed ? lost(failure) : String(localized: "The server did not answer. Try again.")
        }
    }
}

extension PaymentsModel.Confirmation {
    /// What the server confirmed: the last thing first, then the money, then what is still owed.
    func notice(pet: String) -> Notice {
        let handedOver = parts.filter { $0.kind == .handOver }
        let others = parts.filter { $0.kind != .handOver }
        var sentences = (handedOver + others).map { $0.savedSentence(pet: pet) }
        let head = sentences.isEmpty ? "" : sentences.removeFirst()
        sentences.append(
            dueCents > 0 ? String(localized: "\(DayWords.money(dueCents)) still owed.") : String(localized: "Nothing is owed.")
        )
        return Notice(head: head, detail: sentences.joined(separator: " "))
    }
}

extension PaymentDraft {
    var finishTitle: String {
        guard handsOver else {
            return collectCents > 0 ? String(localized: "Record \(DayWords.money(collectCents))") : String(localized: "Record")
        }
        return choice != nil && leftCents > 0
            ? String(localized: "Hand over with \(DayWords.money(leftCents)) owed")
            : String(localized: "Hand over \(petName)")
    }

    var sheetTitle: String {
        if handsOver { return String(localized: "Hand over \(petName)") }
        return dueCents > 0 ? String(localized: "Take payment") : String(localized: "Add a tip")
    }

    /// What the button is about to save, or what it still needs, said over it
    /// before anyone presses. Once it was pressed, the field itself asks.
    var readyLine: String? {
        guard handsOver, missing == nil else { return nil }
        switch need {
        case .method where taker == nil:
            return String(localized: "Choose how they paid and who takes \(petName).")
        case .amount, .reference: return String(localized: "Correct the payment first.")
        case .tip: return String(localized: "Correct the tip first.")
        case let need?: return needText(need)
        case nil:
            guard let name = release?.name else { return nil }
            let who = String(localized: "\(name) takes \(petName).")
            return collectCents > 0 ? String(localized: "Collect \(DayWords.money(collectCents)).") + " " + who : who
        }
    }

    /// What is still missing, said beside the field it is about.
    func needText(_ need: Need?) -> String? {
        switch need {
        case .method: String(localized: "Choose how they paid.")
        case .taker: String(localized: "Choose who takes \(petName).")
        case .takerName: String(localized: "Write who takes \(petName).")
        case .authorizedBy: String(localized: "Write who authorized it.")
        case .tipFor: String(localized: "Choose who gets the tip.")
        case .tipMethod: String(localized: "Choose how the tip was paid.")
        case .tip: isTipWrong ? nil : String(localized: "Write how much.")
        // The field itself says what is wrong with it.
        case .amount, .reference, nil: nil
        }
    }

    /// The app writes down a transfer and never sees it.
    static var athText: String {
        String(localized: "Check that the transfer shows in the salon's own ATH Móvil. The app does not verify it.")
    }

    /// What the (i) of the screen explains.
    var info: ScreenInfo? {
        guard dueCents > 0 else { return nil }
        let card = ScreenInfo.Item(
            head: PaymentMethod.card.name,
            text: String(localized: "Charge the card on your terminal. The app only records it.")
        )
        let items = [ScreenInfo.Item(head: PaymentMethod.athMovil.name, text: Self.athText), card]
        guard handsOver else { return ScreenInfo(title: String(localized: "About this payment"), items: items) }
        let later = ScreenInfo.Item(
            head: Choice.later.name,
            text: String(localized: "\(petName) can go home. The balance stays on this visit to collect later.")
        )
        return ScreenInfo(title: String(localized: "About this pickup"), items: items + [later])
    }
}

extension PaymentDraft.AmountProblem {
    static func aboveOwed(_ dueCents: Int, pet: String) -> String {
        String(localized: "\(pet)'s visit owes \(DayWords.money(dueCents)). Add anything extra as a tip.")
    }

    /// The pet is named for a payment on its visit. A refund has none.
    func note(most: Int = 0, pet: String? = nil) -> String {
        switch self {
        case .notAnAmount: String(localized: "Write an amount, such as 25.50.")
        case .nothing: String(localized: "Write how much.")
        case .moreThanOwed:
            pet.map { Self.aboveOwed(most, pet: $0) } ?? String(localized: "No more than \(DayWords.money(most)) can be returned.")
        }
    }
}

extension PaymentsModel.Plan {
    /// True when the money is saved and only the pickup is left.
    var onlyPickupLeft: Bool { parts.filter { $0.state != .saved }.map(\.part.kind) == [.handOver] }

    var retryTitle: String {
        onlyPickupLeft ? String(localized: "Retry pickup") : String(localized: "Try again")
    }

    var editTitle: String {
        onlyPickupLeft ? String(localized: "Edit pickup details") : String(localized: "Change what is not saved")
    }
}

extension PaymentsModel.Job {
    /// The title over a press that stopped.
    func title(pet: String) -> String {
        switch self {
        case .pickUp, .addPayment: String(localized: "Hand over \(pet)")
        case .takePayment: String(localized: "Take payment")
        case .undo: String(localized: "Undo this entry")
        case .refund: String(localized: "Record a refund")
        }
    }
}
