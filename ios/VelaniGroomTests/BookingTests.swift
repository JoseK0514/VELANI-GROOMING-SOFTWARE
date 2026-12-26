import Foundation
import Testing
@testable import VelaniGroom

/// A booking that is ready to choose a household, and what the screens behind it were told.
@MainActor
struct Booking {
    typealias F = BookingFixture

    let model: BookingModel
    let booking: ScriptedBooking
    let salon: ScriptedSalon
    let session: Session
    let defaults: UserDefaults
    let clock: TestClock
    let seen: SeenVisits

    init(
        _ start: BookingModel.Start = .init(),
        script: ScriptedBooking.Script = F.script(),
        as membership: Membership = Fixture.salon
    ) async {
        let made = F.calendar(script, as: membership)
        let seen = SeenVisits()
        let clock = made.clock
        model = BookingModel(
            session: made.session,
            salon: membership,
            start: start,
            defaults: made.defaults,
            now: { clock.now },
            pause: { await Task.yield() },
            onSaved: { seen.visits.append($0) }
        )
        booking = made.booking
        salon = made.salon
        session = made.session
        defaults = made.defaults
        self.clock = clock
        self.seen = seen
        await model.load()
    }

    /// The same device and the same server, after the page was closed.
    func reopened(_ start: BookingModel.Start) async -> BookingModel {
        let clock = clock
        let model = BookingModel(
            session: session, salon: Fixture.salon, start: start, defaults: defaults, now: { clock.now }, pause: { await Task.yield() }
        )
        await model.load()
        return model
    }

    /// Max and Coco, each with a service and the same window with a groomer of their own.
    static func both(script: ScriptedBooking.Script = F.script(), as membership: Membership = Fixture.salon) async -> Booking {
        let made = await Booking(script: script, as: membership)
        await made.model.choose(F.rivera)
        await made.model.toggle(F.max)
        await made.model.toggle(F.coco)
        await made.model.toggleService("s-1", for: F.max.id)
        await made.model.toggleService("s-1", for: F.coco.id)
        made.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.window(F.thursday)), for: F.max.id)
        made.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.window(F.thursday)), for: F.coco.id)
        return made
    }

    /// Max stands at the counter a few minutes after nine.
    static func maxIsHere(script: ScriptedBooking.Script = F.script(), minutes: Double = 7) async -> Booking {
        let made = await Booking(.init(purpose: .walkIn), script: script)
        made.clock.now = Fixture.morning.addingTimeInterval(minutes * 60)
        await made.model.choose(F.rivera)
        await made.model.toggle(F.max)
        await made.model.toggleService("s-1", for: F.max.id)
        return made
    }

    var bookedOnThursday: Int {
        get async throws { try await booking.visits(from: F.thursday, to: F.thursday, at: "l-1", of: "b-1").count }
    }
}

@Suite("New booking")
@MainActor
struct BookingTests {
    private typealias F = BookingFixture

    @Test("Lists households, and searches as the person types")
    func search() async {
        let b = await Booking()
        #expect(b.model.households?.map(\.name) == ["Rivera", "Ortiz"])
        let first = Task { await b.model.find("na") }
        // The first search has to begin before the second, whatever the machine is doing.
        while b.model.search != "na" { await Task.yield() }
        await b.model.find("nala")
        await first.value
        // The two may reach the server in either order. What was typed last is what shows.
        #expect(b.booking.searches.contains("nala"))
        #expect(b.model.search == "nala")
        #expect(b.model.households?.map(\.name) == ["Ortiz"])
    }

    @Test("Keeps what the person typed while the salon's rules were read")
    func typedEarly() async {
        let b = await Booking()
        b.model.search = "nala"
        await b.model.load()
        #expect(b.model.search == "nala")
        #expect(b.model.households?.map(\.name) == ["Ortiz"])
    }

    @Test("Chooses the only pet of a household, and none of several")
    func onlyPet() async {
        let b = await Booking()
        await b.model.choose(F.ortiz)
        #expect(b.model.pets.map(\.pet.name) == ["Nala"])
        await b.model.choose(F.rivera)
        #expect(b.model.pets == [])
        #expect(b.model.bookable.map(\.name) == ["Max", "Coco"])
    }

    @Test("Starts from a household and a pet")
    func start() async {
        let b = await Booking(.init(customerId: "c-1", petId: "p-coco", day: F.friday))
        #expect(b.model.household?.name == "Rivera")
        #expect(b.model.pets.map(\.pet.name) == ["Coco"])
        #expect(b.model.day == F.friday)
    }

