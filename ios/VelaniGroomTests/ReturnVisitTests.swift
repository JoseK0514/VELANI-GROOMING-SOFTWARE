import Foundation
import Testing
@testable import VelaniGroom

/// The same cases as the web's `tests/returnVisit.test.ts`.
@Suite("Return visit")
@MainActor
struct ReturnVisitTests {
    private typealias F = BookingFixture

    private static let lastOfMax = F.finished()
    private static let lastOfCoco = F.finished(
        id: "a-coco", pet: F.coco, groomer: F.sonia, services: [BookedService(id: "s-2", name: F.bath.name, fromCents: 3000, toCents: 3500)]
    )
    private static let forMax = BookingModel.Start(customerId: "c-1", petId: "p-max")
    private static let againForMax = BookingModel.Start(customerId: "c-1", petId: "p-max", again: .init())
    private static let atOne = TimeChoice(groomer: F.kiara, dropOff: F.exact(F.thursday, 13))

    private static func script(_ edit: (inout ScriptedBooking.Script) -> Void = { _ in }) -> ScriptedBooking.Script {
        F.script {
            $0.lastVisits = ["p-max": lastOfMax, "p-coco": lastOfCoco]
            edit(&$0)
        }
    }

    private func next(
        _ start: BookingModel.Start = .init(customerId: "c-1", petId: "p-max", again: .init(visitId: "a-last")),
        _ edit: (inout ScriptedBooking.Script) -> Void = { _ in }
    ) async -> Booking {
        await Booking(start, script: Self.script(edit))
    }

    private func plain(_ text: String) -> String {
        text.replacingOccurrences(of: "\\s", with: " ", options: .regularExpression)
    }

    private func words(_ b: Booking, _ petId: String) -> [String] {
        b.model.entry(petId).map { b.model.sinceLast($0).map { plain(BookingWords.sinceLast($0, language: .en)) } } ?? []
    }

    // MARK: The weeks after the last visit

    @Test("The weeks count from the last visit, and the ones that have gone by become soon", arguments: [
        ("2026-12-24", [.four, .six, .eight]),
        ("2026-11-26", [.soon, .six, .eight]),
        ("2026-11-10", [.soon, .eight]),
        ("2026-06-01", [.soon]),
    ] as [(String, [WeekChoice])])
    func weeks(last: String, choices: [WeekChoice]) {
        #expect(WeekChoice.choices(after: last, today: "2026-12-24") == choices)
    }

    @Test("Starts at how often the pet comes, and at six weeks when nobody noted it")
    func usualWeeks() {
        let all: [WeekChoice] = [.four, .six, .eight]
        #expect(WeekChoice.usual(among: all, weeks: nil) == .six)
        #expect(WeekChoice.usual(among: all, weeks: 3) == .four)
        #expect(WeekChoice.usual(among: all, weeks: 5) == .six)
        #expect(WeekChoice.usual(among: all, weeks: 12) == .eight)
        #expect(WeekChoice.usual(among: [.soon, .eight], weeks: 4) == .soon)
    }

    // MARK: The next visit

