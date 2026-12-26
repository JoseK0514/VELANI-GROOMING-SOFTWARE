import Foundation

// The words of clients, pets and files.

extension Species {
    var name: String {
        switch self {
        case .dog: String(localized: "Dog")
        case .cat: String(localized: "Cat")
        case .other: String(localized: "Another animal")
        }
    }
}

extension PetSize {
    var shortName: String {
        switch self {
        case .small: String(localized: "Small")
        case .medium: String(localized: "Medium")
        case .large: String(localized: "Large")
        case .extraLarge: String(localized: "Extra large")
        }
    }
}

extension PetStatus {
    /// Nil while the pet comes to the salon, which needs no words.
    var name: String? {
        switch self {
        case .active: nil
        case .archived: String(localized: "No longer comes to the salon")
        case .deceased: String(localized: "Passed away")
        }
    }
}

extension AppLanguage {
    /// Each language by its own name.
    var name: String {
        switch self {
        case .es: "Español"
        case .en: "English"
        }
    }
}

extension ContactChannel {
    var name: String {
        switch self {
        case .sms: String(localized: "Text message")
        case .whatsapp: "WhatsApp"
        case .email: String(localized: "Email")
        }
    }
}

extension ConsentKind {
    var name: String {
        switch self {
        case .appointmentMessages: String(localized: "Messages about appointments")
        case .marketingMessages: String(localized: "Messages with offers and news")
        case .reportCardPhotos: String(localized: "Photos for the report card")
        case .marketingPhotos: String(localized: "Photos in the salon's posts")
        }
    }

    var question: String {
        switch self {
        case .appointmentMessages: String(localized: "May we send messages about appointments?")
        case .marketingMessages: String(localized: "May we send offers and news?")
        case .reportCardPhotos: String(localized: "May we take photos for the report card?")
        case .marketingPhotos: String(localized: "May we use photos in the salon's posts?")
        }
    }
}

extension ConsentSource {
    var name: String {
        switch self {
        case .inPerson: String(localized: "In person")
        case .phone: String(localized: "By phone")
        case .written: String(localized: "In writing")
        }
    }
}

extension Answer {
    var name: String {
        switch self {
        case .notAsked: String(localized: "Not asked yet")
        case .yes: String(localized: "Yes")
        case .no: String(localized: "No")
        }
    }
}

extension NoteKind {
    var name: String {
        switch self {
        case .instructions: String(localized: "Client's instructions")
        case .internal: String(localized: "For the team")
        case .condition: String(localized: "How the pet arrived")
        case .incident: String(localized: "Incident")
        case .reportCard: String(localized: "For the report card")
        }
    }
}

extension PhotoKind {
    var name: String {
        switch self {
        case .condition: String(localized: "Before grooming")
        case .reportCard: String(localized: "After grooming")
        }
    }
}

enum ClientWords {
    /// The same words, which no line may break. For a phone number inside a sentence.
    static func unbroken(_ text: String) -> String {
        text.replacingOccurrences(of: " ", with: "\u{00A0}").replacingOccurrences(of: "-", with: "\u{2011}")
    }

    /// "Dog, large, Goldendoodle", for the line under a pet's name.
    static func petLine(_ species: Species, _ size: PetSize, breed: String? = nil) -> String {
        [species.name, size.shortName.lowercased(with: .autoupdatingCurrent), breed].compactMap(\.self).joined(separator: ", ")
    }

    /// The pets a client brings now, or that there are none.
    static func petNames(_ pets: [PetRow]) -> String {
        let names = pets.filter { $0.status == .active }.map(\.name)
        return names.isEmpty ? String(localized: "No pets") : names.joined(separator: ", ")
    }

    static func channel(_ channel: ContactChannel?) -> String {
        channel?.name ?? String(localized: "No messages")
    }

    /// What a contact is to the pets, as one phrase: "Main contact, may pick up".
    static func roles(_ contact: ClientContact) -> String {
        var roles: [String] = []
        if contact.isPrimary { roles.append(String(localized: "Main contact")) }
        roles.append(contact.mayPickUp ? String(localized: "May pick up") : String(localized: "May not pick up"))
        if contact.isEmergency { roles.append(String(localized: "For emergencies")) }
        return roles.enumerated()
            .map { $0.offset == 0 ? $0.element : $0.element.lowercased(with: .autoupdatingCurrent) }
            .joined(separator: ", ")
    }