    @Test("Takes a client that was just added, with its pet chosen, and reads the list again later")
    func newClient() async {
        let b = await Booking()
        await b.model.chooseNew(Household(id: "c-new", name: "Elena Cruz", pets: [F.toby]))
        #expect(b.model.pets.map(\.pet.name) == ["Toby"])
        let before = b.booking.searches.count
        await b.model.leaveHousehold()
        #expect(b.booking.searches.count == before + 1)
    }

    private static let nalaOwes = [UnpaidVisit(id: "a-7", serviceDate: "2026-12-14", petName: "Nala", dueCents: 4500)]

    /// The household of Nala, with a visit still to pay.
    private static var ortizOwes: Household {
        var household = F.ortiz
        household.unpaid = nalaOwes
        return household
    }

    @Test("Reads what the household owes without waiting for it, and never for a groomer")
    func owes() async throws {
        let households = [F.rivera, Self.ortizOwes]
        let b = await Booking(script: F.script { $0.households = households })
        b.booking.hold(.household)
        await b.model.choose(try #require(b.model.households?.last))
        #expect(b.model.pets.map(\.pet.name) == ["Nala"])
        #expect(b.model.household?.unpaid == nil)
        b.booking.release()
        await b.model.readingUnpaid?.value
        #expect(b.model.household?.unpaid == Self.nalaOwes)

        let forGroomer = await Booking(script: F.script { $0.households = households }, as: F.groomer)
        await forGroomer.model.choose(F.ortiz)
        await forGroomer.model.readingUnpaid?.value
        #expect(!forGroomer.booking.calls.contains(.household))
    }

    @Test("Says what an earlier household owes only beside that household, and books without the answer")
    func owesLate() async {
        let households = [F.rivera, Self.ortizOwes]
        let b = await Booking(script: F.script { $0.households = households })
        b.booking.hold(.household)
        await b.model.choose(F.ortiz)
        let first = b.model.readingUnpaid
        await b.model.leaveHousehold()
        await b.model.choose(F.rivera)
        b.booking.release()
        await first?.value
        await b.model.readingUnpaid?.value
        #expect(b.booking.calls.filter { $0 == .household }.count == 2)
        #expect(b.model.household?.id == F.rivera.id)
        #expect(b.model.household?.unpaid ?? [] == [])

        b.booking.fail(.household, with: .offline)
        await b.model.choose(F.ortiz)
        await b.model.readingUnpaid?.value
        #expect(b.model.failure == nil)
        #expect(b.model.household?.name == "Ortiz")
    }

    @Test("Tells no balance from one that could not be read, and tries again")
    func balance() async {
        let b = await Booking(script: F.script { $0.households = [F.rivera, Self.ortizOwes] })
        #expect(b.model.balance == .hidden)
        b.booking.hold(.household)
        await b.model.choose(F.rivera)
        #expect(b.model.balance == .checking)
        b.booking.release()
        await b.model.readingUnpaid?.value
        #expect(b.model.balance == .clear)
        b.booking.fail(.household, with: .offline)
        await b.model.choose(F.ortiz)
        await b.model.readingUnpaid?.value
        #expect(b.model.balance == .unread)
        b.booking.succeed(.household)
        await b.model.readUnpaid(again: true)
        #expect(b.model.balance == .owed)
        // Coming back while the server does not answer keeps what is known, and says it could not be checked.
        b.booking.fail(.household, with: .noAnswer)
        await b.model.readUnpaid()
        #expect(b.model.balance == .unread)
        #expect(b.model.household?.unpaid == Self.nalaOwes)
    }

    @Test("An earlier answer never counts, not even for the same household chosen again")
    func balanceChosenAgain() async {
        let b = await Booking(script: F.script { $0.households = [F.rivera, Self.ortizOwes] })
        b.booking.hold(.household)
        await b.model.choose(F.ortiz)
        let first = b.model.readingUnpaid
        await b.model.leaveHousehold()
        await b.model.choose(F.rivera)
        let second = b.model.readingUnpaid
        #expect(b.model.balance == .checking)
        await b.model.leaveHousehold()
        await b.model.choose(F.ortiz)
        b.booking.release()
        await first?.value
        await second?.value
        await b.model.readingUnpaid?.value
        #expect(b.booking.calls.filter { $0 == .household }.count == 3)
        #expect(b.model.household?.id == F.ortiz.id)
        #expect(b.model.balance == .owed)
    }

    @Test("Says nothing about a balance to a groomer, or for a client that was just added")
    func noBalance() async {
        let forGroomer = await Booking(as: F.groomer)
        await forGroomer.model.choose(F.ortiz)
        #expect(forGroomer.model.balance == .hidden)
        let b = await Booking()
        await b.model.chooseNew(Household(id: "c-new", name: "Elena Cruz", pets: [F.toby]))
        await b.model.readUnpaid()
        #expect(b.model.balance == .hidden)
        #expect(!b.booking.calls.contains(.household))
    }

    @Test("Adds a new pet to the booking and keeps what was chosen for the others")
    func newPet() async {
        let b = await Booking()
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggleService("s-1", for: F.max.id)
        await b.model.addNew(F.toby)
        await b.model.addNew(F.toby)
        #expect(b.model.bookable.map(\.name) == ["Max", "Coco", "Toby"])
        #expect(b.model.pets.map(\.pet.name) == ["Max", "Toby"])
        #expect(b.model.pets.map(\.services) == [["s-1"], []])
    }

    @Test("Offers the services that have a price for the pet, with the price agreed for it")
    func offers() async {
        let b = await Booking()
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggle(F.coco)
        #expect(b.model.services(for: F.max.id).map(\.price.fromCents) == [4500, 2500, 1000])
        // No price for nails on a large dog, so it is not offered.
        #expect(b.model.services(for: F.coco.id).map(\.id) == ["s-1", "s-2"])
    }

    @Test("Chooses the only main service")
    func onlyService() async {
        let b = await Booking(script: F.script { $0.rules.services = [F.groom, F.nails] })
        await b.model.choose(F.ortiz)
        #expect(b.model.pets.first?.services == ["s-1"])
        #expect(b.model.pets.first?.open?.price == PriceRange(fromCents: 4500, toCents: 6000))
    }

    @Test("Shows every open time with the pet's usual groomer first")
    func usualFirst() async {
        let b = await Booking()
        b.booking.take("m-1", F.window(F.thursday))
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggleService("s-1", for: F.max.id)
        let groomers = b.model.entry(F.max.id)?.open?.groomers
        #expect(groomers?.map(\.groomer.name) == ["Sonia Rosario", "Kiara Vega"])
        #expect(groomers?.map(\.times.count) == [3, 2])
    }

    @Test("Asks for the times again when the day changes, and forgets the time chosen")
    func otherDay() async {
        let b = await Booking.both()
        await b.model.chooseDay(F.friday)
        #expect(b.model.pets.allSatisfy { $0.choice == nil })
        #expect(!b.model.canSend)
        #expect(b.booking.questions.last?.serviceDate == F.friday)
    }

    @Test("Does not go to a day that has passed")
    func pastDay() async {
        let b = await Booking(.init(day: "2026-12-01"))
        #expect(b.model.day == F.thursday)
        await b.model.chooseDay("2026-12-23")
        #expect(b.model.day == F.thursday)
    }

    @Test("Books each pet as its own visit, joined as one booking")
    func bothPets() async {
        let b = await Booking.both()
        #expect(b.model.canSend)
        await b.model.send()
        #expect(b.model.isDone)
        let sent = b.booking.bookings.map(\.visit)
        #expect(sent.map(\.petId) == ["p-max", "p-coco"])
        #expect(sent.first?.groupId != nil)
        #expect(Set(sent.map(\.groupId)).count == 1)
        #expect(Set(sent.map(\.id)).count == 2)
        #expect(b.seen.visits.map(\.petName) == ["Max", "Coco"])
    }

    @Test("Sends no group for one pet")
    func onePet() async {
        let b = await Booking()
        await b.model.choose(F.ortiz)
        await b.model.toggleService("s-1", for: "p-nala")
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13)), for: "p-nala")
        await b.model.send()
        #expect(b.booking.bookings.count == 1)
        #expect(b.booking.bookings.first?.visit.groupId == nil)
        #expect(b.booking.bookings.first?.visit.dropOff == F.exact(F.thursday, 13))
    }

    @Test("Says which pet is booked and which is not, and books only the one that is left")
    func oneRefused() async {
        let b = await Booking.both()
        b.booking.take("m-1", F.window(F.thursday))
        await b.model.send()
        #expect(b.model.entry(F.max.id)?.saved?.visit.petName == "Max")
        #expect(b.model.entry(F.coco.id)?.saved == nil)
        #expect(b.model.entry(F.coco.id)?.trouble == .booking(.full))
        #expect(b.model.entry(F.coco.id)?.choice == nil)
        #expect(!b.model.isDone)
        // The times of that day are read again, and the button names the pet that is left.
        #expect(b.model.entry(F.coco.id)?.open != nil)
        #expect(b.model.sendTitle == "Book Coco")
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13)), for: F.coco.id)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.booking.bookings.map(\.visit.petId) == ["p-max", "p-coco", "p-coco"])
    }

    @Test("Sends the same try again when no answer came, so the pet is booked once")
    func lost() async throws {
        let b = await Booking.both()
        b.booking.loseAnswers(1)
        await b.model.send()
        #expect(b.model.entry(F.max.id)?.trouble == .noAnswer)
        // The one after it is not tried while the server does not answer.
        #expect(b.booking.bookings.count == 1)
        #expect(!b.model.canDrop(F.max.id))
        #expect(!b.model.canLeaveHousehold)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.booking.bookings[1].attempt.key == b.booking.bookings[0].attempt.key)
        #expect(try await b.bookedOnThursday == 2)
    }

    @Test("Finds the visit an unanswered try had saved, instead of booking the pet again at another time")
    func found() async throws {
        let b = await Booking.both()
        b.booking.loseAnswers(1)
        await b.model.send()
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13)), for: F.max.id)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.model.entry(F.max.id)?.wasSavedBefore == true)
        #expect(b.model.entry(F.max.id)?.saved?.visit.dropOffFrom == F.at(F.thursday, 9))
        #expect(try await b.bookedOnThursday == 2)
    }

    @Test("Asks front desk for a deposit when the household needs one")
    func deposit() async {
        let b = await Booking.both(as: F.frontDesk)
        b.booking.refuse("p-max", .depositNeeded)
        await b.model.send()
        #expect(b.model.needsDeposit)
        #expect(!b.model.canSend)
        // The time chosen stays: only the deposit is missing.
        #expect(b.model.entry(F.max.id)?.choice != nil)
        b.booking.accept("p-max")
        b.model.setDeposit(2000)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.booking.bookings.last?.visit.depositCents == 2000)
    }

    @Test("Drops a service the salon stopped offering")
    func retired() async {
        let b = await Booking.both()
        b.booking.refuse("p-max", .serviceRetired)
        var fewer = F.rules
        fewer.services.removeFirst()
        b.booking.set(fewer)
        await b.model.send()
        #expect(b.model.entry(F.max.id)?.trouble == .booking(.serviceRetired))
        #expect(b.model.entry(F.max.id)?.services == [])
        #expect(b.model.entry(F.max.id)?.choice == nil)
    }

    @Test("Does nothing more on a second press while it is saving")
    func twice() async {
        let b = await Booking.both()
        async let first: Void = b.model.send()
        async let second: Void = b.model.send()
        _ = await (first, second)
        #expect(b.booking.bookings.count == 2)
    }
}

