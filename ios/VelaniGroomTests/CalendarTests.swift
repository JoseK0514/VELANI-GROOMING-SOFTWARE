import Foundation
import Testing
@testable import VelaniGroom

@Suite("Calendar")
@MainActor
struct CalendarTests {
    private typealias F = BookingFixture

    private static let some = F.script {
        func pet(_ id: String, _ name: String, _ status: VisitStatus = .scheduled, minutes: Int = 0) -> DayVisit {
            Fixture.visit(id, status, pet: name, minutes: minutes)
        }
        $0.visits = [
            CalendarVisit(serviceDate: F.thursday, visit: pet("a-2", "Coco", minutes: 60)),
            CalendarVisit(serviceDate: F.thursday, visit: pet("a-1", "Max")),
            CalendarVisit(serviceDate: F.thursday, visit: pet("a-3", "Nala", .cancelled)),
            CalendarVisit(serviceDate: F.friday, visit: pet("a-4", "Rocky", .noShow)),
            CalendarVisit(serviceDate: F.saturday, visit: pet("a-5", "Luna")),
        ]
        $0.places = DayPlaces(holdingPlaces: 8, plannedPlaces: 2)
    }

    private func open(_ script: ScriptedBooking.Script = some, as membership: Membership = Fixture.salon) -> (CalendarModel, F.Made) {
        let made = F.calendar(script, as: membership)
        let clock = made.clock
        return (CalendarModel(session: made.session, salon: membership, defaults: made.defaults, now: { clock.now }), made)
    }

    @Test("Opens on this week and asks for its visits once")
    func week() async {
        let (model, made) = open()
        await model.load()
        #expect(model.span == .week)
        #expect(model.day == F.thursday)
        #expect(model.days.first == "2026-12-20")
        #expect(made.booking.ranges == ["2026-12-20/2026-12-26"])
        #expect(made.booking.calls.filter { $0 == .places }.count == 1)
    }

    @Test("Counts the pets booked on a day, without cancelled visits and no-shows")
    func counts() async {
        let (model, _) = open()
        #expect(model.count(on: F.thursday) == nil)
        await model.load()
        #expect(model.count(on: F.thursday) == 2)
        #expect(model.count(on: F.friday) == 0)
        #expect(model.booked.map(\.petName) == ["Max", "Coco"])
        #expect(model.notComing.map(\.petName) == ["Nala"])
        #expect(model.places == DayPlaces(holdingPlaces: 8, plannedPlaces: 2))
    }

    @Test("Reads another day of the same week without asking for the week again")
    func otherDay() async {
        let (model, made) = open()
        await model.load()
        await model.choose(F.saturday)
        #expect(model.booked.map(\.petName) == ["Luna"])
        #expect(made.booking.ranges.count == 1)
        await model.move(by: 1)
        #expect(model.day == "2027-01-02")
        #expect(made.booking.ranges.last == "2026-12-27/2027-01-02")
        #expect(!model.showsToday)
    }

    @Test("Shows a month in one question")
    func month() async {
        let (model, made) = open()
        await model.load()
        await model.show(.month)
        #expect(model.days.count == 31)
        #expect(made.booking.ranges.last == "2026-12-01/2026-12-31")
    }

    @Test("Keeps the week on screen when reading it again fails")
    func offline() async {
        let (model, made) = open()
        await model.load()
        made.booking.fail(.visits, with: .offline)
        await model.load()
        #expect(model.failure == .offline)
        #expect(model.count(on: F.thursday) == 2)
        made.booking.succeed(.visits)
        await model.load()
        #expect(model.failure == nil)
    }

    @Test("Ignores the answer for a week that is no longer on screen")
    func overtaken() async {
        let (model, made) = open()
        await model.load()
        made.booking.hold(.visits)
        async let first: Void = model.move(by: 1)
        async let second: Void = model.move(by: 1)
        try? await Task.sleep(for: .milliseconds(30))
        made.booking.release()
        _ = await (first, second)
        #expect(model.days.first == "2027-01-03")
        #expect(!model.isLoading)
    }

