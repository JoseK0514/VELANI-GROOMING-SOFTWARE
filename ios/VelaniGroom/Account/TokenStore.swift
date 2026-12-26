import Foundation
#if canImport(Security)
import Security
#endif

/// Where a token lives between launches: the one of the session, the ones the
/// server has yet to hear are over, and the one that opens a shared phone. The
/// lock on the session is kept the same way.
protocol TokenStore: Sendable {
    func read() -> String?
    func save(_ token: String)
    func delete()
}

#if canImport(Security)
/// The Keychain. The token can be read after the phone's first unlock, so the
/// app works when it wakes in the background, and it never leaves this device
/// in a backup or a transfer.
struct KeychainTokenStore: TokenStore {
    var service = Self.session

    static let session = "com.velanigroom.session"
    static let leaving = "com.velanigroom.leaving"
    static let device = "com.velanigroom.device"
    static let lock = "com.velanigroom.lock"

    private var item: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "token",
        ]
    }

    func read() -> String? {
        var query = item
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    func save(_ token: String) {
        SecItemDelete(item as CFDictionary)
        var new = item
        new[kSecValueData as String] = Data(token.utf8)
        new[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(new as CFDictionary, nil)
    }

    func delete() {
        SecItemDelete(item as CFDictionary)
    }
}
#endif

/// Reads the stored token once and keeps it in memory, so a request never
/// waits on the Keychain and a person stays signed in for this run even if
/// the Keychain refuses a write.
final class CachedTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private let stored: any TokenStore
    private var token: String?

    init(_ stored: any TokenStore) {
        self.stored = stored
        self.token = stored.read()
    }

    func read() -> String? {
        lock.withLock { token }
    }

    func save(_ token: String) {
        lock.withLock { self.token = token }
        stored.save(token)
    }

    func delete() {
        lock.withLock { token = nil }
        stored.delete()
    }
}

/// Keeps the token in memory only. For tests and the debug scenes.
final class MemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?

    init(token: String? = nil) {
        self.token = token
    }

    func read() -> String? {
        lock.withLock { token }
    }

    func save(_ token: String) {
        lock.withLock { self.token = token }
    }

    func delete() {
        lock.withLock { token = nil }
    }
}
