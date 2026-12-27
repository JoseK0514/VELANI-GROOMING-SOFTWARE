import Foundation
import Testing
@testable import VelaniGroom

/// Checks the steps that were not applied: how each is told, and that one
/// leaves the list only once the server confirmed its review.
@MainActor
@Suite("Changes to review")
struct ReviewTests {
    private struct Made {
        let model: ReviewModel
        let review: ScriptedReview
        let salon: ScriptedSalon
    }

    private static let zone = Fixture.sanJuan.timeZone
    /// 3:00 in the afternoon.
    private static let now = after(6 * 60)

    nonisolated private static func after(_ minutes: Int) -> Date {
        Fixture.morning.addingTimeInterval(Double(minutes) * 60)
    }

    private static func change(_ id: String = "c-1", _ edit: (inout FlaggedChange) -> Void = { _ in }) -> FlaggedChange {
        var change = FlaggedChange(id: id, memberId: "m-3", step: .checkIn, visitId: "a-1", at: after(315), receivedAt: after(316))
        edit(&change)
        return change
    }

    private static func event(_ status: VisitStatus, _ minutes: Int, from: VisitStatus? = .scheduled, by actor: String = "m-1", heard: Int? = nil) -> VisitEvent {
        VisitEvent(id: "\(status)-\(minutes)", status: status, from: from, at: after(minutes), actorId: actor, recordedAt: heard.map(after))
    }

    private static let booked = event(.scheduled, -4000, from: nil)

    private static func detail(_ status: VisitStatus, _ events: [VisitEvent]) -> VisitDetail {
        VisitDetail(
            visit: Fixture.visit("a-1", status, pet: "Luna"),
            contacts: [],
            events: events,
            acceptedTotalCents: nil,
            missingAgreements: [],
            missingDocuments: [],
            services: []
        )
    }

    private func setup(_ changes: [FlaggedChange]) -> Made {
        let review = ScriptedReview(changes)
        let salon = ScriptedSalon(
            locations: [Fixture.sanJuan],
            staff: [Fixture.kiara, Fixture.sonia, Fixture.deskOnly],
            visits: [Self.detail(.cancelled, [Self.booked, Self.event(.cancelled, 200)])]
        )
        let account = ScriptedAccount(person: Fixture.person(salons: [Fixture.salon]))
        let (session, _) = Fixture.session(account, salon: salon, desk: Desk(review: review))
        return Made(model: ReviewModel(session: session, salon: Fixture.salon, now: { Self.now }), review: review, salon: salon)
    }

    private func plain(_ text: String) -> String {
        text.replacing("\u{202F}", with: " ").replacing("\u{A0}", with: " ")
    }

    // MARK: Reading what waits

    @Test("It says who took the step, on which pet and when, and why it was not applied")
    func sentence() async throws {
        let made = setup([Self.change()])
        await made.model.load()
        let entry = try #require(made.model.entries?.first)
        #expect(plain(ReviewWords.attempted(entry, in: made.model.zone)) == "Andrés Colón checked Luna in at 2:15 PM")
        #expect(ReviewWords.notApplied(entry) == "Luna's check-in was not applied")
        #expect(ReviewWords.whyNot(entry) == "The appointment had been cancelled.")
    }

    @Test("A person who left and a visit that is gone still leave a sentence to read")
    func gone() async throws {
        let made = setup([Self.change { $0.memberId = "m-9"; $0.visitId = "a-9" }])
        await made.model.load()
        let entry = try #require(made.model.entries?.first)
        #expect(plain(ReviewWords.attempted(entry, in: Self.zone)) == "Someone who left the salon checked a pet in at 2:15 PM")
        #expect(ReviewWords.notApplied(entry) == "A pet's check-in was not applied")
        #expect(ReviewWords.whyNot(entry) == "The visit had already changed.")
    }

