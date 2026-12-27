import Foundation

/// The words for a step of a visit: what the screen says while the server
/// works on it, and what it says when the step did not go through.
extension VisitModel.Work {
    /// Shown where the button was until the server answers.
    func line(pet: String) -> String {
        switch self {
        case .checkingIn: String(localized: "Checking in \(pet)")
        case .undoingCheckIn: String(localized: "Undoing the check-in")
        case .savingPrice: String(localized: "Saving the price")
        case .starting: String(localized: "Starting grooming")
        case .markingReady: String(localized: "Marking \(pet) ready")
        case .loweringPrice: String(localized: "Lowering the price")
        case .returning: String(localized: "Returning \(pet) to grooming")
        }
    }

    /// Shown once the server has confirmed it.
    func doneLine(pet: String) -> String {
        switch self {
        case .checkingIn: String(localized: "\(pet) is checked in")
        case .undoingCheckIn: String(localized: "Check-in undone")
        case .savingPrice: String(localized: "Price accepted")
        case .starting: String(localized: "Grooming started")
        case .markingReady: String(localized: "\(pet) is ready for pickup")
        case .loweringPrice: String(localized: "Price lowered")
        case .returning: String(localized: "\(pet) is back in grooming")
        }
    }

    /// What did not happen, in front of the reason.
    var notDone: String {
        switch self {
        case .checkingIn: String(localized: "Not checked in.")
        case .undoingCheckIn: String(localized: "Check-in not undone.")
        case .savingPrice: String(localized: "Price not saved.")
        case .starting: String(localized: "Not started.")
        case .markingReady: String(localized: "Not marked ready.")
        case .loweringPrice: String(localized: "Price not lowered.")
        case .returning: String(localized: "Not returned to grooming.")
        }
    }

    /// The step may be saved or not, because its answer was lost. Never said as "not saved".
    var notConfirmed: String {
        switch self {
        case .checkingIn: String(localized: "Check-in not confirmed.")
        case .undoingCheckIn: String(localized: "Undo not confirmed.")
        case .savingPrice, .loweringPrice: String(localized: "Price not confirmed.")
        case .starting: String(localized: "Start not confirmed.")
        case .markingReady: String(localized: "Ready for pickup not confirmed.")
        case .returning: String(localized: "Return to grooming not confirmed.")
        }
    }

    /// The button that reads the visit to find out.
    var checkTitle: String {
        isPrice ? String(localized: "Check price") : String(localized: "Check the visit")
    }
}

extension APIFailure {
    /// Why an answer was lost, for every step and every payment.
    var lostText: String {
        self == .offline
            ? String(localized: "The connection dropped. Trying again cannot save it twice.")
            : String(localized: "The server did not answer. Trying again cannot save it twice.")
    }

    /// The same without what trying again does, for a screen that says more about it.
    var lostWhy: String {
        self == .offline ? String(localized: "The connection dropped.") : String(localized: "The server did not answer.")
    }
}

extension VisitModel.Trouble {
    /// True when someone else changed the visit first. Nothing failed on this
    /// phone, so the screen asks the person to look and offers no second try.
    var isOvertaken: Bool {
        switch failure {
        case .moved, .conflict, .notFound, .refused(.notToday): true
        default: false
        }
    }

    func notice(in zone: TimeZone) -> Notice {
        if checked == .notThere {
            return Notice(
                head: work.notDone,
                detail: String(localized: "The visit was checked and does not show it. What you chose is still here.")
            )
        }
        if isUnconfirmed {
            return Notice(
                head: work.notConfirmed,
                detail: checked == .notRead
                    ? String(localized: "The visit could not be checked. What you chose is still here.")
                    : failure.lostText
            )
        }
        switch failure {
        case .moved(let conflict):
            if let name = conflict.byName, !name.isEmpty, let at = conflict.at {
                let time = DayWords.clock(at, in: zone)
                return Notice(
                    head: String(localized: "Already changed."),
                    detail: String(localized: "\(name) changed this visit at \(time). This screen shows where it stands now.")
                )
            }
            return Self.changedFirst
        case .conflict:
            return Self.changedFirst
        case .notFound:
            return Notice(
                head: String(localized: "Not found."),
                detail: String(localized: "This visit is no longer in your list.")
            )
        case .wait:
            return Notice(head: work.notDone, detail: String(localized: "The server is busy. Try again in a moment."))
        case .invalid:
            return Notice(
                head: work.notDone,
                detail: String(localized: "The server did not accept it. Pull down to read the visit again, then try.")
            )
        case .refused(let reason):
            if reason == .notToday, let day {
                let name = DayWords.dayInSentence(day, in: zone)
                return Notice(head: work.notDone, detail: String(localized: "This appointment is for \(name). Move it to today first."))
            }
            return Notice(head: work.notDone, detail: reason.text)
        case .booking(let reason):
            return Notice(head: work.notDone, detail: reason.text(pet: ""))
        case .offline, .noAnswer, .unexpected, .signedOut, .wrongCode, .tooManyTries, .account:
            return Notice(head: work.notDone, detail: String(localized: "Try again in a moment."))
        }
    }

    private static var changedFirst: Notice {
        Notice(
            head: String(localized: "Already changed."),
            detail: String(localized: "Someone else changed this visit first. This screen shows where it stands now.")
        )
    }
}

