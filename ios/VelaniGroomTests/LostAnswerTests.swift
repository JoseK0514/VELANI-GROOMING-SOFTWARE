import Foundation
import Testing
@testable import VelaniGroom

/// The same cases as the web's `tests/lostAnswer.test.ts`.
@Suite("A booking whose answer never came")
@MainActor
struct LostAnswerTests {
    private typealias F = BookingFixture

    private static let forMax = BookingModel.Start(customerId: "c-1", petId: "p-max")
    private static let atOne = TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13))
    private static let earlier = TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 9, 30))
    private static let notSure = "Could not confirm that Max is booked."

    /// Max is booked for Thursday at 13:00. The server saved it, and its answer never came.
    private func lost() async throws -> (b: Booking, first: String) {
        let b = await Booking(Self.forMax)
        await b.model.toggleService("s-1", for: "p-max")
        b.model.chooseTime(Self.atOne, for: "p-max")
        b.booking.loseAnswers(1)
        await b.model.send()
        return (b, try #require(b.booking.bookings.first?.visit.id))
    }

    private func bothPets(_ b: Booking) async {
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggle(F.coco)
        await b.model.toggleService("s-1", for: "p-max")
        await b.model.toggleService("s-1", for: "p-coco")
        b.model.chooseTime(Self.atOne, for: "p-max")
    }

    /// The visits of a pet that still stand, on every day a test books.
    private func standing(_ b: Booking, _ petId: String = "p-max") async throws -> [String] {
        try await b.booking.visits(from: F.thursday, to: "2027-03-01", at: "l-1", of: "b-1")
            .map(\.visit)
            .filter { $0.petId == petId && $0.status != .cancelled && $0.status != .noShow }
            .map(\.id)
    }

    // MARK: A changed choice

    enum Change: CaseIterable, Sendable { case time, day, service }

    @Test("A changed choice still leaves it open whether the pet is booked, and the page says so", arguments: Change.allCases)
    func changed(_ change: Change) async throws {
        let (b, first) = try await lost()
        switch change {
        case .time: b.model.chooseTime(Self.earlier, for: "p-max")
        case .day: await b.model.chooseDay(F.friday)
        case .service: await b.model.toggleService("s-3", for: "p-max")
        }
        #expect(b.model.entry("p-max")?.notice?.head == Self.notSure)
        let entry = try #require(await b.reopened(Self.forMax).entry("p-max"))
        #expect(entry.bookedBefore?.id == first)
        #expect(entry.kept == nil)
    }

    @Test("Never becomes a second visit, whatever is changed, let go of or reopened while the server cannot say")
    func neverTwice() async throws {
        let (b, first) = try await lost()
        b.model.chooseTime(Self.earlier, for: "p-max")
        b.booking.fail(.booked, with: .noAnswer)
        let model = await b.reopened(Self.forMax)
        #expect(model.entry("p-max")?.visitId == first)
        await model.useKept("p-max")
        await model.toggle(F.max)
        await model.toggle(F.max)
        #expect(model.entry("p-max")?.visitId == first)
        await model.toggleService("s-1", for: "p-max")
        await model.chooseDay(F.friday)
        model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.friday, 13)), for: "p-max")
        b.booking.succeed(.booked)
        await model.send()
        #expect(try await standing(b) == [first])
        #expect(model.entry("p-max")?.wasSavedBefore == true)
        #expect(model.entry("p-max")?.saved?.visit.dropOffFrom == F.at(F.thursday, 13))
    }

    @Test("Is not forgotten when the pet is let go of before its file is read")
    func letGoEarly() async throws {
        let (b, first) = try await lost()
        let model = await b.reopened(.init(customerId: "c-1"))
        b.booking.hold(.petFile)
        let reading = Task { await model.toggle(F.max) }
        while model.entry("p-max") == nil { await Task.yield() }
        await model.toggle(F.max)
        b.booking.release()
        await reading.value
        await model.toggle(F.max)
        #expect(model.entry("p-max")?.bookedBefore?.id == first)
    }

    @Test("Stays open when the server refuses the next try before it looks at the visit")
    func refusedLater() async throws {
        let (b, first) = try await lost()
        b.model.chooseTime(Self.earlier, for: "p-max")
        b.booking.fail(.book, with: .refused(.ownerNeeded))
        await b.model.send()
        #expect(b.model.entry("p-max")?.notice?.head == Self.notSure)
        #expect(await b.reopened(Self.forMax).entry("p-max")?.bookedBefore?.id == first)
    }

    @Test("Is a new booking once the server has said no")
    func saidNo() async {
        let b = await Booking(Self.forMax)
        await b.model.toggleService("s-1", for: "p-max")
        b.model.chooseTime(Self.atOne, for: "p-max")
        b.booking.refuse("p-max", .petNotBookable)
        await b.model.send()
        #expect(b.model.entry("p-max")?.notice?.head == "Max is not booked.")
        #expect(b.model.entry("p-max")?.mayBeSaved == false)
    }

    @Test("Holds for each of several pets")
    func severalPets() async throws {
        let b = await Booking()
        await bothPets(b)
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13)), for: "p-coco")
        // Max's answer comes, and the one after it does not.
        b.booking.loseAnswers(1, after: 1)
        await b.model.send()
        #expect(b.model.entry("p-max")?.saved != nil)
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 9, 30)), for: "p-coco")
        let model = await b.reopened(.init(customerId: "c-1", petId: "p-coco"))
        #expect(model.entry("p-coco")?.bookedBefore?.dropOffFrom == F.at(F.thursday, 13))
        #expect(try await standing(b, "p-coco").count == 1)
    }

    @Test("Holds for a pet at the counter")
    func walkIn() async throws {
        let start = BookingModel.Start(purpose: .walkIn, customerId: "c-1", petId: "p-max")
        let b = await Booking(start)
        await b.model.toggleService("s-1", for: "p-max")
        b.booking.loseAnswers(1)
        await b.model.send()
        await b.model.toggleService("s-3", for: "p-max")
        let first = try #require(b.booking.bookings.first?.visit.id)
        #expect(await b.reopened(start).entry("p-max")?.bookedBefore?.id == first)
    }

    @Test("Holds for a next visit")
    func nextVisit() async {
        let start = BookingModel.Start(customerId: "c-1", petId: "p-max", again: .init(visitId: "a-last"))
        let b = await Booking(start, script: F.script { $0.lastVisits = ["p-max": F.finished()] })
        await b.model.chooseDate("2027-01-15")
        b.booking.loseAnswers(1)
        await b.model.send()
        await b.model.chooseWeeks(.eight)
        #expect(b.model.entry("p-max")?.notice?.head == Self.notSure)
        #expect(await b.reopened(start).entry("p-max")?.bookedBefore?.dropOffFrom == F.at("2027-01-15", 9, 30))
    }

    // MARK: A visit that was saved and does not stand any more

    @Test("Is not called booked when the page opens again", arguments: [VisitStatus.cancelled, .noShow])
    func overWhenReopened(_ status: VisitStatus) async throws {
        let (b, first) = try await lost()
        b.booking.setStatus(first, status)
        let model = await b.reopened(Self.forMax)
        let entry = try #require(model.entry("p-max"))
        #expect(entry.bookedBefore == nil)
        #expect(entry.visitId != first)
        // What was chosen is offered again, and becomes a visit of its own.
        #expect(entry.kept?.visitId == entry.visitId)
        await model.useKept("p-max")
        await model.send()
        #expect(model.isDone)
        #expect(try await standing(b) == [entry.visitId])
    }

    @Test("Is booked anew at the time that was chosen after it", arguments: [VisitStatus.cancelled, .noShow])
    func overThenChanged(_ status: VisitStatus) async throws {
        let (b, first) = try await lost()
        b.booking.setStatus(first, status)
        b.model.chooseTime(Self.earlier, for: "p-max")
        await b.model.send()
        let entry = try #require(b.model.entry("p-max"))
        let visit = try #require(entry.saved?.visit)
        #expect(b.model.isDone)
        #expect(visit.status == .scheduled)
        #expect(visit.dropOffFrom == F.at(F.thursday, 9, 30))
        #expect(!entry.wasSavedBefore)
        #expect(try await standing(b) == [visit.id])
        #expect(b.seen.visits.map(\.status) == [.scheduled])
    }

    @Test("Is booked anew by trying again, although the server repeats its first answer", arguments: [VisitStatus.cancelled, .noShow])
    func overThenAgain(_ status: VisitStatus) async throws {
        let (b, first) = try await lost()
        b.booking.setStatus(first, status)
        await b.model.send()
        let visit = try #require(b.model.entry("p-max")?.saved?.visit)
        #expect(b.model.isDone)
        #expect(visit.id != first)
        #expect(try await standing(b) == [visit.id])
    }

    @Test("Is not called booked while the visit cannot be read, whatever became of it", arguments: [VisitStatus.cancelled, .noShow, .scheduled])
    func unread(_ status: VisitStatus) async throws {
        let (b, first) = try await lost()
        if status != .scheduled { b.booking.setStatus(first, status) }
        b.booking.fail(.booked, with: .noAnswer)
        await b.model.send()
        let entry = try #require(b.model.entry("p-max"))
        #expect(!b.model.isDone)
        #expect(entry.saved == nil)
        #expect(entry.notice?.head == Self.notSure)
        #expect(b.seen.visits.isEmpty)
        // The household cannot be left, and the same try goes again.
        #expect(!b.model.canLeaveHousehold)
        #expect(entry.visitId == first)
        #expect(b.model.canSend)
        b.booking.succeed(.booked)
        await b.model.send()
        let visit = try #require(b.model.entry("p-max")?.saved?.visit)
        #expect(b.model.isDone)
        #expect(visit.status == .scheduled)
        #expect((visit.id == first) == (status == .scheduled))
        #expect(try await standing(b) == [visit.id])
    }

    @Test("Shows where a visit stands now when it was moved meanwhile")
    func movedMeanwhile() async throws {
        let (b, first) = try await lost()
        let move = BookingChange.move(serviceDate: F.friday, dropOff: F.exact(F.friday, 13), groomerId: "m-1")
        _ = try await b.booking.change(move, visit: first, of: "b-1", attempt: Attempt(key: "their-move", at: F.at(F.thursday, 8)))
        await b.model.send()
        #expect(b.model.entry("p-max")?.saved?.visit.id == first)
        #expect(b.model.entry("p-max")?.saved?.visit.dropOffFrom == F.at(F.friday, 13))
    }

    @Test("Is not called checked in when it was called off after a check-in whose answer was lost")
    func overAfterCheckIn() async throws {
        let b = await Booking(.init(purpose: .walkIn, customerId: "c-1", petId: "p-max"))
        await b.model.toggleService("s-1", for: "p-max")
        b.salon.loseAnswers(1)
        await b.model.send()
        let first = try #require(b.booking.bookings.first?.visit.id)
        b.booking.setStatus(first, .cancelled)
        await b.model.send()
        let visit = try #require(b.model.entry("p-max")?.saved?.visit)
        #expect(b.model.isDone)
        #expect(visit.status == .checkedIn)
        #expect(visit.id != first)
    }

    @Test("Says why when the new one cannot be booked, and not that it is booked")
    func overAndFull() async throws {
        let (b, first) = try await lost()
        b.booking.setStatus(first, .cancelled)
        b.booking.take("m-1", F.exact(F.thursday, 13))
        await b.model.send()
        #expect(!b.model.isDone)
        #expect(b.model.entry("p-max")?.notice?.head == "Max needs a new time.")
        #expect(try await standing(b) == [])
    }

    @Test("Counts as booked when the pet came and went: the try is not made a second time")
    func cameAndWent() async throws {
        let (b, first) = try await lost()
        b.booking.setStatus(first, .completed)
        #expect(await b.reopened(Self.forMax).entry("p-max")?.bookedBefore?.id == first)
        b.model.chooseTime(Self.earlier, for: "p-max")
        await b.model.send()
        #expect(b.model.entry("p-max")?.wasSavedBefore == true)
        #expect(b.model.entry("p-max")?.saved?.visit.id == first)
        #expect(try await standing(b) == [first])
    }

    @Test("Is booked again for a pet at the counter, and that one is checked in")
    func overBeforeCheckIn() async throws {
        let b = await Booking(.init(purpose: .walkIn, customerId: "c-1", petId: "p-max"))
        await b.model.toggleService("s-1", for: "p-max")
        b.salon.fail(.apply, with: .offline)
        await b.model.send()
        let first = try #require(b.booking.bookings.first?.visit.id)
        #expect(b.model.entry("p-max")?.notice?.head == "Max is booked, not checked in.")
        b.booking.setStatus(first, .cancelled)
        b.salon.succeed(.apply)
        await b.model.send()
        let visit = try #require(b.model.entry("p-max")?.saved?.visit)
        #expect(b.model.isDone)
        #expect(visit.status == .checkedIn)
        #expect(visit.id != first)
        #expect(try await standing(b) == [visit.id])
    }

    @Test("Goes on for the pet it belonged to, and leaves the others as they are")
    func overForOne() async throws {
        let b = await Booking()
        await bothPets(b)
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.window(F.thursday)), for: "p-coco")
        b.booking.loseAnswers(1)
        await b.model.send()
        b.booking.setStatus(try #require(b.booking.bookings.first?.visit.id), .cancelled)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(try await standing(b).count == 1)
        #expect(try await standing(b, "p-coco").count == 1)
    }
}
