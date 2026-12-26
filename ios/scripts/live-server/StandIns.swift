// The few things of Apple's platforms that the network code touches and Linux
// does not have. None of it sends, reads or decides anything about a request.
import Foundation

/// Without the string catalog the words stay in English.
extension String {
    init(localized text: String) { self = text }
}

final class ListFormatter {
    static func localizedString(byJoining all: [String]) -> String { all.joined(separator: ", ") }
}

func freshId() -> String { UUID().uuidString.lowercased() }

struct ScreenInfo: Equatable {
    struct Item: Equatable { var head: String?; let text: String }
    let title: String
    let items: [Item]
}

/// The photos of the pets draw with UIKit. Whoever leaves only has to let go of them.
@MainActor
enum PetFaces {
    static func forget() {}
}
