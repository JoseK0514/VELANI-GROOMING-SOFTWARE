import Foundation
import Testing
@testable import VelaniGroom

@Suite("Keychain")
struct KeychainTests {
    @Test("A token saved in the Keychain is read back, replaced and deleted")
    func roundTrip() {
        let store = KeychainTokenStore(service: "com.velanigroom.tests.\(UUID().uuidString)")
        #expect(store.read() == nil)

        store.save("first")
        #expect(store.read() == "first")

        store.save("second")
        #expect(store.read() == "second")

        store.delete()
        #expect(store.read() == nil)
    }
}
