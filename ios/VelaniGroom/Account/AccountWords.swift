import Foundation

/// The words for signing in, the person's account, shared phones and leaving.
/// The web says the same ones.
enum AccountWords {
    /// Under "New password": what saving it does to the person's other ways in. The code is named only when there is one.
    /// What an arrival says, and that the PIN went too when there was one.
    static func arrival(_ text: String, lostPin: Bool) -> String {
        lostPin ? "\(text) \(String(localized: "Your PIN no longer works either."))" : text
    }

    static func passwordText(_ security: Security?) -> String {
        let hasCode = security?.recoveryCodeAt != nil
        if security?.hasPassword == true {
            return hasCode
                ? String(localized: "Your other devices are signed out and your emergency code stops working.")
                : String(localized: "Your other devices are signed out when it changes.")
        }
        return hasCode
            ? String(localized: "Your emergency code stops working when you save it.")
            : String(localized: "It is quicker than waiting for a code. Codes keep working.")
    }

    // MARK: Dates on this phone's own clock

    /// "December 24", with the year when it is another one.
    static func plainDay(_ date: Date, now: Date, in zone: TimeZone = .current, locale: Locale = .autoupdatingCurrent) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        var style = Date.FormatStyle(locale: locale).month(.wide).day()
        if calendar.component(.year, from: date) != calendar.component(.year, from: now) { style = style.year() }
        style.timeZone = zone
        return date.formatted(style)
    }

    /// A day on the salon's calendar, such as "2026-12-28".
    static func calendarDay(_ day: String, now: Date, locale: Locale = .autoupdatingCurrent) -> String {
        guard let date = TodayModel.noon(of: day, in: .gmt) else { return day }
        return plainDay(date, now: now, in: .gmt, locale: locale)
    }

    /// When a device was last used, as a person would say it. The server knows it to the hour.
    static func lastUsed(_ date: Date, now: Date, in zone: TimeZone = .current, locale: Locale = .autoupdatingCurrent) -> String {
        if now.timeIntervalSince(date) < 2 * 60 * 60 { return String(localized: "Used a short while ago") }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        if calendar.isDate(date, inSameDayAs: now) { return String(localized: "Used today") }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) {
            return String(localized: "Used yesterday")
        }
        return String(localized: "Last used on \(plainDay(date, now: now, in: zone, locale: locale))")
    }

    // MARK: Leaving

    /// What happens to the visits that name the person who leaves.
    static func namedVisits(_ salon: DeletionSalon, now: Date) -> String? {
        guard salon.openAppointments > 0 else { return nil }
        guard let day = salon.nextDay else {
            return String(localized: "\(salon.openAppointments) appointments name you. They stay, and the salon chooses who takes them.")
        }
        return String(localized: "\(salon.openAppointments) appointments name you, the first on \(calendarDay(day, now: now)). They stay, and the salon chooses who takes them.")
    }

    /// What closing ends, one line for each thing there is.
    static func closureLines(_ closure: ClosurePreview, now: Date) -> [String] {
        var lines: [String] = []
        if closure.openAppointments > 0 {
            if let day = closure.nextDay {
                lines.append(String(localized: "\(closure.openAppointments) appointments are cancelled, the first on \(calendarDay(day, now: now)). Clients are not told, so call them."))
            } else {
                lines.append(String(localized: "\(closure.openAppointments) appointments are cancelled. Clients are not told, so call them."))
            }
        }
        if closure.owedCents > 0 { lines.append(String(localized: "Clients still owe \(DayWords.money(closure.owedCents)).")) }
        if closure.otherMembers > 0 { lines.append(String(localized: "\(closure.otherMembers) other people lose access at once.")) }
        return lines
    }

    /// What ended, by the server's own count.
    static func ended(_ count: Int) -> Notice {
        Notice(
            head: String(localized: "Done."),
            detail: count == 0
                ? String(localized: "You were not signed in anywhere else.")
                : String(localized: "\(count) sessions ended.")
        )
    }
}