extension Acceptance {
    /// Who said yes to the price in force, how and when: "Ana Rivera, by phone, 9:20 AM".
    func line(visitDay: Date, in zone: TimeZone) -> String {
        [by, method.name.lowercased(with: .autoupdatingCurrent), DayWords.moment(at, visitDay: visitDay, in: zone)].joined(separator: ", ")
    }
}

extension [StaffMember] {
    /// The owners by name, as "Sonia Rosario or Luis Vega". "An owner" when the list is not here yet.
    var ownersText: String {
        let names = filter(\.isOwner).map(\.name)
        return names.isEmpty ? String(localized: "An owner") : names.formatted(.list(type: .or))
    }
}

extension APIFailure.Refusal {
    var text: String {
        switch self {
        case .priceNotAccepted: String(localized: "Confirm the price first.")
        case .agreementMissing: String(localized: "A required agreement is not signed.")
        case .documentMissing: String(localized: "A required document is missing.")
        case .ownerNeeded: String(localized: "This needs an owner.")
        case .notAllowed: String(localized: "Your role at this salon does not include this step.")
        case .salonSuspended: String(localized: "This salon's subscription is paused. Ask an owner.")
        case .notToday: String(localized: "This appointment is for another day. Move it to today first.")
        case .salonClosed: String(localized: "This salon is closed. Nothing was saved.")
        case .personalNeeded: String(localized: "This needs your own sign-in, not a PIN. Do it on your own phone or computer.")
        }
    }
}

extension ServiceOutcome {
    var name: String {
        switch self {
        case .complete: String(localized: "Completed")
        case .partial: String(localized: "Partly completed")
        case .notPerformed: String(localized: "Not performed")
        }
    }
}

extension AcceptanceMethod {
    var name: String {
        switch self {
        case .inPerson: String(localized: "In person")
        case .phone: String(localized: "By phone")
        case .message: String(localized: "By message")
        }
    }
}

/// The reasons a check-in gets undone. The chosen one stays in the visit's history as written here.
enum UndoReason: CaseIterable, Sendable {
    case wrongPet
    case clientLeft
    case mistake

    var text: String {
        switch self {
        case .wrongPet: String(localized: "Wrong pet")
        case .clientLeft: String(localized: "Client left before drop-off")
        case .mistake: String(localized: "Checked in by mistake")
        }
    }
}

/// The reasons a ready pet goes back. The chosen one stays in the visit's history as written here.
enum ReturnReason: CaseIterable, Sendable {
    case needsWork
    case clientAsked
    case mistake

    var text: String {
        switch self {
        case .needsWork: String(localized: "Needs more work")
        case .clientAsked: String(localized: "Client asked for a change")
        case .mistake: String(localized: "Marked ready by mistake")
        }
    }
}

extension PriceDraft {
    /// The agreement in one sentence, beside the button that records it. Once
    /// the button was pressed, the field that misses something asks for it.
    var agreementLine: String? {
        if missing == .person || missing == .method { return nil }
        guard let who = acceptedBy?.name else {
            return method == nil
                ? String(localized: "Choose who accepts the price and how.")
                : String(localized: "Choose who accepts the price.")
        }
        if need == .amount || need == .discount { return String(localized: "Correct the price first.") }
        let total = DayWords.money(totalCents)
        return switch method {
        case nil: String(localized: "Choose how \(who) accepts.")
        case .inPerson: String(localized: "\(who) accepts \(total) in person.")
        case .phone: String(localized: "\(who) accepts \(total) by phone.")
        case .message: String(localized: "\(who) accepts \(total) by message.")
        }
    }

    /// Says a price cannot be used as typed, beside its field.
    func typedPriceText(_ id: String) -> String? {
        guard let service = services.first(where: { $0.id == id })?.service else { return nil }
        return switch amountProblem(id) {
        case .notANumber: String(localized: "Write an amount, such as 25.50.")
        case .outsideQuote: String(localized: "It was quoted from \(DayWords.money(service.fromCents)) to \(DayWords.money(service.toCents)).")
        case nil: nil
        }
    }

    /// Who can accept a price that costs less, where, and what to tell them. The rule itself is the server's.
    func ownerNotice(_ staff: [StaffMember]) -> Notice {
        let named = DayWords.services(services.map(\.service.name))
        return Notice(
            head: String(localized: "An owner has to accept this."),
            detail: [
                String(localized: "Part of it costs less than what was agreed."),
                String(localized: "\(staff.ownersText) can open this visit on their phone or on a shared device."),
                String(localized: "Tell them: \(named), total \(DayWords.money(totalCents))."),
                String(localized: "Your choices stay here until you sign out."),
            ].joined(separator: " ")
        )
    }

    /// What to fix in a discount before it can be saved. A field still empty is asked for only after the button was pressed.
    var discountText: String? {
        switch discountProblem {
        case .notANumber:
            discount?.way == .percent
                ? String(localized: "Write a percent, such as 10.")
                : String(localized: "Write an amount, such as 25.50.")
        case .tooMuch: String(localized: "The most you can take off is \(DayWords.money(subtotalCents)).")
        case .notLower: String(localized: "The new price has to be lower than \(DayWords.money(beforeCents ?? 0)).")
        case .nothing: asks > 0 ? String(localized: "Write how much.") : nil
        case .noReason, nil: nil
        }
    }
}
