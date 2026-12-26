import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import VelaniGroom

/// Answers each request from what a test wrote for it, and keeps what was sent.
private actor BookingServer: ClientTransport {
    struct Sent: Sendable {
        let method: String
        let address: String
        let query: [URLQueryItem]
        let key: String?
        let body: String

        func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
    }

    private(set) var sent: [Sent] = []
    private let status: Int
    private let answer: @Sendable (Sent) -> String

    init(status: Int = 200, answer: @escaping @Sendable (Sent) -> String) {
        self.status = status
        self.answer = answer
    }

    func send(_ request: HTTPRequest, body: HTTPBody?, baseURL: URL, operationID: String) async throws -> (HTTPResponse, HTTPBody?) {
        let parts = URLComponents(string: request.path ?? "")
        let text = if let body { try await String(collecting: body, upTo: 100_000) } else { "" }
        let one = Sent(
            method: request.method.rawValue,
            address: parts?.path ?? "",
            query: parts?.queryItems ?? [],
            key: request.headerFields[HTTPField.Name("Idempotency-Key")!],
            body: text
        )
        sent.append(one)
        let type = status < 400 ? "application/json" : "application/problem+json"
        return (HTTPResponse(status: .init(code: status), headerFields: [.contentType: type]), HTTPBody(answer(one)))
    }
}

@Suite("Booking against the server's contract")
struct LiveBookingTests {
    private typealias F = BookingFixture

