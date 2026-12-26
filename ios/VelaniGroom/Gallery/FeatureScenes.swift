#if DEBUG
import SwiftUI

/// The scenes of each feature, each in its own file. A scene is opened by
/// name with `-scene <name>`, like the ones in `DebugScene`.
@MainActor
enum FeatureScenes {
    static var requested: AnyView? {
        guard let name = UserDefaults.standard.string(forKey: "scene") else { return nil }
        for scenes in [InfoScenes.all, VisitScenes.all, PaymentsScenes.all, ClientsScenes.all, BookingScenes.all, DeskScenes.all, SetupScenes.all, AccountScenes.all, MotionScenes.all] {
            if let make = scenes[name] { return make() }
        }
        return nil
    }
}
#endif