// MARK: Signing in

extension SignInModel.Work {
    var line: String {
        switch self {
        case .checkingPassword, .checkingRecovery: String(localized: "Signing in")
        case .sendingCode, .sendingPasswordCode: String(localized: "Sending the code")
        case .checkingCode: String(localized: "Checking the code")
        case .savingPassword: String(localized: "Saving the password")
        }
    }
}

extension SignInModel.Problem {
    /// What went wrong with signing in, and what to do about it.
    func notice(for failed: SignInModel.Work?) -> Notice {
        let isSending = failed == .sendingCode || failed == .sendingPasswordCode
        let head = isSending ? String(localized: "Not sent.") : String(localized: "Not signed in.")
        switch self {
        case .offline:
            return Notice(head: head, detail: String(localized: "Signing in needs a connection."))
        case .noAnswer where failed == .savingPassword:
            return Notice(head: String(localized: "Not confirmed."), detail: String(localized: "The server did not answer. Trying again is safe."))
        case .noAnswer:
            return Notice(head: head, detail: String(localized: "The server did not answer. Try again."))
        default:
            return typedNotice
        }
    }

    /// What was wrong with something that was typed, the same wherever it is asked.
    var typedNotice: Notice {
        switch self {
        case .emailMissing:
            Notice(head: String(localized: "Write your email first."), detail: String(localized: "The code goes there."))
        case .emailRefused:
            Notice(head: String(localized: "That email does not look right."), detail: String(localized: "Check it and send again."))
        case .wrongPassword:
            Notice(
                head: String(localized: "The email and password do not match."),
                detail: String(localized: "Try again, or get a code by email.")
            )
        case .wrongCode:
            Notice(
                head: String(localized: "That code did not work."),
                detail: String(localized: "Use the newest one we sent. It lasts 5 minutes and stops after three wrong tries.")
            )
        case .wrongRecovery:
            Notice(
                head: String(localized: "That emergency code did not work."),
                detail: String(localized: "Check the email and the code. Only the last code you made works, and only once.")
            )
        case .tooCommon:
            Notice(head: String(localized: "That password is easy to guess."), detail: String(localized: "Choose another one."))
        case .tooManyTries:
            Notice(head: String(localized: "Too many tries."), detail: String(localized: "Send a new code to keep going."))
        case .wait(let minutes?):
            Notice(head: String(localized: "Too many tries."), detail: String(localized: "Try again in \(minutes) minutes."))
        case .wait(nil):
            Notice(head: String(localized: "Too many tries."), detail: String(localized: "Wait a few minutes and try again."))
        case .offline:
            Notice(head: String(localized: "No connection."), detail: String(localized: "What you wrote is still here."))
        case .noAnswer:
            Notice(head: String(localized: "The server did not answer."), detail: String(localized: "What you wrote is still here. Try again."))
        }
    }
}

// MARK: The account

extension AccountWork {
    var line: String {
        switch self {
        case .savingName: String(localized: "Saving your name")
        case .savingPassword: String(localized: "Saving the password")
        case .makingCode: String(localized: "Making the code")
        case .sendingEmailCode: String(localized: "Sending the code")
        case .changingEmail: String(localized: "Changing the email")
        case .reopening: String(localized: "Opening the salon again")
        case .endingOne, .endingOthers: String(localized: "Signing out")
        case .savingPin: String(localized: "Saving the PIN")
        case .sharing: String(localized: "Sharing this device")
        case .removing: String(localized: "Removing it")
        case .readingPeople: String(localized: "Reading the team")
        case .makingOwner: String(localized: "Making the change")
        case .readingClosure: String(localized: "Reading what is open")
        case .closing: String(localized: "Closing the salon")
        case .leaving: String(localized: "Leaving the salon")
        case .deleting: String(localized: "Deleting your account")
        }
    }

