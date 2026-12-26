import SwiftUI

@main
struct VelaniGroomApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
                .tint(Palette.accentText.color)
                #if DEBUG
                .modifier(DrawnMark())
                #endif
        }
    }
}

/// The first screen. A debug build can open the design gallery or one scene
/// instead, with the launch arguments `-galleryPage` and `-scene`.
struct RootView: View {
    @State private var session = Session.live()

    var body: some View {
        #if DEBUG
        if let scene = DebugScene.requested {
            scene.view
        } else if let scene = FeatureScenes.requested {
            scene
        } else if UserDefaults.standard.object(forKey: "galleryPage") != nil {
            DesignGallery()
        } else {
            SessionView(session: session)
        }
        #else
        SessionView(session: session)
        #endif
    }
}

extension Session {
    /// The session of the real app: the server of this build and the Keychain.
    static func live() -> Session {
        let tokens = CachedTokenStore(KeychainTokenStore())
        let device = CachedTokenStore(KeychainTokenStore(service: KeychainTokenStore.device))
        let requests = Requests()
        let client = Backend.client(token: { tokens.read() }, device: { device.read() }, requests: requests)
        return Session(
            account: LiveAccount(client: client, device: ThisDevice(name: UIDevice.current.name)),
            salon: LiveSalon(client: client),
            desk: .live(client),
            tokens: tokens,
            leaving: CachedTokenStore(KeychainTokenStore(service: KeychainTokenStore.leaving)),
            device: device,
            lock: CachedTokenStore(KeychainTokenStore(service: KeychainTokenStore.lock)),
            requests: requests
        )
    }
}
