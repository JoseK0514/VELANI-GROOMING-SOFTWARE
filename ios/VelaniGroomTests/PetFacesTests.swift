import Foundation
import Testing
import UIKit
@testable import VelaniGroom

@Suite("The small photos of the list")
@MainActor
struct PetFacesTests {
    /// How many photos are on their way, and which addresses were read.
    private actor Files {
        private(set) var open = 0
        private(set) var most = 0
        private(set) var read: [String] = []

        func file(_ address: URL, _ picture: Data) async -> Data? {
            open += 1
            most = max(most, open)
            read.append(address.lastPathComponent)
            for _ in 0..<20 { await Task.yield() }
            open -= 1
            return address.lastPathComponent == "bad" ? nil : picture
        }
    }

    @Test("A photo is asked for once, a few at a time, and again when it failed")
    func aFewAtATime() async throws {
        let picture = try #require(UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).image { _ in }.pngData())
        let ids = ["1", "2", "3", "4", "5"]
        let addresses = Dictionary(uniqueKeysWithValues: (ids + ["bad"]).map { ($0, URL(string: "https://files.example/\($0)")!) })
        let clients = ScriptedClients(.init(addresses: addresses))
        let files = Files()
        let faces = PetFaces(clients: clients, businessId: "b-1", now: { Fixture.morning }, read: { await files.file($0, picture) })

        await withTaskGroup(of: Bool.self) { group in
            for id in ids + ["1"] { group.addTask { await faces.picture(id) != nil } }
            for await isThere in group { #expect(isThere) }
        }
        #expect(await files.most <= PetFaces.atOnce)
        #expect(Set(await files.read) == Set(ids))
        #expect(await files.read.count <= 6)
        let asked = clients.calls.count
        #expect(await faces.picture("1") != nil)
        #expect(clients.calls.count == asked)

        #expect(await faces.picture("bad") == nil)
        #expect(await faces.picture("bad") == nil)
        #expect(clients.calls.count == asked + 2)
    }
}