    @Test("Starts with the services, the groomer and the weeks, and books nothing by itself")
    func starts() async throws {
        let b = await next()
        #expect(b.model.pets.map(\.pet.name) == ["Max"])
        let entry = try #require(b.model.entry("p-max"))
        #expect(entry.services == ["s-1", "s-3"])
        #expect(b.model.isSameAsLast(entry))
        #expect(b.model.weekChoices == [.four, .six, .eight])
        #expect(b.model.weeks == .six)
        #expect(b.booking.dayQuestions == [
            DaysQuestion(locationId: "l-1", from: "2027-01-14", pets: [
                .init(petId: "p-max", serviceIds: ["s-1", "s-3"], groomerId: "m-1", near: .init(time: "09:00", isWindow: false)),
            ]),
        ])
        #expect(b.model.suitable?.days.map(\.serviceDate) == ["2027-01-14", "2027-01-15", "2027-01-16"])
        #expect(b.model.chosenDate == nil)
        #expect(!b.model.canSend)
        #expect(b.booking.bookings == [])
    }

    @Test("Sends only what the next visit needs, and nothing that belonged to the last one")
    func sends() async throws {
        let b = await next()
        await b.model.chooseDate("2027-01-15")
        #expect(b.model.canSend)
        await b.model.send()
        let sent = try #require(b.booking.bookings.first?.visit)
        #expect(sent.id != "a-last")
        #expect(sent == NewVisit(
            id: sent.id, locationId: "l-1", petId: "p-max", serviceIds: ["s-1", "s-3"], groomerId: "m-1",
            serviceDate: "2027-01-15", dropOff: F.exact("2027-01-15", 9, 30), depositCents: nil, groupId: nil
        ))
        // The confirmation reads what the server saved.
        #expect(b.model.isDone)
        #expect(b.model.entry("p-max")?.saved?.visit.dropOffFrom == F.at("2027-01-15", 9, 30))
    }

    @Test("Leaves the completed visit as it was")
    func leavesTheLast() async throws {
        let b = await next()
        let before = try await b.booking.booked("a-last", of: "b-1")
        await b.model.chooseDate("2027-01-15")
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact("2027-01-15", 13)), for: "p-max")
        await b.model.send()
        #expect(try await b.booking.booked("a-last", of: "b-1") == before)
        #expect(b.booking.changes == [])
    }

    @Test("Looks again when the weeks change, and an older answer does not count")
    func otherWeeks() async {
        let b = await next()
        b.booking.hold(.suitableDays)
        let four = Task { await b.model.chooseWeeks(.four) }
        while b.model.weeks != .four { await Task.yield() }
        #expect(b.model.isFindingDays)
        let eight = Task { await b.model.chooseWeeks(.eight) }
        while b.model.weeks != .eight { await Task.yield() }
        b.booking.release()
        await four.value
        await eight.value
        #expect(b.model.weeks == .eight)
        #expect(b.model.suitable?.from == "2027-01-28")
        #expect(!b.model.isFindingDays)
    }

    @Test("Looks from tomorrow when all of the weeks have gone by")
    func longAgo() async {
        let b = await next { $0.lastVisits = ["p-max": F.finished(day: "2026-06-04")] }
        #expect(b.model.weekChoices == [.soon])
        #expect(b.booking.dayQuestions.first?.from == F.friday)
    }

    @Test("Shows every time of the chosen date, and any other day")
    func otherTimes() async throws {
        let b = await next()
        await b.model.chooseDate("2027-01-15")
        await b.model.showTimes()
        #expect(b.booking.questions.last?.serviceDate == "2027-01-15")
        #expect(b.booking.questions.last?.serviceIds == ["s-1", "s-3"])
        // The groomer of the last visit comes first, although Max usually sees Sonia.
        let entry = try #require(b.model.entry("p-max"))
        #expect(entry.open?.groomers.map(\.groomer.id) == ["m-1", "m-2"])
        #expect(b.model.firstGroomer(of: entry)?.id == "m-1")
        #expect(b.model.firstGroomer(of: entry)?.isUsual == false)
        b.model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.exact("2027-01-15", 13)), for: "p-max")
        let second = try #require(b.model.suitable?.days[1])
        #expect(b.model.place(on: second, of: "p-max")?.dropOff == F.exact("2027-01-15", 13))

        await b.model.lookForDay()
        #expect(!b.model.suggestsDates)
        #expect(b.model.day == "2027-01-15")
        await b.model.chooseDay("2027-02-02")
        #expect(b.booking.questions.last?.serviceDate == "2027-02-02")
        await b.model.showDates()
        #expect(b.model.suggestsDates)
        #expect(b.model.chosenDate == nil)
    }

    @Test("Says when the salon stopped offering a service, and leaves it out")
    func retired() async {
        let b = await next { $0.rules.services = [F.groom, F.bath] }
        #expect(b.model.entry("p-max")?.services == ["s-1"])
        #expect(words(b, "p-max") == ["The salon no longer offers Nail trim. You can choose another service."])
    }

    @Test("Says when a service has no price for the pet's size, and leaves it out")
    func noPrice() async {
        let b = await next(.init(customerId: "c-1", petId: "p-coco", again: .init())) {
            $0.lastVisits = ["p-coco": F.finished(id: "a-coco", pet: F.coco)]
        }
        #expect(b.model.entry("p-coco")?.services == ["s-1"])
        #expect(words(b, "p-coco") == ["Nail trim has no price for a pet this size. You can choose another service."])
    }

    @Test("Takes the price of today, and says that it changed")
    func otherPrice() async throws {
        let b = await next { $0.rules.services[0].prices[.small] = PriceRange(fromCents: 5000, toCents: 5000) }
        let line = try #require(words(b, "p-max").first)
        #expect(line.hasPrefix("Full groom was $45.00"))
        #expect(line.hasSuffix("$60.00 and is now $50.00."))
        #expect(b.model.entry("p-max")?.quote?.price == PriceRange(fromCents: 6000, toCents: 6000))
    }

    @Test("Offers another groomer when the last one cannot do it, and says so", arguments: [
        (true, "Kiara Vega no longer works here. These dates are with another groomer."),
        (false, "Kiara Vega does not do all of these services. These dates are with another groomer."),
    ])
    func otherGroomer(hasLeft: Bool, words: String) async throws {
        let b = await next {
            let lessKiara = BookingGroomer(id: "m-1", name: "Kiara Vega", serviceIds: ["s-1"], shifts: F.kiaraBooks.shifts)
            $0.rules.groomers = hasLeft ? [F.soniaBooks] : [lessKiara, F.soniaBooks]
        }
        let groomer = try #require(b.model.entry("p-max").flatMap(b.model.groomerOfLast))
        #expect(BookingWords.lastGroomer(groomer) == words)
        #expect(b.booking.dayQuestions.first?.pets.first?.groomerId == nil)
        #expect(b.model.suitable?.days.first?.places.first?.groomer.id == "m-2")
    }

    @Test("Says so and looks for others when the groomer leaves the salon while the page is open")
    func groomerLeaves() async throws {
        let b = await next()
        var fewer = F.rules
        fewer.groomers = [F.soniaBooks]
        b.booking.set(fewer)
        await b.model.chooseWeeks(.eight)
        #expect(b.booking.dayQuestions.suffix(2).map { $0.pets.first?.groomerId } == ["m-1", nil])
        let groomer = try #require(b.model.entry("p-max").flatMap(b.model.groomerOfLast))
        #expect(BookingWords.lastGroomer(groomer) == "Kiara Vega no longer works here. These dates are with another groomer.")
        #expect(b.model.suitable?.days.first?.places.first?.groomer.id == "m-2")
        #expect(b.model.daysFailure == nil)
        #expect(!b.model.isFindingDays)
    }

    @Test("Says who has no time and until when it looked, and looks with any groomer")
    func noTime() async {
        let b = await next {
            $0.rules.groomers = [BookingGroomer(id: "m-1", name: "Kiara Vega", serviceIds: F.kiaraBooks.serviceIds, shifts: []), F.soniaBooks]
        }
        #expect(b.model.suitable?.days == [])
        #expect(BookingWords.noDates(b.model) == "Kiara Vega has no open time from Thursday, January 14 to Wednesday, February 10.")
        await b.model.chooseAnyGroomer(true)
        #expect(b.booking.dayQuestions.last?.pets.first?.groomerId == nil)
        #expect(b.model.suitable?.days.count == 3)
    }

    @Test("Books two pets again together on one day")
    func twoPets() async {
        let b = await next()
        await b.model.toggle(F.coco)
        #expect(b.model.entry("p-coco")?.isAgain == true)
        #expect(b.model.entry("p-coco")?.services == ["s-2"])
        #expect(b.booking.dayQuestions.last?.pets.map(\.groomerId) == ["m-1", "m-2"])
        await b.model.chooseDate("2027-01-14")
        #expect(b.model.sendTitle == "Book 2 pets")
        await b.model.send()
        let sent = b.booking.bookings.map(\.visit)
        #expect(sent.map(\.petId) == ["p-max", "p-coco"])
        #expect(sent.map(\.serviceDate) == ["2027-01-14", "2027-01-14"])
        #expect(sent.map(\.groomerId) == ["m-1", "m-2"])
        #expect(Set(sent.map(\.groupId)).count == 1)
    }

    @Test("Says that the last visit could not be read, and reads it again")
    func unread() async {
        let made = F.calendar(Self.script())
        made.booking.fail(.booked, with: .offline)
        let clock = made.clock
        let model = BookingModel(
            session: made.session, salon: Fixture.salon, start: .init(customerId: "c-1", petId: "p-max", again: .init(visitId: "a-last")),
            defaults: made.defaults, now: { clock.now }
        )
        await model.load()
        #expect(model.entry("p-max")?.readFailure == .offline)
        made.booking.succeed(.booked)
        await model.readTimes("p-max")
        #expect(model.entry("p-max")?.isAgain == true)
        #expect(model.entry("p-max")?.services == ["s-1", "s-3"])
    }

    @Test("Says why no date could be read, with the services as they are offered now")
    func daysRefused() async {
        let b = await next()
        b.booking.fail(.suitableDays, with: .booking(.serviceRetired))
        await b.model.chooseWeeks(.four)
        #expect(b.model.daysFailure == .booking(.serviceRetired))
        b.booking.succeed(.suitableDays)
        var fewer = F.rules
        fewer.services = [F.groom, F.bath]
        b.booking.set(fewer)
        await b.model.tryDaysAgain()
        #expect(b.model.entry("p-max")?.services == ["s-1"])
        #expect(b.model.suitable?.days.count == 3)
    }

    // MARK: Same as last time, in a new appointment

    @Test("Is offered for a pet with a completed visit, and changes nothing until it is pressed")
    func offered() async {
        let b = await Booking(script: Self.script())
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        #expect(b.model.entry("p-max")?.services == [])
        #expect(b.model.entry("p-max")?.last?.serviceDate == "2026-12-03")
        #expect(b.booking.dayQuestions == [])
        await b.model.toggleAgain("p-max")
        #expect(b.model.entry("p-max")?.services == ["s-1", "s-3"])
        #expect(b.model.suggestsDates)
        // Let go of again, the services stay and the day comes back.
        await b.model.toggleAgain("p-max")
        #expect(b.model.entry("p-max")?.services == ["s-1", "s-3"])
        #expect(!b.model.suggestsDates)
        #expect(b.model.day == F.thursday)
    }

    @Test("Does without when the last visit cannot be read")
    func lastUnread() async {
        let b = await Booking(script: Self.script())
        b.booking.fail(.lastVisit, with: .offline)
        await b.model.choose(F.ortiz)
        #expect(b.model.entry("p-nala")?.last == nil)
        #expect(b.model.entry("p-nala")?.readFailure == nil)
        #expect(b.model.services(for: "p-nala").count == 3)
    }

    @Test("Keeps the day that was chosen for another pet")
    func keepsTheDay() async {
        let b = await Booking(script: Self.script { $0.lastVisits["p-max"] = nil })
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggleService("s-1", for: "p-max")
        b.model.chooseTime(Self.atOne, for: "p-max")
        await b.model.toggle(F.coco)
        await b.model.toggleAgain("p-coco")
        #expect(!b.model.suggestsDates)
        #expect(b.model.entry("p-max")?.choice == Self.atOne)
        #expect(b.model.entry("p-coco")?.open != nil)
    }

    @Test("Only fills in the services of a pet that is already here")
    func walkIn() async {
        let b = await Booking(.init(purpose: .walkIn), script: Self.script())
        await b.model.choose(F.rivera)
        await b.model.toggle(F.max)
        await b.model.toggleAgain("p-max")
        #expect(b.model.entry("p-max")?.services == ["s-1", "s-3"])
        #expect(b.booking.dayQuestions == [])
        #expect(b.model.day == F.thursday)
    }

    // MARK: The services of a next visit

    @Test("Its services are let go of all at once, and the page goes on with its dates")
    func letGoOfServices() async {
        let b = await next()
        await b.model.chooseDate("2027-01-15")
        await b.model.toggleAgain("p-max")
        let entry = b.model.entry("p-max")
        #expect(entry?.services == [])
        #expect(entry?.isAgain == true)
        #expect(entry?.choice == nil)
        #expect(b.model.suggestsDates)
        #expect(b.model.weeks == .six)
        #expect(b.model.suitable == nil)
        #expect(!b.model.canSend)
        await b.model.toggleAgain("p-max")
        #expect(b.model.entry("p-max")?.services == ["s-1", "s-3"])
        #expect(b.model.suitable?.days.count == 3)
        #expect(b.booking.bookings.isEmpty)
    }

    @Test("Its services change the other times of the day that is chosen, and not the date")
    func servicesAndTimes() async {
        let b = await next()
        await b.model.chooseDate("2027-01-15")
        await b.model.showTimes()
        await b.model.toggleService("s-3", for: "p-max")
        #expect(b.model.chosenDate == "2027-01-15")
        #expect(b.model.showsTimes)
        #expect(b.booking.questions.last?.serviceDate == "2027-01-15")
        #expect(b.booking.questions.last?.serviceIds == ["s-1"])
    }

    // MARK: A booking that was left

    private func maxAtOne(_ day: String = F.thursday) async -> Booking {
        let b = await Booking(Self.forMax)
        await b.model.toggleService("s-1", for: "p-max")
        await b.model.chooseDay(day)
        b.model.chooseTime(TimeChoice(groomer: F.kiara, dropOff: F.exact(day, 13)), for: "p-max")
        return b
    }

    @Test("Is offered again and not used silently")
    func kept() async throws {
        let b = await maxAtOne(F.friday)
        let model = await b.reopened(Self.forMax)
        let entry = try #require(model.entry("p-max"))
        #expect(entry.services == [])
        #expect(entry.choice == nil)
        let notice = try #require(BookingWords.kept(entry, in: model))
        #expect(plain(notice.spoken) == "You left an appointment for Max unfinished. Friday, December 25, 1:00 PM with Kiara Vega")
        await model.useKept("p-max")
        #expect(model.day == F.friday)
        #expect(model.entry("p-max")?.services == ["s-1"])
        #expect(model.entry("p-max")?.kept == nil)
        #expect(model.entry("p-max")?.choice == TimeChoice(groomer: F.kiara, dropOff: F.exact(F.friday, 13)))
        await model.send()
        #expect(model.isDone)
        // Once it is booked there is nothing to go on with.
        #expect(await b.reopened(Self.forMax).entry("p-max")?.kept == nil)
    }

    @Test("Is what was chosen last: another day, without the time of the day before")
    func keptDay() async throws {
        let b = await maxAtOne(F.friday)
        await b.model.chooseDay(F.thursday)
        let model = await b.reopened(Self.forMax)
        let entry = try #require(model.entry("p-max"))
        #expect(plain(try #require(BookingWords.kept(entry, in: model)).spoken) == "You left an appointment for Max unfinished. Thursday, December 24")
        await model.useKept("p-max")
        #expect(model.day == F.thursday)
        #expect(model.entry("p-max")?.services == ["s-1"])
        #expect(model.entry("p-max")?.choice == nil)
    }

    @Test("Is what was chosen last: other services, with the time only when it still holds", arguments: [true, false])
    func keptServices(_ holds: Bool) async throws {
        let b = await maxAtOne(F.friday)
        if !holds { b.booking.take("m-1", F.exact(F.friday, 13)) }
        await b.model.toggleService("s-3", for: "p-max")
        let model = await b.reopened(Self.forMax)
        let kept = try #require(model.entry("p-max")?.kept)
        #expect(kept.services == ["s-1", "s-3"])
        #expect(kept.day == F.friday)
        #expect((kept.time != nil) == holds)
        await model.useKept("p-max")
        #expect(model.day == F.friday)
        #expect((model.entry("p-max")?.choice != nil) == holds)
    }

    @Test("Does not keep the earlier time when it was closed before the server answered")
    func keptWhileReading() async throws {
        let b = await maxAtOne(F.friday)
        b.booking.hold(.openTimes)
        let reading = Task { await b.model.toggleService("s-3", for: "p-max") }
        while b.model.entry("p-max")?.isReading != true { await Task.yield() }
        let kept = try #require(await b.reopened(Self.forMax).entry("p-max")?.kept)
        #expect(kept.services == ["s-1", "s-3"])
        #expect(kept.day == F.friday)
        #expect(kept.time == nil)
        b.booking.release()
        await reading.value
    }

    @Test("Is gone when every service was let go of")
    func keptNothing() async {
        let b = await maxAtOne(F.friday)
        await b.model.toggleService("s-1", for: "p-max")
        #expect(await b.reopened(Self.forMax).entry("p-max")?.kept == nil)
    }

    @Test("Goes on with a next visit and its weeks")
    func keptWeeks() async {
        let b = await next(Self.againForMax)
        await b.model.chooseWeeks(.eight)
        let model = await b.reopened(Self.againForMax)
        #expect(model.weeks == .six)
        await model.useKept("p-max")
        #expect(model.weeks == .eight)
        #expect(model.suitable?.from == "2027-01-28")
    }

    @Test("Says when its time is no longer open")
    func keptTaken() async throws {
        let b = await maxAtOne()
        b.booking.take("m-1", F.exact(F.thursday, 13))
        let model = await b.reopened(Self.forMax)
        await model.useKept("p-max")
        #expect(model.entry("p-max")?.choice == nil)
        #expect(model.entry("p-max")?.notice?.detail == "That time just filled. Choose another time.")
    }

    @Test("Says that a try with a lost answer was saved, and a new booking is a new one")
    func wasBooked() async throws {
        let b = await maxAtOne()
        b.booking.loseAnswers(1)
        await b.model.send()
        #expect(b.model.entry("p-max")?.notice?.head == "Not sure Max is booked.")
        let entry = try #require(await b.reopened(Self.forMax).entry("p-max"))
        #expect(entry.bookedBefore?.dropOffFrom == F.at(F.thursday, 13))
        #expect(entry.kept == nil)
        #expect(entry.visitId != b.model.entry("p-max")?.visitId)
    }

    @Test("Can never book twice when nobody can say what became of the first try")
    func neverTwice() async throws {
        let b = await maxAtOne()
        b.booking.loseAnswers(1)
        await b.model.send()
        b.booking.fail(.booked, with: .noAnswer)
        let model = await b.reopened(Self.forMax)
        #expect(model.entry("p-max")?.visitId == b.model.entry("p-max")?.visitId)
        b.booking.succeed(.booked)
        // The person does not take up the old one, and chooses another time.
        await model.toggleService("s-1", for: "p-max")
        model.chooseTime(TimeChoice(groomer: F.sonia, dropOff: F.window(F.thursday)), for: "p-max")
        await model.send()
        #expect(model.entry("p-max")?.wasSavedBefore == true)
        #expect(model.entry("p-max")?.saved?.visit.dropOffFrom == F.at(F.thursday, 13))
        #expect(try await b.booking.visits(from: F.thursday, to: F.thursday, at: "l-1", of: "b-1").filter { $0.visit.petId == "p-max" }.count == 1)
    }

    @Test("Keeps one that was sent, however many were left after it")
    func sentStays() {
        let drafts = BookingDrafts(defaults: Fixture.defaults(), businessId: "b-1", memberId: "m-1", now: { F.at(F.thursday, 9) })
        drafts.keep("p-sent", BookingDraft(visitId: "v-sent", isSent: true, services: []))
        for count in 0..<30 { drafts.keep("p-\(count)", BookingDraft(visitId: "v-\(count)", services: [])) }
        #expect(drafts.read("p-sent")?.visitId == "v-sent")
        #expect(drafts.read("p-9") == nil)
        #expect(drafts.read("p-29")?.visitId == "v-29")
    }

    @Test("Belongs to one person at one salon, lasts a week and names nobody")
    func drafts() throws {
        let defaults = Fixture.defaults()
        let clock = TestClock(F.at(F.thursday, 9))
        func drafts(_ business: String = "b-1", _ member: String = "m-1") -> BookingDrafts {
            BookingDrafts(defaults: defaults, businessId: business, memberId: member, now: { clock.now })
        }
        drafts().keep("p-max", BookingDraft(
            visitId: "v-1", services: ["s-1"], time: .init(locationId: "l-1", serviceDate: F.friday, groomerId: "m-1", dropOff: F.window(F.friday))
        ))
        let written = String(decoding: try #require(defaults.data(forKey: "bookingDrafts.b-1.m-1")), as: UTF8.self)
        #expect(!["Max", "Rivera", "Kiara"].contains { written.contains($0) })
        #expect(drafts().read("p-max")?.time?.dropOff == F.window(F.friday))
        #expect(drafts("b-1", "m-2").read("p-max") == nil)
        #expect(drafts("b-2", "m-1").read("p-max") == nil)
        clock.now = F.at("2027-01-01", 9)
        #expect(drafts().read("p-max") == nil)
        defaults.set(Data("{ not a draft".utf8), forKey: "bookingDrafts.b-1.m-1")
        #expect(drafts().read("p-max") == nil)
    }
}