    @Test("The steps stand under the day they were taken")
    func days() async {
        let day = 24 * 60
        let made = setup([
            Self.change(),
            Self.change("c-2") { $0.at = Self.after(-day) },
            Self.change("c-3") { $0.at = Self.after(-day - 5) },
            Self.change("c-4") { $0.at = Self.after(-3 * day) },
        ])
        await made.model.load()
        #expect(made.model.days.map { ReviewWords.dayTitle($0.entries[0], now: Self.now, in: Self.zone) } == [
            "Today", "Yesterday", DayWords.dateLine(Self.after(-3 * day), in: Self.zone),
        ])
        #expect(made.model.days.map(\.entries.count) == [1, 2, 1])
    }

    @Test("It reads twenty at a time and goes on from the last one")
    func pages() async {
        let made = setup((0..<25).map { Self.change("c-\($0)") })
        await made.model.load()
        #expect(made.model.entries?.count == 20)
        #expect(made.model.hasMore)
        await made.model.loadMore()
        #expect(made.model.entries?.map(\.id) == (0..<25).map { "c-\($0)" })
        #expect(!made.model.hasMore)
    }

    @Test("An older page that fails keeps what is on the screen and can be asked for again")
    func olderPageFails() async {
        let made = setup((0..<21).map { Self.change("c-\($0)") })
        await made.model.load()
        made.review.fail(.waiting, with: .offline)
        await made.model.loadMore()
        #expect(made.model.moreFailure == .offline)
        #expect(made.model.entries?.count == 20)
        made.review.succeed(.waiting)
        await made.model.loadMore()
        #expect(made.model.moreFailure == nil)
        #expect(made.model.entries?.count == 21)
    }

    @Test("Without a connection it says so, and reads again later")
    func offline() async {
        let made = setup([Self.change()])
        made.review.fail(.waiting, with: .offline)
        await made.model.load()
        #expect(made.model.entries == nil)
        #expect(made.model.failure == .offline)
        made.review.succeed(.waiting)
        await made.model.load()
        #expect(made.model.entries?.count == 1)
        #expect(made.model.failure == nil)
    }

    @Test("It counts what waits for the row in More")
    func count() async {
        let few = setup([Self.change(), Self.change("c-2")])
        await few.model.count()
        #expect(few.model.waiting == .init(count: 2, hasMore: false))
        let many = setup((0..<101).map { Self.change("c-\($0)") })
        await many.model.count()
        #expect(many.model.waiting == .init(count: 100, hasMore: true))
        #expect(ReviewWords.count(many.model) == "100+")
    }

    @Test("A count that failed is not the same as none")
    func countFailed() async {
        let made = setup([])
        #expect(ReviewWords.count(made.model) == nil)
        await made.model.count()
        #expect(ReviewWords.count(made.model) == "None")
        made.review.fail(.waiting, with: .offline)
        await made.model.count()
        // The number from before may be wrong by now, so it does not stay.
        #expect(ReviewWords.count(made.model) == "Check changes")
        made.review.succeed(.waiting)
        await made.model.count()
        #expect(ReviewWords.count(made.model) == "None")
    }

    // MARK: Why a step was not applied

    @Test("The reason is where the visit stood", arguments: [
        (.checkIn, .noShow, "The visit had been marked as a no-show."),
        (.startGrooming, .scheduled, "The pet was not checked in."),
        (.markReady, .checkedIn, "Grooming had not started."),
        (.completePickup, .inProgress, "The pet was not ready for pickup."),
        (.acceptPrice, .ready, "The pet was already ready for pickup."),
        (.acceptPrice, .completed, "The pet had already been picked up."),
        (nil, .ready, "The visit had already changed."),
    ] as [(FlaggedStep?, VisitStatus, String)])
    func reason(step: FlaggedStep?, status: VisitStatus, words: String) {
        let entry = ReviewEntry(change: Self.change { $0.step = step }, detail: Self.detail(status, [Self.booked, Self.event(status, 100)]))
        #expect(ReviewWords.whyNot(entry) == words)
    }

    @Test("It goes by where the visit stood when the step arrived, and not by what came after or was heard of later")
    func whatCameAfter() {
        let events = [Self.booked, Self.event(.cancelled, 200), Self.event(.scheduled, 330, from: .cancelled)]
        #expect(ReviewWords.whyNot(ReviewEntry(change: Self.change(), detail: Self.detail(.scheduled, events))) == "The appointment had been cancelled.")
        let heardLater = [Self.booked, Self.event(.cancelled, 200), Self.event(.noShow, 300, heard: 400)]
        #expect(ReviewWords.whyNot(ReviewEntry(change: Self.change(), detail: Self.detail(.noShow, heardLater))) == "The appointment had been cancelled.")
    }

    @Test("It keeps what was written, who changed the visit first, where it stands now and when a late step was sent")
    func facts() {
        let late = Self.change {
            $0.step = .completePickup
            $0.receivedAt = Self.after(400)
            $0.written = WrittenStep(pickedUpBy: "Marta Rivera", authorizedBy: "Javier Rivera")
        }
        let events = [Self.booked, Self.event(.inProgress, 60, from: .checkedIn, by: "m-2"), Self.event(.ready, 410, from: .inProgress)]
        var detail = Self.detail(.ready, events)
        detail.visit.statusSince = Self.after(410)
        let facts = ReviewWords.facts(ReviewEntry(change: late, detail: detail), staff: [Fixture.sonia], in: Self.zone)
        #expect(facts.map { [$0.label, plain($0.value), plain($0.note ?? "")] } == [
            ["Picked up by", "Marta Rivera", ""],
            ["Authorized by", "Javier Rivera", ""],
            ["Grooming started", "Sonia Rosario", "10:00 AM"],
            ["Visit now", "Ready since 3:50 PM", ""],
            ["Sent", "3:40 PM", ""],
        ])
    }

    // MARK: Marking it as reviewed

    @Test("It says so only once the server confirmed it, with the note, and the visit stays as it is")
    func finish() async {
        let made = setup([Self.change()])
        await made.model.load()
        #expect(await made.model.finish("c-1", note: "  She came later "))
        #expect(made.review.received.map(\.changeId) == ["c-1"])
        #expect(made.review.received.map(\.note) == ["She came later"])
        // It stays until the confirmation was read.
        #expect(made.model.entries?.count == 1)
        await made.model.leave("c-1")
        #expect(made.model.entries?.isEmpty == true)
        #expect(made.salon.received.isEmpty)
    }

    @Test("A review that got no answer keeps the entry and can be sent again")
    func again() async {
        let made = setup([Self.change()])
        await made.model.load()
        made.review.fail(.finish, with: .offline)
        #expect(await !made.model.finish("c-1", note: ""))
        #expect(made.model.sender.trouble?.failure == .offline)
        #expect(made.model.entries?.count == 1)
        made.review.succeed(.finish)
        #expect(await made.model.finish("c-1", note: ""))
        #expect(made.review.received.map(\.note) == [nil])
    }

    @Test("A change that is no longer waiting leaves the list when its form closes")
    func overtaken() async {
        let made = setup([Self.change()])
        await made.model.load()
        made.review.fail(.finish, with: .notFound)
        #expect(await !made.model.finish("c-1", note: ""))
        made.review.review("c-1")
        await made.model.settle()
        #expect(made.model.entries?.isEmpty == true)
        #expect(made.model.sender.trouble == nil)
    }

    @Test("The last one on a page brings the next page")
    func nextPage() async {
        let made = setup((0..<21).map { Self.change("c-\($0)") })
        await made.model.load()
        for entry in made.model.entries ?? [] {
            _ = await made.model.finish(entry.id, note: "")
            await made.model.leave(entry.id)
        }
        #expect(made.model.entries?.map(\.id) == ["c-20"])
    }
}
