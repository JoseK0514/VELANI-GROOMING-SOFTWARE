import Foundation
import Testing
@testable import VelaniGroom

@Suite("Changing a booked visit")
@MainActor
struct ChangesTests {
    private typealias F = BookingFixture

    private struct Opened {
        let model: ChangesModel
        let visit: VisitModel
        let booking: ScriptedBooking
        let salon: ScriptedSalon
        let seen: SeenVisits
    }

    private func open(as membership: Membership = Fixture.salon, _ edit: (inout DayVisit) -> Void = { _ in }) -> Opened {
        let entry = F.booked(edit)
        let made = F.calendar(F.script { $0.details = [entry] }, as: membership)
        made.booking.take("m-1", F.window(F.thursday))
        let seen = SeenVisits()
        let clock = made.clock
        let visit = VisitModel(
            session: made.session,
            salon: membership,
            visitId: "a-1",
            detail: entry.detail,
            now: { clock.now },
            onChange: { seen.visits.append($0) }
        )
        return Opened(model: ChangesModel(visit), visit: visit, booking: made.booking, salon: made.salon, seen: seen)
    }

    @Test("Offers what the server takes, to owners and front desk only")
    func offers() {
        let model = open { $0.isConfirmed = false }.model
        #expect([model.canMove, model.canReassign, model.canConfirm, model.canCancel, model.canMarkNoShow] == [true, true, true, true, true])
        #expect(open(as: F.frontDesk).model.canMove)
        #expect(!open(as: F.groomer).model.offersAny)
        // Before the drop-off time the server takes no no-show.
        #expect(!open { $0.steps = [.checkIn, .cancel, .reschedule] }.model.canMarkNoShow)
        let here = open { $0.status = .inProgress; $0.steps = [.markReady] }.model
        #expect([here.canMove, here.canReassign, here.canConfirm] == [false, true, false])
        #expect(!open { $0.status = .completed; $0.steps = [] }.model.offersAny)
    }

    @Test("Moves the visit to another day and time")
    func move() async {
        let o = open()
        await o.model.startOver()
        #expect(o.model.day == F.thursday)
        #expect(o.booking.questions.first?.petId == "p-max")
        #expect(o.booking.questions.first?.serviceIds == ["s-1"])
        #expect(o.booking.questions.first?.movingVisitId == "a-1")
        // Its own groomer comes first, and its own place counts as free.
        #expect(o.model.open?.groomers.first?.groomer.id == "m-1")
        #expect(o.model.open?.groomers.first?.times.count == 3)
        await o.model.chooseDay(F.friday)
        o.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.friday, 13)))
        #expect(await o.model.move() == .saved)
        #expect(o.visit.visit?.groomer?.name == "Sonia Rosario")
        #expect(o.visit.visit?.isConfirmed == false)
        #expect(o.model.saved == .move)
        #expect(o.seen.visits.count == 1)
        // It can be checked in only on its day.
        #expect(o.visit.mainStep == nil)
        await o.model.startOver()
        await o.model.chooseDay(F.thursday)
        o.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13)))
        #expect(await o.model.move() == .saved)
        #expect(o.visit.mainStep == .checkIn)
    }

    @Test("Changes the services, and says why when they do not fit")
    func services() async {
        let o = open()
        #expect(o.model.canChangeServices)
        o.booking.refuse("p-max", .full)
        #expect(await o.model.changeServices(["s-1", "s-3"]) == .notSaved)
        let full = o.model.trouble?.notice(pet: "Max", in: .gmt)
        #expect(full?.detail != ChangesModel.Trouble(work: .move, failure: .booking(.full)).notice(pet: "Max", in: .gmt).detail)
        let next = open()
        #expect(await next.model.changeServices(["s-1", "s-3"]) == .saved)
        #expect(next.visit.detail?.services.map(\.id) == ["s-1", "s-3"])
        #expect(next.model.saved == .services)
        #expect(next.visit.visit?.quotedFromCents == 5500)
        #expect(!open { $0.status = .checkedIn; $0.steps = [.acceptPrice] }.model.canChangeServices)
        #expect(!open(as: F.groomer).model.canChangeServices)
    }

    @Test("Does not move a visit to where it already is")
    func stays() async {
        let o = open()
        await o.model.startOver()
        o.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.window(F.thursday)))
        #expect(o.model.staysAsItIs)
        o.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.window(F.thursday)))
        #expect(!o.model.staysAsItIs)
    }

    @Test("Shows what is still open when the place was just taken")
    func taken() async {
        let o = open()
        await o.model.startOver()
        o.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13)))
        o.booking.take("m-2", F.exact(F.thursday, 13))
        #expect(await o.model.move() == .notSaved)
        #expect(o.model.trouble == ChangesModel.Trouble(work: .move, failure: .booking(.full)))
        #expect(o.model.choice == nil)
        #expect(o.model.open?.groomers.first { $0.groomer.id == "m-2" }?.times.count == 2)
    }

    @Test("Gives the visit another groomer, and leaves out who is full then")
    func reassign() async {
        let o = open()
        await o.model.startOver()
        #expect(o.model.otherGroomers.free == [F.sonia])
        #expect(await o.model.reassign(to: "m-2") == .saved)
        #expect(o.visit.visit?.groomer == F.sonia)
        #expect(o.booking.changes.first?.change == .reassign(groomerId: "m-2"))
        let other = open()
        other.booking.take("m-2", F.window(F.thursday))
        await other.model.startOver()
        #expect(other.model.otherGroomers.free == [])
        #expect(other.model.otherGroomers.full == [F.sonia])
    }

    @Test("Confirms, cancels with a reason, and marks a no-show")
    func others() async {
        let first = open { $0.isConfirmed = false }
        #expect(await first.model.confirm() == .saved)
        #expect(first.visit.visit?.isConfirmed == true)
        #expect(await first.model.cancel(reason: "Pet is sick") == .saved)
        #expect(first.visit.detail?.cancellationReason == "Pet is sick")
        #expect(!first.model.offersAny)
        let second = open()
        #expect(await second.model.markNoShow() == .saved)
        #expect(second.visit.visit?.status == .noShow)
    }

    @Test("Sends the same change again when no answer came")
    func lost() async {
        let o = open()
        o.booking.loseAnswers(1)
        #expect(await o.model.cancel(reason: "Pet is sick") == .notSaved)
        #expect(o.model.trouble?.failure == .noAnswer)
        #expect(await o.model.cancel(reason: "Pet is sick") == .saved)
        #expect(o.booking.changes.map(\.attempt.key).count == 2)
        #expect(Set(o.booking.changes.map(\.attempt.key)).count == 1)
    }

    @Test("Shows where the visit stands when someone changed it first")
    func overtaken() async {
        let o = open()
        o.booking.setStatus("a-1", .checkedIn)
        #expect(await o.model.cancel(reason: "Pet is sick") == .overtaken)
        #expect(o.visit.visit?.status == .checkedIn)
        #expect(!o.model.canCancel)
    }
}