@Suite("Walk-in")
@MainActor
struct WalkInTests {
    private typealias F = BookingFixture

    @Test("Books for this minute and checks the pet in, as two saves")
    func now() async {
        let b = await Booking.maxIsHere()
        #expect(b.model.entry(F.max.id)?.choice?.groomer.name == "Sonia Rosario")
        await b.model.send()
        #expect(b.booking.bookings.first?.visit.dropOff == F.exact(F.thursday, 9, 7))
        #expect(b.salon.received.count == 1)
        #expect(b.model.isDone)
        #expect(b.seen.visits.map(\.status) == [.scheduled, .checkedIn])
    }

    @Test("Takes the open window when the salon gives no exact times")
    func windowOnly() async {
        let b = await Booking.maxIsHere(script: F.script {
            $0.rules.offersExactTimes = false
            $0.dropOffs = { [F.window($0)] }
        })
        await b.model.send()
        #expect(b.booking.bookings.first?.visit.dropOff == F.window(F.thursday))
    }

    @Test("Offers the next times today when nobody is free, the nearest first and at most five")
    func laterToday() async throws {
        let b = await Booking.maxIsHere(
            script: F.script { $0.dropOffs = { [F.window($0), F.exact($0, 15), F.exact($0, 13), F.exact($0, 14)] } },
            minutes: 150
        )
        let open = try #require(b.model.entry(F.max.id)?.open)
        #expect(b.model.hereNow(open).isEmpty)
        #expect(b.model.entry(F.max.id)?.choice == nil)
        #expect(!b.model.canSend)
        #expect(!b.model.needsAnotherDay)
        #expect(b.model.laterToday(open) == [
            TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13), isLater: true),
            TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13), isLater: true),
            TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 14), isLater: true),
            TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 14), isLater: true),
            TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 15), isLater: true),
        ])
    }

    @Test("A window that opens hours from now is for later, not for now")
    func laterWindow() async throws {
        let afternoon = DropOff.window(id: "w-2", from: F.at(F.thursday, 13), to: F.at(F.thursday, 15))
        let b = await Booking.maxIsHere(script: F.script { $0.dropOffs = { _ in [afternoon] } })
        let open = try #require(b.model.entry(F.max.id)?.open)
        #expect(b.model.hereNow(open).isEmpty)
        #expect(b.model.laterToday(open).map(\.dropOff) == [afternoon, afternoon])
    }

    @Test("Books a later time today and does not check the pet in, even when it is sent close to that time")
    func comesBack() async throws {
        let b = await Booking.maxIsHere(script: F.script { $0.dropOffs = { [F.exact($0, 13)] } })
        #expect(b.model.sendTitle == String(localized: "Book"))
        let open = try #require(b.model.entry(F.max.id)?.open)
        b.model.chooseTime(try #require(b.model.laterToday(open).first), for: F.max.id)
        #expect(b.model.sendTitle == String(localized: "Book for \(DayWords.clock(F.at(F.thursday, 13), in: b.model.zone))"))
        b.clock.now = F.at(F.thursday, 12, 45)
        await b.model.send()
        #expect(b.booking.bookings.first?.visit.serviceDate == F.thursday)
        #expect(b.booking.bookings.first?.visit.dropOff == F.exact(F.thursday, 13))
        #expect(b.salon.received.isEmpty)
        #expect(b.model.isDone)
        #expect(b.model.entry(F.max.id)?.saved?.visit.status == .scheduled)
    }

    @Test("With one pet that stays and one that comes back, says so and checks in only the first")
    func oneStays() async {
        let b = await Booking.maxIsHere()
        await b.model.toggle(F.coco)
        await b.model.toggleService("s-1", for: F.coco.id)
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13), isLater: true), for: F.coco.id)
        #expect(b.model.sendTitle == String(localized: "Book \(2) pets, check in \(1)"))
        await b.model.send()
        #expect(b.salon.received.map(\.visitId) == [b.model.entry(F.max.id)?.visitId])
        #expect(b.model.isDone)
    }

    @Test("With no time left today, goes on to the next open day and keeps what was chosen")
    func dayFull() async {
        let b = await Booking.maxIsHere(script: F.script { $0.dropOffs = { $0 == F.thursday ? [] : [F.exact($0, 9, 30)] } })
        #expect(b.model.needsAnotherDay)
        await b.model.chooseAnotherDay()
        #expect(b.model.purpose == .appointment)
        #expect(b.model.day == F.friday)
        #expect(!b.model.needsAnotherDay)
        #expect(b.model.household?.id == F.rivera.id)
        #expect(b.model.entry(F.max.id)?.services == ["s-1"])
        #expect(b.model.entry(F.max.id)?.choice == nil)
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.friday, 9, 30)), for: F.max.id)
        #expect(b.model.sendTitle == String(localized: "Book"))
        await b.model.send()
        #expect(b.booking.bookings.first?.visit.serviceDate == F.friday)
        #expect(b.booking.bookings.first?.visit.dropOff == F.exact(F.friday, 9, 30))
        #expect(b.model.isDone)
    }

    @Test("On a closed day, goes on to the next day the salon opens")
    func closed() async {
        // Sunday. The salon opens again on Tuesday.
        let b = await Booking(.init(purpose: .walkIn))
        b.clock.now = F.at("2026-12-27", 10)
        await b.model.load()
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggleService("s-1", for: F.max.id)
        #expect(b.model.needsAnotherDay)
        await b.model.chooseAnotherDay()
        #expect(b.model.day == "2026-12-29")
    }

    @Test("A pet whose check-in failed is still checked in after another one moves to another day")
    func stillHere() async {
        let b = await Booking.maxIsHere()
        b.salon.fail(.apply, with: .offline)
        await b.model.send()
        b.salon.succeed(.apply)
        await b.model.chooseAnotherDay()
        #expect(b.model.sendTitle == String(localized: "Check in"))
        await b.model.send()
        #expect(b.model.entry(F.max.id)?.saved?.visit.status == .checkedIn)
    }

    @Test("Says the pet is booked when the check-in fails, and sends only the check-in again")
    func half() async {
        let b = await Booking.maxIsHere()
        b.salon.fail(.apply, with: .offline)
        await b.model.send()
        let entry = b.model.entry(F.max.id)
        #expect(entry?.saved?.visit.status == .scheduled)
        #expect(entry?.trouble == .offline)
        #expect(!b.model.isDone)
        b.salon.succeed(.apply)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.booking.bookings.count == 1)
    }

    @Test("Accepts that someone else checked the pet in first")
    func overtaken() async throws {
        let b = await Booking.maxIsHere()
        b.salon.fail(.apply, with: .offline)
        await b.model.send()
        b.salon.fail(.apply, with: .moved(StatusConflict(status: .checkedIn, byName: nil, at: nil)))
        let visitId = try #require(b.model.entry(F.max.id)?.visitId)
        b.booking.setStatus(visitId, .checkedIn)
        await b.model.send()
        #expect(b.model.isDone)
        #expect(b.model.entry(F.max.id)?.wasSavedBefore == false)
    }
}

