import Foundation
import Testing
@testable import VelaniGroom

@Suite("The pages anyone can read")
struct PublicPageTests {
    @Test("Each opens on the web, in the language of the app")
    func addresses() {
        #expect(PublicPage.allCases.map { $0.address(in: .en).absoluteString } == [
            "https://app.velanigroom.com/help?lang=en",
            "https://app.velanigroom.com/privacy?lang=en",
            "https://app.velanigroom.com/terms?lang=en",
        ])
        #expect(PublicPage.privacy.address(in: .es).absoluteString == "https://app.velanigroom.com/privacy?lang=es")
    }
}
