import Foundation

extension Session {
    /// A session over the network. The app gives it the Keychain, and
    /// `scripts/live-server` a server on the same machine.
    static func live(
        server: URL = Backend.server,
        on phone: ThisDevice,
        tokens: any TokenStore,
        leaving: any TokenStore,
        device: any TokenStore,
        lock: any TokenStore,
        defaults: UserDefaults = .standard
    ) -> Session {
        let tokens = CachedTokenStore(tokens)
        let device = CachedTokenStore(device)
        let requests = Requests()
        let client = Backend.client(server: server, token: { tokens.read() }, device: { device.read() }, requests: requests)
        return Session(
            account: LiveAccount(client: client, device: phone),
            salon: LiveSalon(client: client),
            desk: .live(client),
            tokens: tokens,
            leaving: CachedTokenStore(leaving),
            device: device,
            lock: CachedTokenStore(lock),
            requests: requests,
            defaults: defaults
        )
    }
}