    /// "Apr 30, 2027", for a day that belongs to no time zone. The month is a
    /// word, so nobody reads 06/07 as the wrong one.
    static func day(_ text: String, locale: Locale = .autoupdatingCurrent) -> String {
        guard let day = CalendarDay(text) else { return text }
        return date(day.date, in: .gmt, locale: locale)
    }

    /// "Owes $45.00" for every unpaid visit together. Nothing when nothing is owed, or when the person may not see it.
    static func owes(_ visits: [UnpaidVisit]?) -> String? {
        let cents = (visits ?? []).reduce(0) { $0 + $1.dueCents }
        return cents > 0 ? String(localized: "Owes \(DayWords.money(cents))") : nil
    }

    /// The date of a moment on the salon's calendar.
    static func date(_ moment: Date, in zone: TimeZone, locale: Locale = .autoupdatingCurrent) -> String {
        var style = Date.FormatStyle(locale: locale).year().month(.abbreviated).day()
        style.timeZone = zone
        return moment.formatted(style)
    }

    static func weight(_ grams: Int, locale: Locale = .autoupdatingCurrent) -> String {
        let pounds = ClientEntry.pounds(grams: grams).formatted(.number.precision(.fractionLength(0...1)).locale(locale))
        return String(localized: "\(pounds) lb")
    }

    /// How old a pet is on a date: in months under two years, then in years.
    static func age(birthDate: String, today: String, isApproximate: Bool) -> String {
        guard let birth = CalendarDay(birthDate)?.parts, let now = CalendarDay(today)?.parts else { return "" }
        let months = max(0, (now.year - birth.year) * 12 + now.month - birth.month - (now.day < birth.day ? 1 : 0))
        let years = months / 12
        let age = months < 24 ? String(localized: "\(months) months") : String(localized: "\(years) years")
        return isApproximate ? String(localized: "Around \(age)") : age
    }

    /// Text in the reader's language first, with the words as they were written
    /// under it when a machine translated them.
    static func translated(
        _ text: String,
        from language: AppLanguage?,
        _ translation: String?,
        for reader: AppLanguage = .current
    ) -> (main: String, original: String?) {
        guard let language, language != reader, let translation, !translation.isEmpty else { return (text, nil) }
        return (translation, text)
    }

    /// Why a list or a page could not be read.
    static func unread(_ failure: APIFailure) -> Notice {
        failure == .offline
            ? Notice(head: String(localized: "No connection."), detail: String(localized: "This part opens once the connection is back."))
            : Notice(head: String(localized: "The server did not answer."), detail: String(localized: "Try again in a moment."))
    }
}

extension PetDocument {
    var title: String { label ?? kind.name }
}

extension DocumentState {
    /// Where a document stands, and until when it counts.
    func line(expiresOn: String?) -> (text: String, tone: LineTone) {
        switch self {
        case .missing: (String(localized: "Missing"), .bad)
        case .submitted: (String(localized: "Waiting for review"), .warning)
        case .accepted:
            (expiresOn.map { String(localized: "Accepted. Expires \(ClientWords.day($0)).") } ?? String(localized: "Accepted"), .good)
        case .rejected: (String(localized: "Not accepted"), .bad)
        case .expired:
            (expiresOn.map { String(localized: "Expired \(ClientWords.day($0))") } ?? String(localized: "Expired"), .bad)
        }
    }
}

// MARK: Changes on their way

extension ClientsWork {
    /// Shown in the button's place until the server answers.
    var line: String {
        switch self {
        case .addingClient: String(localized: "Adding the client")
        case .savingAnswers: String(localized: "Saving the answers")
        case .addingPet: String(localized: "Adding the pet")
        case .savingClient: String(localized: "Saving the client")
        case .savingContact: String(localized: "Saving the contact")
        case .merging: String(localized: "Merging the two clients")
        case .signing: String(localized: "Saving the signature")
        case .savingPet: String(localized: "Saving the pet")
        case .addingAlert: String(localized: "Adding the alert")
        case .removingAlert: String(localized: "Removing the alert")
        case .savingPrices: String(localized: "Saving the prices")
        case .savingNote: String(localized: "Saving the note")
        case .addingPhoto: String(localized: "Saving the photo")
        case .addingDocument: String(localized: "Saving the document")
        case .reviewing: String(localized: "Saving the review")
        }
    }

