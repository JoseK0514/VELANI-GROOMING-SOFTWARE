import Foundation
import Testing
@testable import VelaniGroom

@Suite("The pages anyone can read")
struct PublicPageTests {
    @Test("Each opens on the web, in the language of the app")
    func addresses() {
        let site = URL(string: "https://app.example.com")!
        #expect(PublicPage.allCases.map { $0.address(in: .en, on: site).absoluteString } == [
            "https://app.example.com/help?lang=en",
            "https://app.example.com/privacy?lang=en",
            "https://app.example.com/terms?lang=en",
        ])
        #expect(PublicPage.privacy.address(in: .es, on: site).absoluteString == "https://app.example.com/privacy?lang=es")
    }
}

@Suite("The addresses of a build")
struct AddressTests {
    @Test("They come from the build's settings")
    func fromTheBuild() {
        #expect(Address.read("PomBopAPIHost", in: ["PomBopAPIHost": "api.example.com"])?.absoluteString == "https://api.example.com")
    }

    @Test("A build without one, or with something that is not a host, has no address", arguments: ["", "https://api.example.com", "api.example.com/v1"])
    func missing(host: String) {
        #expect(Address.read("PomBopAPIHost", in: ["PomBopAPIHost": host]) == nil)
        #expect(Address.read("PomBopAPIHost", in: nil) == nil)
    }

    @Test("A development build talks to staging, in both places")
    func staging() {
        #expect(Backend.server.host() == "api-staging.velanigroom.com")
        #expect(PublicPage.site.host() == "app-staging.velanigroom.com")
    }
}