    fileprivate var notDone: String {
        switch self {
        case .sendingEmailCode: String(localized: "Not sent.")
        case .endingOne, .endingOthers: String(localized: "Not signed out.")
        case .removing: String(localized: "Not removed.")
        case .sharing: String(localized: "Not shared.")
        case .closing: String(localized: "Not closed.")
        case .leaving: String(localized: "You are still in the salon.")
        case .deleting: String(localized: "Your account is still here.")
        case .reopening: String(localized: "Not opened.")
        case .readingPeople, .readingClosure: String(localized: "Not read.")
        case .savingName, .savingPassword, .makingCode, .changingEmail, .savingPin, .makingOwner: String(localized: "Not saved.")
        }
    }
}

extension AccountTrouble {
    /// What went wrong with a change to the account. A lost answer is never called a failure or a success.
    var notice: Notice {
        let head = work.notDone
        switch failure {
        case .offline:
            return Notice(head: head, detail: String(localized: "This needs a connection."))
        case .wrongCode, .tooManyTries, .wait:
            return SignInModel.Problem(failure).typedNotice
        case .invalid:
            if work == .sendingEmailCode { return SignInModel.Problem.emailRefused.typedNotice }
            if work == .closing { return Notice(head: head, detail: String(localized: "That is not the salon's name.")) }
            return Notice(head: head, detail: String(localized: "The server did not accept it. Check what you wrote and try again."))
        case .account(let reason):
            return refused(reason, head)
        case .conflict, .moved:
            return Notice(
                head: head,
                detail: work == .closing
                    ? String(localized: "A pet is still in the salon. Finish that visit first.")
                    : String(localized: "It changed somewhere else first. Check it and try again.")
            )
        case .notFound:
            return Notice(head: head, detail: String(localized: "It is no longer there."))
        case .refused(let reason):
            return Notice(head: head, detail: reason.text)
        case .noAnswer, .unexpected, .signedOut, .booking:
            if work.isReading { return Notice(head: head, detail: String(localized: "The server did not answer. Try again.")) }
            let isEnding = work == .endingOne || work == .endingOthers
            return Notice(
                head: String(localized: "Not confirmed."),
                detail: isEnding
                    ? String(localized: "The server did not answer. Check the list to see who is still signed in.")
                    : String(localized: "The server did not answer. Trying again is safe.")
            )
        }
    }

    private func refused(_ reason: APIFailure.AccountRefusal, _ head: String) -> Notice {
        switch reason {
        case .tooCommon where work == .savingPin || work == .sharing:
            Notice(head: String(localized: "That PIN is easy to guess."), detail: String(localized: "Choose another one."))
        case .tooCommon:
            SignInModel.Problem.tooCommon.typedNotice
        case .emailTaken:
            Notice(head: String(localized: "That email already has an account."), detail: String(localized: "Use another one."))
        case .onlyOwner:
            Notice(
                head: head,
                detail: String(localized: "You are its only owner. Make someone else an owner first, or close the salon.")
            )
        case .wrongPassword, .wrongRecoveryCode, .wrongPin, .deviceNotShared, .identityNeeded:
            Notice(head: head, detail: String(localized: "The server did not accept it. Try again."))
        }
    }
}

// MARK: A shared phone

extension ChooserModel.Problem {
    func notice(now: Date, in zone: TimeZone = .current) -> Notice {
        switch self {
        case .wrongPin:
            Notice(
                head: String(localized: "That PIN is not right."),
                detail: String(localized: "Five wrong tries in a row lock it for 15 minutes.")
            )
        case .locked(let until?) where until > now:
            Notice(
                head: String(localized: "Too many tries."),
                detail: String(localized: "Try again at \(DayWords.clock(until, in: zone)).")
            )
        case .locked:
            Notice(head: String(localized: "Too many tries."), detail: String(localized: "Wait a few minutes and try again."))
        case .offline:
            Notice(head: String(localized: "No connection."), detail: String(localized: "The PIN needs one."))
        case .noAnswer:
            Notice(head: String(localized: "The server did not answer."), detail: String(localized: "Write the PIN again."))
        }
    }
}
