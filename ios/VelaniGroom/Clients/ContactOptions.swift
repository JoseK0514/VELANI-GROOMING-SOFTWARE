import Foundation

/// A way to reach one contact, as a choice under the three dots of their row.
enum ContactWay: Hashable, Identifiable, Sendable {
    case call(String)
    case text(String)
    case whatsApp(String)
    case email(String)
    case copyNumber(String)

    var id: Self { self }

    /// The ways that apply to this person, in the order they show. The web lists the same ones.
    static func all(for contact: ClientContact) -> [ContactWay] {
        var ways: [ContactWay] = []
        if let phone = contact.phone {
            ways.append(.call(phone))
            ways.append(contact.channel == .whatsapp ? .whatsApp(phone) : .text(phone))
        }
        if let email = contact.email { ways.append(.email(email)) }
        if let phone = contact.phone { ways.append(.copyNumber(phone)) }
        return ways
    }

    var title: String {
        switch self {
        case .call(let phone): String(localized: "Call \(ClientWords.unbroken(DayWords.phone(phone)))")
        case .text: String(localized: "Send a text message")
        case .whatsApp: String(localized: "Send a WhatsApp message")
        case .email(let email): String(localized: "Email \(email)")
        case .copyNumber: String(localized: "Copy the number")
        }
    }

    /// What the phone opens. Nil for the number that is copied.
    var address: URL? {
        switch self {
        case .call(let phone): URL(string: "tel:\(phone)")
        case .text(let phone): URL(string: "sms:\(phone)")
        // WhatsApp takes the number with its country code and no plus sign.
        case .whatsApp(let phone): URL(string: "https://wa.me/\(phone.filter(\.isNumber))")
        case .email(let email): URL(string: "mailto:\(email)")
        case .copyNumber: nil
        }
    }

    /// What is copied when the device cannot open it, the way the row shows it.
    var written: String {
        switch self {
        case .call(let phone), .text(let phone), .whatsApp(let phone), .copyNumber(let phone): DayWords.phone(phone)
        case .email(let email): email
        }
    }

    /// Said when this device could not call or write, once the number or the address was copied.
    var copied: String {
        if case .email = self { String(localized: "The address was copied. You can use it on another device.") }
        else { String(localized: "The number was copied. You can use it on another device.") }
    }
}