    /// What did not happen, in front of the reason.
    var notDone: String {
        switch self {
        case .addingClient: String(localized: "Client not added.")
        case .savingAnswers: String(localized: "Answers not saved.")
        case .addingPet: String(localized: "Pet not added.")
        case .merging: String(localized: "Not merged.")
        case .signing: String(localized: "Signature not saved.")
        case .addingAlert: String(localized: "Alert not added.")
        case .removingAlert: String(localized: "Alert not removed.")
        case .savingPrices: String(localized: "Prices not saved.")
        case .savingNote: String(localized: "Note not saved.")
        case .addingPhoto: String(localized: "Photo not saved.")
        case .addingDocument: String(localized: "Document not saved.")
        case .savingClient, .savingContact, .savingPet, .reviewing: String(localized: "Not saved.")
        }
    }
}

extension ClientsTrouble {
    /// Someone else got there first, so the person has to look before trying again.
    var isOvertaken: Bool { failure == .conflict || failure == .notFound }

    var notice: Notice {
        if isOvertaken {
            return Notice(
                head: String(localized: "Already changed."),
                detail: String(localized: "Someone else changed this first. Close this to see how it stands now.")
            )
        }
        return failure.maybeSaved ? .notConfirmed : Notice(head: work.notDone, detail: failure.reason)
    }
}

extension Notice {
    /// The answer was lost, so nobody knows whether it is saved.
    static var notConfirmed: Notice {
        Notice(
            head: String(localized: "Not confirmed."),
            detail: String(localized: "The server did not answer. Trying again cannot save it twice.")
        )
    }
}

private extension APIFailure {
    var reason: String {
        switch self {
        case .offline: String(localized: "The phone has no connection.")
        case .wait: String(localized: "The server is busy. Try again in a moment.")
        case .invalid(let fields): Self.invalidReason(fields)
        case .refused(let refusal): refusal.text
        default: Notice.notConfirmed.detail
        }
    }

    static func invalidReason(_ fields: [String]) -> String {
        let names = Set(fields.map { $0.split(separator: ".").last.map(String.init) ?? $0 })
        if names.contains("phone") { return String(localized: "The server did not accept that phone number.") }
        if names.contains("email") { return String(localized: "The server did not accept that email.") }
        if names.contains("channel") { return String(localized: "Messages need the phone or the email they go to.") }
        if names.contains("code") { return String(localized: "This pet already has that alert.") }
        if !names.isDisjoint(with: ["isPrimary", "archived"]) { return String(localized: "Make another person the main contact first.") }
        if !names.isDisjoint(with: ["intoCustomerId", "customerId"]) { return String(localized: "That client was merged or archived.") }
        if names.contains("expiresOn") { return String(localized: "Write the date the record expires.") }
        if names.contains("uploadId") { return String(localized: "The file did not arrive whole. Try again to send it from the start.") }
        return String(localized: "The server did not accept it. Check what you wrote.")
    }
}

// MARK: Files

extension FileProblem {
    var notice: Notice {
        switch self {
        case .tooLarge:
            Notice(head: String(localized: "Too large."), detail: String(localized: "A file can hold up to 20 MB. Take a photo of it instead."))
        case .wrongType:
            Notice(head: String(localized: "Not a photo or PDF."), detail: String(localized: "Choose a photo, or a PDF for a document."))
        case .unreadable:
            Notice(head: String(localized: "Not readable."), detail: String(localized: "This file is empty or damaged. Choose another one."))
        }
    }
}

extension APIFailure {
    /// Why a file or its record was not saved. The file stays on screen.
    func fileNotice(for work: ClientsWork) -> Notice {
        switch self {
        case .unexpected:
            Notice(head: work.notDone, detail: String(localized: "The file storage did not answer. The file is still here, so try again."))
        case .offline:
            Notice(head: work.notDone, detail: String(localized: "The phone has no connection. The file is still here."))
        case .noAnswer:
            Notice(head: work.notDone, detail: String(localized: "The connection was lost. The file is still here, so try again."))
        default:
            Notice(head: work.notDone, detail: reason)
        }
    }
}
