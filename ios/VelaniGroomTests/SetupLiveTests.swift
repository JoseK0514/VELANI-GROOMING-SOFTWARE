import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import VelaniGroom

/// Checks that the server's answers about a salon's setup become what the
/// screens show, and that a change leaves the app the way the server expects.
/// The answers are written the way the server writes them.
@Suite("Setup calls")
struct SetupLiveTests {
    /// Answers each address with its own body.
    private struct Desk: ClientTransport {
        let answers: [String: String]

        func send(_ request: HTTPRequest, body: HTTPBody?, baseURL: URL, operationID: String) async throws -> (HTTPResponse, HTTPBody?) {
            let answer = answers[operationID]
            return (
                HTTPResponse(status: .init(code: answer == nil ? 500 : 200), headerFields: [.contentType: "application/json"]),
                HTTPBody(answer ?? "{}")
            )
        }
    }

    private static let salon = #"""
    {"id":"b-1","name":"Salón Patitas","status":"active","language":"es","offersDropOffWindows":true,"offersExactTimes":false,
     "largeDogsCountDouble":false,"commissionAfterDiscounts":true,"tipsGoToGroomer":true,"requiresVaccinationRecord":false,
     "noShowLimit":null,"version":3}
    """#

    private static let location = #"""
    {"id":"l-1","name":"Salón Patitas","timeZone":"America/Puerto_Rico","holdingPlaces":8,"address":null,"phone":"+17875550142",
     "archivedAt":null,"version":2,"dropOffWindows":[{"id":"w-1","opensAt":"09:00","closesAt":"11:00"}],
     "hours":[{"weekday":1,"opensAt":"09:00","closesAt":"17:00"}]}
    """#

    private static let service = #"""
    {"id":"s-1","nameEn":"Full groom","nameEs":"Grooming completo","kind":"add_on","bathMinutes":45,"finishMinutes":75,"position":0,
     "retiredAt":"2026-12-24T13:00:00.000Z","version":1,"prices":[{"size":"extra_large","priceFromCents":4500,"priceToCents":6000}]}
    """#

    private static let member = #"""
    {"id":"m-1","name":"Kiara Vega","status":"active","isOwner":false,"isFrontDesk":false,"isGroomer":true,
     "email":"kiara@patitas.example","maxPetsPerDay":null,"maxPetsAtOnce":3,"commissionBps":4550,"acceptedAt":null,"removedAt":null,
     "invitationSentAt":"2026-12-24T13:00:00.000Z",
     "version":5,"shifts":[{"id":"sh-1","locationId":"l-1","weekday":1,"startsAt":"09:00","endsAt":"17:00"}],"serviceIds":["s-1"]}
    """#

    private static let summary = #"""
    {"id":"m-2","name":"Sonia Rosario","status":"active","isOwner":true,"isFrontDesk":false,"isGroomer":false}
    """#

    private static let agreement = #"""
    {"id":"g-1","kind":"matted_pet_release","nameEn":"Release","nameEs":"Relevo","required":true,"retiredAt":null,"version":2,
     "currentVersion":{"id":"v-2","number":2,"textEn":"Our text.","textEs":"Nuestro texto.","publishedAt":"2026-12-24T13:00:00.000Z"}}
    """#

    private func setup(_ answer: StubTransport.Answer) -> (LiveSetup, StubTransport) {
        let transport = StubTransport(answer)
        return (LiveSetup(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    private func failure(_ run: () async throws -> Void) async -> APIFailure? {
        do {
            try await run()
            return nil
        } catch {
            return error as? APIFailure
        }
    }

    private func fields(_ transport: StubTransport) async throws -> [String: Any] {
        try #require(await transport.sent.last).json
    }

    @Test("Everything the salon has set up is read, including the fields that hold nothing")
    func book() async throws {
        let transport = Desk(answers: [
            "getBusiness": Self.salon,
            "listLocations": "{\"items\":[\(Self.location)]}",
            "listServices": "{\"items\":[\(Self.service)]}",
            "listSurcharges": #"{"items":[{"id":"c-1","nameEn":"Matting","nameEs":"Nudos","amountCents":1500,"retiredAt":null,"version":1}]}"#,
            "listAgreements": "{\"items\":[\(Self.agreement)]}",
            "listMembers": "{\"items\":[\(Self.member),\(Self.summary)]}",
            "listTimeOff": #"{"items":[{"id":"t-1","memberId":"m-1","firstDay":"2027-01-04","lastDay":"2027-01-08","note":null,"createdAt":"2026-12-24T13:00:00.000Z"}]}"#,
        ])
        let setup = LiveSetup(client: Backend.client(token: { "token-123" }, transport: transport))
        let book = try await setup.book(of: "b-1") { _ in "2026-12-24" }

        #expect(book.salon.language == .es)
        #expect(book.salon.noShowLimit == nil)
        #expect(book.locations.first?.hours == [DayHours(weekday: 1, opensAt: "09:00", closesAt: "17:00")])
        #expect(book.locations.first?.address == nil)
        #expect(book.services.first?.kind == .addOn)
        #expect(book.services.first?.isRetired == true)
        #expect(book.services.first?.prices == [SizePrice(size: .extraLarge, fromCents: 4500, toCents: 6000)])
        #expect(book.charges.first?.amountCents == 1500)
        #expect(book.agreements.first?.text == TwoNames(en: "Our text.", es: "Nuestro texto."))
        // A groomer receives only a name for everyone else.
        #expect(book.members.map(\.id) == ["m-1"])
        #expect(book.members.first?.commissionBps == 4550)
        #expect(book.members.first?.maxPetsPerDay == nil)
        #expect(book.members.first?.invitationSentAt == Fixture.morning)
        #expect(book.timeOff.first?.note == nil)
    }

    @Test("Emptying a field sends null, because the server keeps a field that is missing")
    func emptied() async throws {
        let (setup, transport) = setup(.json(200, Self.member))
        _ = try await setup.apply(.member(SetupFixture.member("m-1") { $0.maxPetsAtOnce = 3 }), of: "b-1", attempt: Attempt(at: Fixture.morning))

        let sent = try await fields(transport)
        #expect(sent["commissionBps"] is NSNull)
        #expect(sent["maxPetsPerDay"] is NSNull)
        #expect(sent["maxPetsAtOnce"] as? Int == 3)
    }

    @Test("A salon with no limit and a place with no address say so")
    func emptiedSalon() async throws {
        let (salon, first) = setup(.json(200, Self.salon))
        _ = try await salon.apply(.salon(SetupFixture.fresh.salon), of: "b-1", attempt: Attempt(at: Fixture.morning))
        #expect(try await fields(first)["noShowLimit"] is NSNull)

        let (place, second) = setup(.json(200, Self.location))
        _ = try await place.apply(.location(SetupFixture.place), of: "b-1", attempt: Attempt(at: Fixture.morning))
        let sent = try await fields(second)
        #expect(sent["address"] is NSNull)
        #expect(sent["phone"] is NSNull)
    }

    @Test("A change that empties nothing adds nothing")
    func nothingEmptied() async throws {
        let (setup, transport) = setup(.json(201, #"""
        {"id":"t-1","memberId":"m-1","firstDay":"2027-01-04","lastDay":"2027-01-04","note":null,"createdAt":"2026-12-24T13:00:00.000Z"}
        """#))
        let timeOff = TimeOff(id: "t-1", memberId: "m-1", firstDay: "2027-01-04", lastDay: "2027-01-04")
        _ = try await setup.apply(.timeOff(timeOff), of: "b-1", attempt: Attempt(at: Fixture.morning))
        #expect(try await fields(transport).keys.sorted() == ["firstDay", "id", "lastDay", "memberId"])
    }

    @Test("Hours, windows, shifts and services say which version they started from, and learn the next one")
    func versions() async throws {
        let hours = [DayHours(weekday: 1, opensAt: "09:00", closesAt: "17:00")]
        let windows = [DropOffWindow(id: "w-1", opensAt: "09:00", closesAt: "11:00")]
        let shifts = [Shift(id: "sh-1", locationId: "l-1", weekday: 1, startsAt: "09:00", endsAt: "17:00")]
        let changes: [(SetupChange, answer: String, next: Int, path: String)] = [
            (.hours(locationId: "l-1", version: 7, hours), Self.location, 2, "/businesses/b-1/locations/l-1/hours"),
            (.windows(locationId: "l-1", version: 7, windows), Self.location, 2, "/businesses/b-1/locations/l-1/drop-off-windows"),
            (.shifts(memberId: "m-1", version: 7, shifts), Self.member, 5, "/businesses/b-1/members/m-1/shifts"),
            (.performs(memberId: "m-1", version: 7, serviceIds: ["s-1"]), Self.member, 5, "/businesses/b-1/members/m-1/services"),
        ]
        for (change, answer, next, path) in changes {
            let (setup, transport) = setup(.json(200, answer))
            #expect(try await setup.apply(change, of: "b-1", attempt: Attempt(at: Fixture.morning)) == next)
            let sent = try #require(await transport.sent.last)
            #expect(sent.request.path?.hasSuffix(path) == true)
            #expect(sent.request.method == .put)
            #expect(sent.json["version"] as? Int == 7)
        }
    }

    @Test("An invitation is emailed without saying anything but whose it is")
    func invitation() async throws {
        let (setup, transport) = setup(.json(200, Self.member))
        #expect(try await setup.apply(.invitation(memberId: "m-1"), of: "b-1", attempt: Attempt(at: Fixture.morning)) == 5)
        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path?.hasSuffix("/members/m-1/invitation") == true)
        #expect(sent.json.isEmpty)
    }

    @Test("Someone else's change is told apart from a change that did not go through")
    func overtaken() async {
        let (setup, _) = setup(.json(409, #"{"type":"about:blank","title":"Conflict","status":409,"code":"version_conflict","requestId":"r-1"}"#, type: "application/problem+json"))
        let failure = await failure { _ = try await setup.apply(.service(SetupFixture.groom), of: "b-1", attempt: Attempt(at: Fixture.morning)) }
        #expect(failure == .conflict)
    }

    @Test("A person with coming visits stays, and the answer says how many")
    func comingVisits() async throws {
        let (setup, _) = setup(.json(409, #"""
        {"type":"about:blank","title":"Conflict","status":409,"code":"member_has_appointments","requestId":"r-1",
         "data":{"openAppointments":3,"nextServiceDate":"2026-12-28"}}
        """#, type: "application/problem+json"))
        let visits = try await setup.remove("m-1", of: "b-1", attempt: Attempt(at: Fixture.morning))
        #expect(visits == ComingVisits(count: 3, nextDay: "2026-12-28"))
    }
}