@Suite("While the estimate changes")
@MainActor
struct ChangingEstimateTests {
    private typealias F = BookingFixture

    /// Max with a groom on Thursday at 13:00, ready to book.
    private func ready() async -> Booking {
        let b = await Booking(.init(customerId: "c-1", petId: "p-max"))
        await b.model.toggleService("s-1", for: "p-max")
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13)), for: "p-max")
        return b
    }

    @Test("Nothing is booked until the price and the times are those of the services chosen now")
    func waits() async {
        let b = await ready()
        #expect(b.model.canSend)
        b.booking.hold(.openTimes)
        let reading = Task { await b.model.toggleService("s-3", for: "p-max") }
        while b.model.entry("p-max")?.isReading != true { await Task.yield() }
        #expect(!b.model.canSend)
        await b.model.send()
        #expect(b.booking.bookings.isEmpty)
        b.booking.release()
        await reading.value
        // The time still holds, so it stays chosen.
        #expect(b.model.canSend)
        #expect(b.model.entry("p-max")?.choice?.dropOff == F.exact(F.thursday, 13))
        await b.model.send()
        #expect(b.booking.bookings.count == 1)
    }

    @Test("A time that no longer holds is let go of, and so is one that could not be checked", arguments: [true, false])
    func letGo(_ isTaken: Bool) async {
        let b = await ready()
        if isTaken { b.booking.take("m-1", F.exact(F.thursday, 13)) } else { b.booking.fail(.openTimes, with: .noAnswer) }
        await b.model.toggleService("s-3", for: "p-max")
        #expect(!b.model.canSend)
        #expect(b.model.entry("p-max")?.choice == nil)
    }

    @Test("One pet that is being read again holds back the whole household")
    func household() async {
        let b = await Booking()
        await b.model.choose(F.rivera)
        for pet in [F.max, F.coco] {
            await b.model.toggle(pet)
            await b.model.toggleService("s-1", for: pet.id)
        }
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13)), for: F.max.id)
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact(F.thursday, 13)), for: F.coco.id)
        #expect(b.model.canSend)
        b.booking.hold(.openTimes)
        let reading = Task { await b.model.toggleService("s-3", for: F.coco.id) }
        while b.model.entry(F.coco.id)?.isReading != true { await Task.yield() }
        #expect(!b.model.canSend)
        b.booking.release()
        await reading.value
    }
}

@Suite("How long it takes")
struct DurationTests {
    @Test("To the nearest five minutes, and past an hour to the nearest quarter of one", arguments: [
        (30, 0, 30), (44, 0, 45), (60, 1, 0), (90, 1, 30), (100, 1, 45), (120, 2, 0), (150, 2, 30),
    ])
    func words(minutes: Int, hours: Int, rest: Int) {
        let whole = String(localized: "\(hours) hours")
        let expected = hours == 0
            ? String(localized: "About \(rest) minutes")
            : rest == 0 ? String(localized: "About \(whole)") : String(localized: "About \(whole) \(rest) minutes")
        #expect(BookingWords.duration(minutes) == expected)
    }
}
