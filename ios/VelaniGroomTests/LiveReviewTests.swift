import Foundation
import Testing
@testable import VelaniGroom

/// Checks that the server's flagged changes become what the page shows, and
/// that a review leaves the app the way the server expects.
@Suite("Review calls")
struct LiveReviewTests {
    private static let page = #"""
    {"items":[
      {"id":"c-1","memberId":"m-3","operation":"acceptPrice","appointmentId":"a-1","outcome":"flagged","flagReason":"invalid_transition",
       "request":{"path":"/x","body":{"acceptedByName":"Ana Rivera","lines":[{"kind":"service","amountCents":5000},{"kind":"discount","amountCents":-500}]}},
       "deviceTime":"2026-12-24T18:15:00.000Z","receivedAt":"2026-12-24T18:20:00.000Z","resolvedBy":null,"resolvedAt":null},
      {"id":"c-2","memberId":"m-3","operation":"markReady","appointmentId":"a-1","outcome":"flagged","flagReason":"invalid_transition",
       "request":{"path":"/x","body":{"outcome":"not_performed","outcomeReason":"Muy nervioso"}},
       "deviceTime":"2026-12-24T18:15:00.000Z","receivedAt":"2026-12-24T18:20:00.000Z","resolvedBy":null,"resolvedAt":null},
      {"id":"c-3","memberId":"m-3","operation":"somethingNew","appointmentId":null,"outcome":"flagged","flagReason":null,"request":null,
       "deviceTime":null,"receivedAt":"2026-12-24T18:20:00.000Z","resolvedBy":null,"resolvedAt":null}],
     "nextCursor":"after-3"}
    """#

    private static let reviewed = #"""
    {"id":"c-1","memberId":"m-3","operation":"checkIn","appointmentId":"a-1","outcome":"resolved","flagReason":"invalid_transition",
     "request":{"path":"/x","body":null},"deviceTime":null,"receivedAt":"2026-12-24T18:20:00.000Z",
     "resolvedBy":"m-1","resolvedAt":"2026-12-24T19:00:00.000Z"}
    """#

    private func review(_ answer: StubTransport.Answer) -> (LiveReview, StubTransport) {
        let transport = StubTransport(answer)
        return (LiveReview(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    @Test("It asks for the ones that wait and reads what was written with each")
    func waiting() async throws {
        let (review, transport) = review(.json(200, Self.page))
        let page = try await review.waiting(20, after: "after-0", of: "b-1")

        let path = try #require(await transport.sent.first?.request.path)
        #expect(path.hasPrefix("/api/v1/businesses/b-1/changes?"))
        #expect(path.contains("outcome=flagged") && path.contains("limit=20") && path.contains("cursor=after-0"))
        #expect(page.next == "after-3")

        let taken = Date(timeIntervalSince1970: 1_798_136_100)
        #expect(page.items.map(\.step) == [.acceptPrice, .markReady, nil])
        #expect(page.items.map(\.visitId) == ["a-1", "a-1", nil])
        #expect(page.items.map(\.at) == [taken, taken, taken + 300])
        #expect(page.items.map(\.written) == [
            WrittenStep(totalCents: 4500, acceptedBy: "Ana Rivera"),
            WrittenStep(outcome: .notPerformed, reason: "Muy nervioso"),
            WrittenStep(),
        ])
    }

    @Test("The note goes with the review, and nothing when there is none", arguments: ["Booked again", nil])
    func finish(note: String?) async throws {
        let (review, transport) = review(.json(200, Self.reviewed))
        try await review.finish("c-1", note: note, of: "b-1", attempt: Attempt(key: "k-1", at: .now))

        let sent = try #require(await transport.sent.first)
        #expect(sent.request.method == .post)
        #expect(sent.request.path == "/api/v1/businesses/b-1/changes/c-1/resolve")
        #expect(sent.request.headerFields[.init("Idempotency-Key")!] == "k-1")
        #expect(sent.json["note"] as? String == note)
    }
}