    private static func fields(_ id: String) -> String {
        #"""
        "id":"\#(id)","version":1,"status":"scheduled","statusSince":"2026-12-24T12:00:00.000Z","locationId":"l-1","serviceDate":"2026-12-24",
        "dropOffFrom":"2026-12-24T13:00:00.000Z","dropOffTo":"2026-12-24T13:00:00.000Z","expectedPickupAt":"2026-12-24T16:00:00.000Z",
        "pet":{"id":"p-max","name":"Max","species":"dog","size":"small","alerts":[]},"customer":{"id":"c-1","name":"Rivera"},
        "groomer":{"id":"m-1","name":"Kiara Vega"},"bather":null,"serviceNames":[{"nameEn":"Full groom","nameEs":"Grooming completo"}],
        "quotedFromCents":4500,"quotedToCents":6000,"confirmed":false,"priceAccepted":false,"dueCents":0,"nextActions":["check_in"]
        """#
    }

    private static func appointment(_ id: String) -> String {
        #"""
        {\#(fields(id)),"groupId":null,"depositRequiredCents":0,"contacts":[],"services":[],"confirmation":null,"outcome":null,
         "outcomeReason":null,"cancellationReason":null,"release":null,"events":[],"messages":[],"priceAcceptances":[],"signatures":[],
         "notes":[],"photos":[],"payments":[],
         "balance":{"chargeCents":0,"paidCents":0,"tipCents":0,"refundedCents":0,"dueCents":0,"paymentStatus":"unpaid"},
         "requirements":{"priceAccepted":false,"missingAgreements":[],"missingDocuments":[]}}
        """#
    }

    private static let attempt = Attempt(key: "try-1", at: F.at(F.thursday, 8))

    private static func newVisit(groupId: String? = nil) -> NewVisit {
        NewVisit(
            id: "a-9", locationId: "l-1", petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1",
            serviceDate: F.thursday, dropOff: F.exact(F.thursday, 13), depositCents: nil, groupId: groupId
        )
    }

    private func booking(_ server: BookingServer) -> LiveBooking {
        LiveBooking(client: Backend.client(token: { "token-123" }, transport: server))
    }

    @Test("Asks for a range of days in one question and follows its pages")
    func pages() async throws {
        let server = BookingServer { sent in
            sent.value("cursor") == nil
                ? #"{"items":[{\#(Self.fields("a-1"))}],"nextCursor":"next"}"#
                : #"{"items":[{\#(Self.fields("a-2"))}],"nextCursor":null}"#
        }
        let visits = try await booking(server).visits(from: "2026-12-20", to: "2026-12-26", at: "l-1", of: "b-1")
        #expect(visits.map(\.visit.id) == ["a-1", "a-2"])
        let sent = await server.sent
        #expect(sent.map { $0.value("cursor") } == [nil, "next"])
        #expect(sent.first?.value("from") == "2026-12-20")
        #expect(sent.first?.value("to") == "2026-12-26")
    }

    @Test("Asks for times with every service, and reads windows and exact times")
    func times() async throws {
        let server = BookingServer { _ in
            #"""
            {"locationId":"l-1","serviceDate":"2026-12-24","petId":"p-max",
             "quotedFromCents":4500,"quotedToCents":6000,"totalMinutes":90,"groomers":[
              {"groomer":{"id":"m-1","name":"Kiara Vega"},
               "windows":[{"windowId":"w-1","dropOffFrom":"2026-12-24T13:00:00.000Z","dropOffTo":"2026-12-24T15:00:00.000Z","placesLeft":2}],
               "exactTimes":[{"exactTime":"2026-12-24T17:00:00.000Z","placesLeft":1}]},
              {"groomer":null,"windows":[],"exactTimes":[]}]}
            """#
        }
        let question = TimesQuestion(
            locationId: "l-1", serviceDate: F.thursday, petId: "p-max", serviceIds: ["s-1", "s-3"], movingVisitId: "a-1"
        )
        let open = try await booking(server).openTimes(question, of: "b-1")
        let sent = try #require(await server.sent.first)
        #expect(sent.query.filter { $0.name == "serviceIds" }.map(\.value) == ["s-1", "s-3"])
        #expect(sent.value("movingAppointmentId") == "a-1")
        #expect(!sent.query.contains { $0.name == "batherId" })
        #expect(open.groomers.count == 1)
        #expect(open.groomers.first?.times == [
            OpenTime(dropOff: F.window(F.thursday), placesLeft: 2),
            OpenTime(dropOff: F.exact(F.thursday, 13), placesLeft: 1),
        ])
    }

    private static let card = #""petId":"p-max","preferences":null,"preferencesLanguage":null,"preferencesTranslation":null,"preferredGroomerId":null,"usualIntervalWeeks":null,"alerts":[],"earlierVisits":[]"#
    private static let summary = #"{"appointmentId":"a-7","serviceDate":"2026-12-24","outcome":"complete","serviceNames":[],"notes":[],"photos":[]}"#

    @Test("Reads the last completed visit whole, and a pet that never came has none")
    func lastVisit() async throws {
        let server = BookingServer { sent in
            if sent.address.hasSuffix("/pets/p-max/groom-card") { return #"{\#(Self.card),"latestVisit":\#(Self.summary)}"# }
            if sent.address.hasSuffix("/groom-card") { return #"{\#(Self.card),"latestVisit":null}"# }
            return Self.appointment("a-7").replacingOccurrences(of: #""status":"scheduled""#, with: #""status":"completed""#)
        }
        let api = booking(server)
        let last = try #require(try await api.lastVisit("p-max", of: "b-1"))
        #expect(last.detail.visit.id == "a-7")
        #expect(last.detail.visit.status == .completed)
        #expect(last.serviceDate == F.thursday)
        #expect(last.petId == "p-max")
        #expect(try await api.lastVisit("p-new", of: "b-1") == nil)
        let addresses = await server.sent.map { $0.method + " " + ($0.address.components(separatedBy: "/b-1").last ?? "") }
        #expect(addresses == ["GET /pets/p-max/groom-card", "GET /appointments/a-7", "GET /pets/p-new/groom-card"])
    }

    @Test("Asks for days with room for every pet at once, and holds nothing by asking")
    func suitableDays() async throws {
        let server = BookingServer { _ in
            #"""
            {"from":"2026-12-24","until":"2027-01-20",
             "pets":[{"petId":"p-max","quotedFromCents":4500,"quotedToCents":6000,"totalMinutes":90}],
             "days":[{"serviceDate":"2026-12-24","pets":[
              {"petId":"p-max","groomer":{"id":"m-1","name":"Kiara Vega"},"windowId":null,
               "dropOffFrom":"2026-12-24T13:00:00.000Z","dropOffTo":"2026-12-24T13:00:00.000Z"},
              {"petId":"p-luna","groomer":{"id":"m-1","name":"Kiara Vega"},"windowId":"w-1",
               "dropOffFrom":"2026-12-24T13:00:00.000Z","dropOffTo":"2026-12-24T15:00:00.000Z"}]}]}
            """#
        }
        let question = DaysQuestion(locationId: "l-1", from: F.thursday, pets: [
            .init(petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1", near: .init(time: "09:00", isWindow: false)),
            .init(petId: "p-luna", serviceIds: ["s-2"]),
        ])
        let found = try await booking(server).suitableDays(question, of: "b-1")
        let sent = try #require(await server.sent.first)
        #expect(sent.method == "POST")
        #expect(sent.key == nil)
        let body = try #require(try JSONSerialization.jsonObject(with: Data(sent.body.utf8)) as? [String: Any])
        let pets = try #require(body["pets"] as? [[String: Any]])
        #expect(body["from"] as? String == F.thursday)
        #expect(pets.map { $0["groomerId"] as? String } == ["m-1", nil])
        #expect((pets.first?["near"] as? [String: Any])?["time"] as? String == "09:00")
        #expect(found.until == "2027-01-20")
        #expect(found.quotes == [.init(petId: "p-max", price: PriceRange(fromCents: 4500, toCents: 6000), minutes: 90)])
        #expect(found.days.first?.places == [
            .init(petId: "p-max", groomer: F.kiara, dropOff: F.exact(F.thursday, 9)),
            .init(petId: "p-luna", groomer: F.kiara, dropOff: F.window(F.thursday)),
        ])
    }

    @Test("Books with the visit's own id, the group and the try key, and leaves out a deposit nobody asked for")
    func book() async throws {
        let server = BookingServer(status: 201) { _ in Self.appointment("a-9") }
        _ = try await booking(server).book(Self.newVisit(groupId: "g-1"), of: "b-1", attempt: Self.attempt)
        let sent = try #require(await server.sent.first)
        #expect(sent.method == "POST")
        #expect(sent.key == "try-1")
        let body = try #require(try JSONSerialization.jsonObject(with: Data(sent.body.utf8)) as? [String: Any])
        #expect(body["id"] as? String == "a-9")
        #expect(body["groupId"] as? String == "g-1")
        #expect((body["dropOff"] as? [String: String])?["exactTime"]?.hasPrefix("2026-12-24T17:00:00") == true)
        #expect(body["depositRequiredCents"] == nil)
    }

    @Test("Sends each change to its own address")
    func changes() async throws {
        let server = BookingServer { _ in Self.appointment("a-1") }
        let api = booking(server)
        let all: [BookingChange] = [
            .move(serviceDate: F.thursday, dropOff: F.window(F.thursday), groomerId: "m-2"),
            .reassign(groomerId: "m-2"), .confirm, .cancel(reason: "Pet is sick"), .noShow, .services(["s-1", "s-3"]),
        ]
        for change in all {
            _ = try await api.change(change, visit: "a-1", of: "b-1", attempt: Self.attempt)
        }
        let sent = await server.sent
        #expect(sent.map { $0.address.split(separator: "/").last.map(String.init) } == ["reschedule", "reassign", "confirm", "cancel", "no-show", "services"])
        let bodies = sent.map { (try? JSONSerialization.jsonObject(with: Data($0.body.utf8))) as? [String: Any] }
        #expect((bodies[0]?["dropOff"] as? [String: String]) == ["windowId": "w-1"])
        #expect(bodies[0]?["groomerId"] as? String == "m-2")
        #expect(bodies[1]?["groomerId"] as? String == "m-2")
        #expect(bodies[2] == nil)
        #expect(bodies[3]?["reason"] as? String == "Pet is sick")
        #expect(bodies[4] == nil)
        #expect(bodies[5]?["serviceIds"] as? [String] == ["s-1", "s-3"])
    }

    @Test("Reads a refusal as a reason the screen can say", arguments: [
        ("capacity_full", BookingRefusal.full),
        ("deposit_required", BookingRefusal.depositNeeded),
    ])
    func refusals(code: String, reason: BookingRefusal) async {
        let server = BookingServer(status: 409) { _ in #"{"code":"\#(code)","status":409}"# }
        await #expect(throws: APIFailure.booking(reason)) {
            _ = try await booking(server).book(Self.newVisit(), of: "b-1", attempt: Self.attempt)
        }
    }

    @Test("What is refused about one pet of several is understood too", arguments: [
        ("pets.0.groomerId", "invalid", .groomerGone), ("groomerId", "invalid", .groomerGone), ("pets.1.serviceIds.0", "no_price", .noPrice),
    ] as [(String, String, BookingRefusal)])
    func refusedForOnePet(path: String, code: String, reason: BookingRefusal) async {
        let server = BookingServer(status: 422) { _ in
            #"{"code":"validation_failed","status":422,"fields":[{"path":"\#(path)","code":"\#(code)"}]}"#
        }
        await #expect(throws: APIFailure.booking(reason)) {
            _ = try await booking(server).book(Self.newVisit(), of: "b-1", attempt: Self.attempt)
        }
    }

    @Test("A window that no longer fits the hours means another time has to be picked")
    func windowOutsideHours() async {
        let server = BookingServer(status: 422) { _ in
            #"{"code":"validation_failed","status":422,"fields":[{"path":"dropOff.windowId","code":"outside_hours"}]}"#
        }
        await #expect(throws: APIFailure.booking(.wayNotOffered)) {
            _ = try await booking(server).book(Self.newVisit(), of: "b-1", attempt: Self.attempt)
        }
    }
}