    @Test("Keeps the newer answer when a slow one for the same week comes after it")
    func lateAnswer() async {
        let (model, made) = open(F.script { $0.details = [F.booked()] })
        await model.load()
        #expect(model.count(on: F.thursday) == 1)
        // The calendar reads itself again on a slow connection while the visit is cancelled.
        made.booking.holdCalendar()
        async let first: Void = model.load()
        try? await Task.sleep(for: .milliseconds(30))
        made.booking.answerCalendarAgain()
        made.booking.setStatus("a-1", .cancelled)
        await model.load()
        #expect(model.count(on: F.thursday) == 0)
        made.booking.releaseCalendar()
        await first
        #expect(model.count(on: F.thursday) == 0)
    }

    @Test("Knows the days the salon is closed")
    func closed() async {
        let (model, _) = open(F.script())
        await model.load()
        #expect(model.isClosed("2026-12-20"))
        #expect(!model.isClosed(F.thursday))
    }

    @Test("Offers booking to owners and front desk, not to a groomer")
    func roles() {
        #expect(open().0.canBook)
        #expect(open(as: F.frontDesk).0.canBook)
        #expect(!open(as: F.groomer).0.canBook)
    }

    @Test("Names what a salon still has to set up")
    func gaps() {
        #expect(F.rules.gaps(at: F.place) == [])
        var empty = F.rules
        empty.offersExactTimes = false
        empty.services = []
        empty.groomers = []
        var bare = F.place
        bare.hours = []
        bare.dropOffWindows = []
        #expect(empty.gaps(at: bare) == [.hours, .dropOffTimes, .services, .groomers])
        var idle = F.rules
        for index in idle.services.indices { idle.services[index].prices = [:] }
        idle.groomers = [BookingGroomer(id: "m-1", name: "Kiara Vega", serviceIds: [], shifts: [])]
        #expect(idle.gaps(at: F.place) == [.prices, .groomerServices, .shifts])
    }

    @Test("Counts what was set up meanwhile, without opening the calendar again")
    func setUpMeanwhile() async {
        var bare = F.rules
        bare.locations = [F.place]
        bare.locations[0].hours = []
        let (model, made) = open(F.script { $0.rules = bare })
        await model.load()
        #expect(model.gaps == [.hours])
        made.booking.set(F.rules)
        await model.load()
        #expect(model.gaps == [])
        // Once nothing is missing, the rules are read again only when the calendar comes back on screen.
        await model.load()
        #expect(made.booking.calls.filter { $0 == .rules }.count == 2)
        var closed = F.rules
        closed.locations = [F.place]
        closed.locations[0].hours.removeAll { $0.weekday == 4 }
        made.booking.set(closed)
        await model.refresh()
        #expect(made.booking.calls.filter { $0 == .rules }.count == 3)
        #expect(model.isClosed(F.thursday))
    }

    @Test("Signs out when the session has ended")
    func signedOut() async {
        let (model, made) = open()
        made.booking.fail(.rules, with: .signedOut)
        await model.load()
        #expect(made.session.phase == .signedOut)
    }
}

@Suite("Calendar dates")
struct CalendarDatesTests {
    @Test("Counts days, weeks and months on the salon's calendar")
    func dates() {
        #expect(BookingDates.adding(days: 1, to: "2026-12-31") == "2027-01-01")
        #expect(BookingDates.week(of: "2026-12-24").count == 7)
        #expect(BookingDates.week(of: "2026-12-20").first == "2026-12-20")
        #expect(BookingDates.month(of: "2028-02-10").count == 29)
        #expect(BookingDates.adding(months: 1, to: "2027-01-31") == "2027-02-28")
        #expect(BookingDates.adding(months: -1, to: "2027-01-15") == "2026-12-15")
    }
}
