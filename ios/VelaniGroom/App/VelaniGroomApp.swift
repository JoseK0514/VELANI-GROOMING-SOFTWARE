import SwiftUI

@main
struct VelaniGroomApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
                .tint(Palette.accentText.color)
        }
    }
}

/// The first screen. Until sign-in exists, a debug build opens the design
/// gallery and a release build shows the name alone.
struct RootView: View {
    var body: some View {
        #if DEBUG
        DesignGallery()
        #else
        Text(verbatim: "VELANI")
            .font(.headline)
            .tracking(3)
        #endif
    }
}
