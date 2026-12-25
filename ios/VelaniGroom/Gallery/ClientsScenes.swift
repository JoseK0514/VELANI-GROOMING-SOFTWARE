#if DEBUG
import SwiftUI

/// Pictures of clients, their pets and their files. List each name in
/// `ios/scripts/scenes/clients.txt` too, so a build photographs it.
@MainActor
enum ClientsScenes {
    static let all: [String: () -> AnyView] = [:]
}
#endif
