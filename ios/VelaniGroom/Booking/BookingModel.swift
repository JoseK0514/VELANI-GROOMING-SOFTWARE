import Foundation
import Observation

/// A groomer and a time with them.
struct TimeChoice: Equatable, Sendable {
    var groomer: PersonRef
    var dropOff: DropOff
    /// Chosen for a pet at the counter that comes back later today, when nobody could take it at once.
    var isLater = false
}

/// One pet of the booking: its own services, price, time and visit.
struct PetBooking: Equatable, Identifiable, Sendable {
    let pet: HouseholdPet
    /// Fixed from the start, so this pet can never be booked twice however often the booking is sent.
    fileprivate(set) var visitId: String
    var file: PetFile?
    /// The last completed visit, for a next one like it.
    var last: BookedVisit?
    /// It starts from the last visit, and looks for dates after it instead of times on one day.
    var isAgain = false
    /// Left unfinished before on this device. It is offered, and used only when the person says so.
    var kept: BookingDraft?
    /// A try from before that nobody saw an answer to. The server had saved it.
    var bookedBefore: DayVisit?
    /// A try was sent, and the server has not said what became of it. It stays
    /// so whatever the person changes, and `visitId` stays the one that was sent.
    var mayBeSaved = false
    var services: [String] = []
    /// What the server says the services cost and how long they take.
    var quote: SuitableDays.Quote?
    var open: OpenTimes?
    var isReading = true
    /// Why its times could not be read.
    var readFailure: APIFailure?
    var choice: TimeChoice?
    /// It was sent for a pet that is here, so it is checked in once it is booked.
    var isHere = false
    /// The visit as the server saved it.
    var saved: VisitDetail?
    /// The first try had been saved although its answer was lost, so what was chosen after it does not count.
    var wasSavedBefore = false
    /// Why it was not booked, or booked and not checked in.
    var trouble: APIFailure?

    var id: String { pet.id }

    /// What is still true after the person changed something: nobody knows whether the try before was saved.
    var stillUnsure: APIFailure? { mayBeSaved ? trouble : nil }
}

extension VisitStatus {
    /// A visit that was cancelled, or that nobody came to, is over. One the pet came to counts, also once it has left.
    var isBooking: Bool { self != .cancelled && self != .noShow }
}

extension OpenTimes {
    /// The groomer the pet usually sees, then those with a time, then those who are full. The server's order otherwise.
    func usualFirst(_ usualId: String?) -> OpenTimes {
        func rank(_ entry: GroomerTimes) -> Int {
            entry.groomer.id == usualId ? 0 : entry.times.isEmpty ? 2 : 1
        }
        var sorted = self
        sorted.groomers = groomers.enumerated()
            .sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }
            .map(\.element)
        return sorted
    }

    func contains(_ choice: TimeChoice) -> Bool {
        groomers.contains { entry in
            entry.groomer.id == choice.groomer.id && entry.times.contains { $0.dropOff.isSameTime(as: choice.dropOff) }
        }
    }
}

/// One booking: a household, one or more of its pets, a day, and for each pet
/// its services and a time.
///
/// The times and the prices are the server's. Each pet becomes a visit of its
/// own, sent one after another. A pet the server saved is never sent again; a
/// pet it refused stays on screen with the reason, and gets another time.
@MainActor
@Observable
final class BookingModel {
    /// A booking for later, or one for a pet that is standing at the counter.
    enum Purpose: Equatable, Sendable { case appointment, walkIn }

    /// What the household owes from earlier visits, as far as this person may know and the server has said.
    enum Balance: Equatable, Sendable { case hidden, checking, clear, owed, unread }

    /// The visit a next one starts from.
    struct Again {
        /// The latest one there is, when left out.
        var visitId: String?
    }

    enum Work: Equatable, Sendable {
        case booking(pet: String)
        case checkingIn(pet: String)
    }

    /// What the booking begins with.
    struct Start {
        var purpose: Purpose = .appointment
        /// The location the screen behind shows. The salon's first one otherwise.
        var locationId: String?
        /// The household to book for, when the person comes from its page.
        var customerId: String?
        var petId: String?
        /// Starts from the pet's last visit.
        var again: Again?
        /// The day to start on.
        var day: String?
    }

    private(set) var purpose: Purpose
    let salon: Membership
    private(set) var rules: BookingRules?
    private(set) var location: BookingLocation?
    /// Why the salon's rules, or the household the booking starts with, could not be read.
    private(set) var failure: APIFailure?
    private(set) var isLoading = false

    /// What the person typed. The field writes it at once, and `find` looks it up.
    var search = ""
    private(set) var households: [Household]?
    private(set) var hasMore = false
    private(set) var isSearching = false
    private(set) var searchFailure: APIFailure?

    private(set) var household: Household?
    private(set) var pets: [PetBooking] = []
    private(set) var day: String?
    private(set) var working: Work?
    /// Front desk needs a deposit to book this household. An owner does not.
    private(set) var needsDeposit = false
    private(set) var depositCents = 0

    /// The dates after the last visit that have room.
    private(set) var suitable: SuitableDays?
    private(set) var isFindingDays = false
    private(set) var daysFailure: APIFailure?
    /// The person looks for a day themselves, instead of taking one of those dates.
    private(set) var choosesDate = false
    /// Every time of the chosen date shows under it.
    private(set) var showsTimes = false
    /// The dates are for any groomer, and not only the one of the last visit.
    private(set) var anyGroomer = false
    private var pickedWeeks: WeekChoice?
    private var isReadingBalance = false
    private var balanceFailure: APIFailure?
    /// Just added, so there is no earlier visit to owe for.
    private var isNewHousehold = false

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let now: () -> Date
    /// How long to wait after a letter before searching.
    @ObservationIgnored private let pause: @Sendable () async -> Void
    /// Tells the screens behind that the server saved a visit.
    @ObservationIgnored private let onSaved: (DayVisit) -> Void
    @ObservationIgnored private let groupId = UUID().uuidString.lowercased()
    /// The first pet to tick, when the booking starts from one.
    @ObservationIgnored private var firstPetId: String?
    @ObservationIgnored private let firstCustomerId: String?
    @ObservationIgnored private let firstLocationId: String?
    @ObservationIgnored private let startsFrom: (again: Again, petId: String?)?
    @ObservationIgnored private let drafts: BookingDrafts
    @ObservationIgnored private var dayQuestions = 0
    @ObservationIgnored private var balanceQuestions = 0
    @ObservationIgnored private var searches = 0
    @ObservationIgnored private var questions: [String: Int] = [:]
    /// Tries whose answer was lost, by pet, kept to send again as they were.
    @ObservationIgnored private var unsent: [String: (visit: NewVisit, attempt: Attempt)] = [:]
    /// Pets that may be booked although no answer came. They stay in the booking until the server says.
    private var inDoubt: Set<String> = []
    @ObservationIgnored private var checkIns: [String: Attempt] = [:]
    /// The read of what the household owes. A test waits for it.
    @ObservationIgnored private(set) var readingUnpaid: Task<Void, Never>?

    /// How soon a walk-in has to be able to start.
    private static let soon: TimeInterval = 30 * 60
    /// How many later times to offer when nobody is free.
    private static let laterTimes = 5

    init(
        session: Session,
        salon: Membership,
        start: Start = Start(),
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = Date.init,
        pause: @escaping @Sendable () async -> Void = { try? await Task.sleep(for: .milliseconds(250)) },
        onSaved: @escaping (DayVisit) -> Void = { _ in }
    ) {
        self.session = session
        self.salon = salon
        self.purpose = start.purpose
        self.firstCustomerId = start.customerId
        self.firstPetId = start.petId
        self.firstLocationId = start.locationId
        self.startsFrom = start.again.map { ($0, start.petId) }
        self.drafts = BookingDrafts(defaults: defaults, businessId: salon.businessId, memberId: salon.memberId, now: now)
        self.day = start.day
        self.now = now
        self.pause = pause
        self.onSaved = onSaved
    }

    // MARK: The salon and the household

    func load() async {
        guard !isLoading else { return }
        isLoading = true
        failure = nil
        defer { isLoading = false }
        let booking = session.desk.booking
        do {
            let found = try await booking.rules(of: salon.businessId)
            rules = found
            let wanted = location?.id ?? firstLocationId
            location = found.locations.first { $0.id == wanted } ?? found.locations.first
            guard location != nil else {
                failure = .notFound
                return
            }
            let today = today
            if purpose == .walkIn || (day ?? "") < today { day = today }
            guard gaps.isEmpty, household == nil else { return }
            if let firstCustomerId {
                await choose(try await booking.household(firstCustomerId, of: salon.businessId))
            } else {
                // The person may have typed while the rules were read.
                await find(search)
            }
        } catch {
            failure = noted(error)
        }
    }

    func chooseLocation(_ id: String) async {
        guard let other = rules?.locations.first(where: { $0.id == id }), other.id != location?.id, canLeaveHousehold else { return }
        location = other
        unsent = [:]
        for entry in pets {
            edit(entry.id) {
                $0.choice = nil
                $0.open = nil
                $0.trouble = nil
            }
        }
        await readAgain()
    }

    /// Takes a household the server just saved. The list that was read before is out of date.
    func chooseNew(_ household: Household) async {
        households = nil
        var household = household
        household.unpaid = []
        await choose(household, isNew: true)
    }

    /// Adds a pet the server just saved to this household, and to the booking. What was chosen for the others stays.
    func addNew(_ pet: HouseholdPet) async {
        guard household != nil, household?.pets.contains(where: { $0.id == pet.id }) == false else { return }
        household?.pets.append(pet)
        households = nil
        await toggle(pet)
    }

    /// Searches households by name, phone, email or pet. Nothing typed lists them by name.
    func find(_ text: String) async {
        search = text
        searches += 1
        let mine = searches
        isSearching = true
        if !text.isEmpty { await pause() }
        guard mine == searches else { return }
        do {
            let page = try await session.desk.booking.households(matching: text, of: salon.businessId)
            guard mine == searches else { return }
            households = page.households
            hasMore = page.hasMore
            searchFailure = nil
        } catch {
            guard mine == searches else { return }
            searchFailure = noted(error)
        }
        isSearching = false
    }

    /// Takes a household. Its only pet, or the one the booking started from, is chosen with it.
    func choose(_ chosen: Household, isNew: Bool = false) async {
        household = chosen
        pets = []
        needsDeposit = false
        depositCents = 0
        isNewHousehold = isNew
        balanceQuestions += 1
        balanceFailure = nil
        isReadingBalance = false
        forgetDates()
        if chosen.unpaid == nil, let question = askForBalance() {
            readingUnpaid = Task { await readBalance(question) }
        }
        let active = bookable
        let first = active.first { $0.id == firstPetId } ?? (active.count == 1 ? active.first : nil)
        firstPetId = nil
        if let first { await toggle(first) }
    }

    /// Reads what the household owes from earlier visits. Booking never waits for it, and goes on without it.
    func readUnpaid(again: Bool = false) async {
        guard let question = askForBalance() else { return }
        if again { balanceFailure = nil }
        await readBalance(question)
    }

    private func askForBalance() -> (id: String, number: Int)? {
        guard salon.isOffice, !isNewHousehold, let id = household?.id else { return nil }
        balanceQuestions += 1
        isReadingBalance = true
        return (id, balanceQuestions)
    }

    /// An answer that comes after another household was chosen counts for nothing.
    private func readBalance(_ question: (id: String, number: Int)) async {
        do {
            let found = try await session.desk.booking.household(question.id, of: salon.businessId)
            guard question.number == balanceQuestions, household != nil else { return }
            household?.unpaid = found.unpaid
            balanceFailure = nil
        } catch {
            let failure = noted(error)
            guard question.number == balanceQuestions, household != nil else { return }
            balanceFailure = failure
        }
        isReadingBalance = false
    }

    var balance: Balance {
        guard let household, !isNewHousehold, salon.isOffice else { return .hidden }
        if balanceFailure != nil { return .unread }
        guard let unpaid = household.unpaid else { return isReadingBalance ? .checking : .hidden }
        return unpaid.isEmpty ? .clear : .owed
    }

    /// Goes back to the list of households. Not once a pet of this one is booked.
    func leaveHousehold() async {
        guard canLeaveHousehold else { return }
        household = nil
        pets = []
        balanceQuestions += 1
        forgetDates()
        if households == nil { await find(search) }
    }

    var canLeaveHousehold: Bool {
        working == nil && inDoubt.isEmpty && pets.allSatisfy { $0.saved == nil }
    }

    /// False for a pet that is booked, or may be.
    func canDrop(_ petId: String) -> Bool {
        working == nil && !inDoubt.contains(petId) && entry(petId)?.saved == nil
    }

    /// The household's pets that can be booked: not the archived ones, nor those that died.
    var bookable: [HouseholdPet] { household?.pets.filter(\.isActive) ?? [] }

    // MARK: What each pet comes for

    func toggle(_ pet: HouseholdPet) async {
        guard working == nil else { return }
        if entry(pet.id) != nil {
            guard canDrop(pet.id), let known = entry(pet.id) else { return }
            pets.removeAll { $0.id == pet.id }
            // One that was offered again and not taken stays for another time, and so does one that may be saved.
            if known.file != nil, known.kept == nil, drafts.read(pet.id)?.isSent != true { drafts.forget(pet.id) }
            if suggestsDates { await readDays() }
            return
        }
        pets.append(PetBooking(pet: pet, visitId: UUID().uuidString.lowercased()))
        await readFile(pet.id)
    }

    private func readFile(_ petId: String) async {
        let (booking, businessId) = (session.desk.booking, salon.businessId)
        let draft = drafts.read(petId)
        async let reading = Self.outcome { () async throws(APIFailure) in try await booking.petFile(petId, of: businessId) }
        async let latest = readLast(petId)
        async let sent = readSent(draft)
        let (fileRead, lastRead, before) = await (reading, latest, sent)
        do {
            let (file, last) = (try fileRead.get(), try lastRead.get())
            guard let known = entry(petId) else { return }
            let stands = before?.status.isBooking == true
            // A booking left unfinished keeps its visit, so it can never become two. One that was called off leaves only what was chosen.
            var left = stands ? nil : draft
            if before != nil {
                left?.visitId = known.visitId
                left?.isSent = false
                drafts.forget(petId)
                if let left, purpose == .appointment { drafts.keep(petId, left) }
            }
            edit(petId) {
                $0.file = file
                $0.last = last
                $0.bookedBefore = stands ? before : nil
                if let left {
                    $0.visitId = left.visitId
                    $0.mayBeSaved = left.isSent
                    $0.kept = purpose == .appointment ? left : nil
                }
                $0.isReading = false
                $0.readFailure = nil
            }
            if startsAgain, last != nil { return await bookAgain(petId) }
            // With one main service there is nothing to choose.
            let main = services(for: petId).filter { !$0.service.isAddOn }
            if main.count == 1, entry(petId)?.services.isEmpty == true {
                await toggleService(main[0].service.id, for: petId)
            } else if suggestsDates {
                await readDays()
            }
        } catch {
            let failure = noted(error)
            edit(petId) {
                $0.isReading = false
                $0.readFailure = failure
            }
        }
    }

    /// Lets questions travel together and still say why one of them failed.
    private static func outcome<Value: Sendable>(_ ask: @Sendable () async throws(APIFailure) -> Value) async -> Result<Value, APIFailure> {
        do { return .success(try await ask()) } catch { return .failure(error) }
    }

    /// The visit to start from. Only a booking that was opened for that says so when it cannot be read.
    private func readLast(_ petId: String) async -> Result<BookedVisit?, APIFailure> {
        let booking = session.desk.booking
        do {
            if let startsFrom, startsFrom.petId == petId, let visitId = startsFrom.again.visitId {
                return .success(try await booking.booked(visitId, of: salon.businessId))
            }
            return .success(try await booking.lastVisit(petId, of: salon.businessId))
        } catch {
            if startsAgain { return .failure(error) }
            _ = noted(error)
            return .success(nil)
        }
    }

    /// The visit of a try nobody saw an answer to, as it stands now, when the server has it.
    private func readSent(_ draft: BookingDraft?) async -> DayVisit? {
        guard let draft, draft.isSent else { return nil }
        do {
            let visit = try await session.desk.booking.booked(draft.visitId, of: salon.businessId).detail.visit
            onSaved(visit)
            return visit
        } catch {
            _ = noted(error)
            return nil
        }
    }

    struct Offer: Equatable, Identifiable {
        let service: BookableService
        let price: PriceRange
        var id: String { service.id }
    }

    /// The services this pet can have, each with the salon's price for it. One without a price cannot be booked.
    func services(for petId: String) -> [Offer] {
        guard let entry = entry(petId), let file = entry.file else { return [] }
        return (rules?.services ?? []).compactMap { service in
            service.price(for: entry.pet.size, file: file).map { Offer(service: service, price: $0) }
        }
    }

    func toggleService(_ serviceId: String, for petId: String) async {
        guard let entry = entry(petId), entry.saved == nil, working == nil else { return }
        unsent[petId] = nil
        edit(petId) {
            if $0.services.contains(serviceId) {
                $0.services.removeAll { $0 == serviceId }
            } else {
                $0.services.append(serviceId)
            }
            $0.trouble = $0.stillUnsure
        }
        if entry.isAgain { keep(petId, withTime: false) }
        if suggestsDates { await readDays() } else { await readTimes(petId) }
    }

    /// Books for another day instead. The client, the pets and their services stay as chosen.
    func chooseAnotherDay() async {
        guard working == nil else { return }
        purpose = .appointment
        choosesDate = true
        let days = (1...7).map { BookingDates.adding(days: $0, to: today) }
        await chooseDay(days.first { !isClosed($0) } ?? days[6])
    }

    /// The day for every pet that is not booked yet.
    func chooseDay(_ other: String) async {
        guard other != day, other >= today, working == nil else { return }
        day = other
        let waiting = pets.filter { $0.saved == nil }.map(\.id)
        for petId in waiting {
            unsent[petId] = nil
            edit(petId) {
                $0.choice = nil
                $0.trouble = $0.stillUnsure
            }
        }
        await readTimes(of: waiting)
    }

    func chooseTime(_ choice: TimeChoice, for petId: String) {
        guard working == nil, entry(petId)?.saved == nil else { return }
        unsent[petId] = nil
        edit(petId) {
            $0.choice = choice
            $0.trouble = $0.stillUnsure
        }
        keep(petId)
    }

    func setDeposit(_ cents: Int) {
        depositCents = max(0, cents)
        for entry in pets { unsent[entry.id] = nil }
    }

    private func readTimes(of petIds: [String]) async {
        await withTaskGroup(of: Void.self) { group in
            for petId in petIds {
                group.addTask { await self.readTimes(petId) }
            }
        }
    }

    /// Reads what the server offers for this pet, its services and the day.
    func readTimes(_ petId: String) async {
        guard let entry = entry(petId), let location, let day else { return }
        guard entry.file != nil else { return await readFile(petId) }
        let mine = (questions[petId] ?? 0) + 1
        questions[petId] = mine
        if entry.services.isEmpty {
            edit(petId) {
                $0.open = nil
                $0.choice = nil
                $0.isReading = false
                $0.readFailure = nil
            }
            return keepUp(petId)
        }
        edit(petId) {
            $0.isReading = true
            $0.readFailure = nil
        }
        // Until the server answers, nobody knows whether the time still holds.
        keepUp(petId, withTime: false)
        do {
            let question = TimesQuestion(locationId: location.id, serviceDate: day, petId: petId, serviceIds: entry.services)
            let open = try await session.desk.booking.openTimes(question, of: salon.businessId).usualFirst(firstGroomer(of: entry)?.id)
            guard questions[petId] == mine else { return }
            let chosen = self.entry(petId)?.choice
            let isStillOpen = chosen.map { open.contains($0) } ?? false
            let atOnce = purpose == .walkIn ? now(with: chosen?.groomer.id, in: open) ?? hereNow(open).first : nil
            let kept = atOnce ?? (isStillOpen ? chosen : nil)
            edit(petId) {
                $0.open = open
                $0.quote = .init(petId: petId, price: open.price, minutes: open.minutes)
                $0.isReading = false
                $0.choice = kept
            }
            keepUp(petId)
        } catch {
            guard questions[petId] == mine else { return }
            let failure = noted(error)
            edit(petId) {
                $0.isReading = false
                $0.open = nil
                // A date the server found keeps its time. Only the other times of that day are missing.
                if !suggestsDates { $0.choice = nil }
                $0.readFailure = failure
            }
            keepUp(petId)
        }
    }

    // MARK: The next visit after the last one

    /// The booking was opened to repeat a visit.
    var startsAgain: Bool { startsFrom != nil }

    private var waiting: [PetBooking] { pets.filter { $0.saved == nil } }

    /// At least one pet starts from its last visit.
    var isReturning: Bool { purpose == .appointment && waiting.contains(where: \.isAgain) }

    /// Dates that have room are offered, in place of the days of a week.
    var suggestsDates: Bool { isReturning && !choosesDate }

    /// Its services are the ones of the last visit that the salon still offers.
    func isSameAsLast(_ entry: PetBooking) -> Bool {
        guard entry.isAgain, let last = entry.last, let file = entry.file, let rules else { return false }
        return Set(rules.stillOffered(last, for: entry.pet, file: file)) == Set(entry.services)
    }

    /// What is not as it was at the last visit.
    func sinceLast(_ entry: PetBooking) -> [SinceLast] {
        guard entry.isAgain, let last = entry.last, let file = entry.file, let rules else { return [] }
        return rules.sinceLast(last, for: entry.pet, file: file)
    }

    func groomerOfLast(_ entry: PetBooking) -> LastGroomer? {
        guard entry.isAgain, let last = entry.last else { return nil }
        return rules?.groomer(of: last, for: entry.services)
    }

    /// The groomer whose times come first, and why.
    func firstGroomer(of entry: PetBooking) -> (id: String, isUsual: Bool)? {
        let usual = entry.file?.usualGroomerId
        if let last = groomerOfLast(entry), last.problem == nil { return (last.id, last.id == usual) }
        return usual.map { ($0, true) }
    }

    /// The day the weeks count from.
    var lastDay: String? { waiting.first(where: \.isAgain)?.last?.serviceDate }

    var weekChoices: [WeekChoice] { lastDay.map { WeekChoice.choices(after: $0, today: today) } ?? [] }

    var weeks: WeekChoice {
        let choices = weekChoices
        if let pickedWeeks, choices.contains(pickedWeeks) { return pickedWeeks }
        return .usual(among: choices, weeks: waiting.first(where: \.isAgain)?.file?.usualWeeks)
    }

    /// Takes the services and the groomer of the last visit, or lets go of them. The services stay as they are then.
    func toggleAgain(_ petId: String) async {
        guard let entry = entry(petId), entry.saved == nil, working == nil else { return }
        guard isSameAsLast(entry) else { return await bookAgain(petId) }
        // A next visit keeps its dates. Only the services are let go of, for others to be chosen.
        if startsAgain {
            guard !entry.services.isEmpty else { return }
            unsent[petId] = nil
            edit(petId) {
                $0.services = []
                $0.trouble = $0.stillUnsure
            }
            keep(petId, withTime: false)
        } else {
            edit(petId) { $0.isAgain = false }
        }
        await readAgain()
    }

    private func bookAgain(_ petId: String) async {
        guard let entry = entry(petId), let file = entry.file, let last = entry.last, let rules else { return }
        let others = pets.filter { $0.id != petId }
        // A day that was chosen for another pet stays the day.
        if !suggestsDates { choosesDate = others.contains { $0.saved != nil || $0.choice != nil } }
        if others.isEmpty, let place = rules.locations.first(where: { $0.id == last.locationId }) { location = place }
        unsent[petId] = nil
        edit(petId) {
            $0.isAgain = true
            $0.services = rules.stillOffered(last, for: entry.pet, file: file)
            $0.trouble = $0.stillUnsure
        }
        if suggestsDates { await readDays() } else { await readTimes(petId) }
    }

    func chooseWeeks(_ other: WeekChoice) async {
        guard working == nil, other != weeks else { return }
        pickedWeeks = other
        for entry in waiting where entry.isAgain { keep(entry.id, withTime: false) }
        await readDays()
    }

    func chooseAnyGroomer(_ any: Bool) async {
        guard working == nil, any != anyGroomer else { return }
        anyGroomer = any
        await readDays()
    }

    /// The dates with room for every pet that waits, after the last visit.
    func readDays(isSecondTry: Bool = false) async {
        dayQuestions += 1
        let mine = dayQuestions
        let waiting = waiting
        daysFailure = nil
        guard let location, let lastDay, waiting.allSatisfy({ $0.file != nil && !$0.services.isEmpty }) else {
            suitable = nil
            isFindingDays = false
            clearChoices()
            return
        }
        isFindingDays = true
        for entry in waiting { keepUp(entry.id, withTime: false) }
        let question = DaysQuestion(
            locationId: location.id,
            from: weeks.day(after: lastDay, today: today),
            pets: waiting.map { entry in
                let groomer = groomerOfLast(entry)
                return .init(
                    petId: entry.id,
                    serviceIds: entry.services,
                    groomerId: anyGroomer || groomer?.problem != nil ? nil : groomer?.id,
                    near: entry.isAgain ? entry.last?.near(in: location.timeZone) : nil
                )
            }
        )
        do {
            let found = try await session.desk.booking.suitableDays(question, of: salon.businessId)
            guard mine == dayQuestions else { return }
            suitable = found
            for quote in found.quotes { edit(quote.petId) { $0.quote = quote } }
            let chosen = self.waiting.compactMap { entry in
                entry.choice.map { SuitableDay.Place(petId: entry.id, groomer: $0.groomer, dropOff: $0.dropOff) }
            }
            if found.days.first(where: { $0.serviceDate == day })?.holds(chosen) != true { clearChoices() }
        } catch {
            guard mine == dayQuestions else { return }
            let failure = noted(error)
            if failure == .booking(.groomerGone), !isSecondTry {
                // The groomer of the last visit left a moment ago. The salon as it is now says so in words, and others have dates.
                await readRulesAgain()
                if mine == dayQuestions { await readDays(isSecondTry: true) }
                return
            }
            suitable = nil
            daysFailure = failure
            clearChoices()
        }
        isFindingDays = false
        for entry in self.waiting { keepUp(entry.id) }
        // The other times of that day are read again too, for the services as they are now.
        if showsTimes { await readAllTimes() }
    }

    /// Looks for dates again after it did not work, with the services as the salon offers them now.
    func tryDaysAgain() async {
        var wasRefused = false
        if case .booking = daysFailure { wasRefused = true }
        daysFailure = nil
        isFindingDays = true
        if wasRefused { await readRulesAgain() }
        await readDays()
    }

    /// The date that is chosen, once every pet has its time on it.
    var chosenDate: String? {
        suggestsDates && waiting.allSatisfy { $0.choice != nil } ? day : nil
    }

    /// Where a pet would be on a date: the time chosen for it, or the one the server found.
    func place(on date: SuitableDay, of petId: String) -> TimeChoice? {
        if chosenDate == date.serviceDate, let chosen = entry(petId)?.choice { return chosen }
        return date.places.first { $0.petId == petId }.map { TimeChoice(groomer: $0.groomer, dropOff: $0.dropOff) }
    }

    func chooseDate(_ serviceDate: String) async {
        guard let found = suitable?.days.first(where: { $0.serviceDate == serviceDate }) else { return }
        guard working == nil, !isFindingDays, serviceDate != chosenDate else { return }
        day = serviceDate
        for entry in waiting {
            let place = found.places.first { $0.petId == entry.id }
            unsent[entry.id] = nil
            edit(entry.id) {
                $0.open = nil
                $0.readFailure = nil
                $0.trouble = $0.stillUnsure
                $0.choice = place.map { TimeChoice(groomer: $0.groomer, dropOff: $0.dropOff) }
            }
            keep(entry.id)
        }
        if showsTimes { await readAllTimes() }
    }

    /// Opens every other time of the chosen date.
    func showTimes() async {
        guard chosenDate != nil else { return }
        showsTimes = true
        await readAllTimes()
    }

    /// Lets the person look for a day themselves, from the date they were at.
    func lookForDay() async {
        guard working == nil, let lastDay else { return }
        let from = chosenDate ?? suitable?.days.first?.serviceDate ?? weeks.day(after: lastDay, today: today)
        choosesDate = true
        day = from
        await readAllTimes()
    }

    /// Goes back to the dates the server finds.
    func showDates() async {
        guard working == nil else { return }
        choosesDate = false
        showsTimes = false
        await readDays()
    }

    private func readAllTimes() async {
        await readTimes(of: waiting.map(\.id))
    }

    private func readAgain() async {
        if suggestsDates { await readDays() } else { await readAllTimes() }
    }

    private func clearChoices() {
        showsTimes = false
        for entry in waiting {
            edit(entry.id) {
                $0.choice = nil
                $0.open = nil
            }
        }
    }

    private func forgetDates() {
        dayQuestions += 1
        suitable = nil
        isFindingDays = false
        daysFailure = nil
        choosesDate = false
        showsTimes = false
        anyGroomer = false
        pickedWeeks = nil
    }

    // MARK: A booking that was left unfinished

    /// Remembers what was chosen for a pet, in case the person leaves. For a pet at the counter only a try that was sent matters.
    private func keep(_ petId: String, withTime: Bool = true) {
        guard let entry = entry(petId), purpose == .appointment || entry.mayBeSaved else { return }
        var time: BookingDraft.Time?
        if withTime, let choice = entry.choice, let day, let location {
            time = .init(locationId: location.id, serviceDate: day, groomerId: choice.groomer.id, dropOff: choice.dropOff)
        }
        drafts.keep(petId, BookingDraft(
            visitId: entry.visitId,
            isSent: entry.mayBeSaved,
            services: entry.services,
            isAgain: entry.isAgain,
            weeks: pickedWeeks,
            // Dates that are suggested come from the weeks, so no day of the person's own goes with them.
            day: suggestsDates ? nil : day,
            time: time
        ))
        if entry.kept != nil { edit(petId) { $0.kept = nil } }
    }

    /// Brings what is kept for a pet up to what is chosen now, once something is
    /// kept. What an earlier booking left stays as it was until the person takes
    /// it or chooses anew.
    private func keepUp(_ petId: String, withTime: Bool = true) {
        guard let entry = entry(petId), entry.saved == nil, entry.kept == nil, drafts.read(petId)?.visitId == entry.visitId else { return }
        if entry.services.isEmpty && !entry.isAgain && !entry.mayBeSaved { drafts.forget(petId) } else { keep(petId, withTime: withTime) }
    }

    /// Goes on with the booking that was left, as far as the salon still offers it.
    func useKept(_ petId: String) async {
        guard let entry = entry(petId), let kept = entry.kept, let rules, working == nil else { return }
        let offered = Set(services(for: petId).map(\.id))
        pickedWeeks = kept.weeks ?? pickedWeeks
        edit(petId) {
            $0.services = kept.services.filter(offered.contains)
            $0.isAgain = kept.isAgain && entry.last != nil
            $0.kept = nil
            $0.trouble = $0.stillUnsure
        }
        // Without a time, the day alone comes back. Several pets share one, so there it stays the one on the page.
        if kept.time == nil, let day = kept.day, day >= today, pets.count == 1 {
            self.day = day
            choosesDate = true
        }
        guard
            let time = kept.time, time.serviceDate >= today,
            let groomer = rules.groomers.first(where: { $0.id == time.groomerId }),
            let place = rules.locations.first(where: { $0.id == time.locationId }),
            place.id == location?.id || pets.count == 1
        else { return await readAgain() }
        location = place
        choosesDate = true
        if day != time.serviceDate { clearChoices() }
        day = time.serviceDate
        edit(petId) { $0.choice = TimeChoice(groomer: PersonRef(id: groomer.id, name: groomer.name), dropOff: time.dropOff) }
        await readAllTimes()
        if let now = self.entry(petId), now.open != nil, now.choice == nil {
            edit(petId) { $0.trouble = .booking(.full) }
        }
    }

    // MARK: A pet that is already here

    /// The groomers who can take the pet now, the usual one first, each with the drop-off to book.
    func hereNow(_ open: OpenTimes) -> [TimeChoice] {
        open.groomers.compactMap { entry in
            dropOffNow(entry).map { TimeChoice(groomer: entry.groomer, dropOff: $0) }
        }
    }

    /// The next times that are open today, the nearest first, for a pet nobody can take now.
    func laterToday(_ open: OpenTimes) -> [TimeChoice] {
        let now = now()
        let ahead = open.groomers.flatMap { entry in
            entry.times.filter { $0.dropOff.start > now }
                .map { TimeChoice(groomer: entry.groomer, dropOff: $0.dropOff, isLater: true) }
        }
        let exact = ahead.filter { !$0.dropOff.isWindow }
        // Of two at the same time, the usual groomer stays first.
        return (exact.isEmpty ? ahead : exact).enumerated()
            .sorted { ($0.element.dropOff.start, $0.offset) < ($1.element.dropOff.start, $1.offset) }
            .prefix(Self.laterTimes)
            .map(\.element)
    }

    /// Nobody can take any of the pets now, so what is left is an appointment.
    var isForLater: Bool {
        !pets.isEmpty && pets.allSatisfy { entry in
            guard entry.saved == nil else { return false }
            return entry.choice?.isLater == true || entry.open.map { hereNow($0).isEmpty } == true
        }
    }

    /// A pet at the counter can neither stay nor come back today, so only another day is left.
    var needsAnotherDay: Bool {
        purpose == .walkIn && pets.contains { entry in
            guard entry.saved == nil, !entry.services.isEmpty else { return false }
            if isClosed(today) { return true }
            return entry.open.map { hereNow($0).isEmpty && laterToday($0).isEmpty } ?? false
        }
    }

    private func now(with groomerId: String?, in open: OpenTimes) -> TimeChoice? {
        hereNow(open).first { $0.groomer.id == groomerId }
    }

    /// This minute, when the salon takes exact times and the groomer is in and
    /// has a place in the next half hour. Otherwise the drop-off window that is
    /// open or opens that soon.
    private func dropOffNow(_ entry: GroomerTimes) -> DropOff? {
        let minute = Date(timeIntervalSince1970: (now().timeIntervalSince1970 / 60).rounded(.down) * 60)
        let startsSoon = { (dropOff: DropOff) in dropOff.start.timeIntervalSince(minute) <= Self.soon }
        let soon = entry.times.first { !$0.dropOff.isWindow && startsSoon($0.dropOff) }
        if let soon { return isIn(entry.groomer.id, at: minute) ? .exact(minute) : soon.dropOff }
        return entry.times.first { $0.dropOff.isWindow && $0.dropOff.end >= minute && startsSoon($0.dropOff) }?.dropOff
    }

    /// True while the salon is open and the groomer works.
    private func isIn(_ groomerId: String, at moment: Date) -> Bool {
        guard let location else { return false }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = location.timeZone
        let parts = calendar.dateComponents([.weekday, .hour, .minute], from: moment)
        let weekday = (parts.weekday ?? 1) - 1
        let clock = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        guard let hours = location.hours.first(where: { $0.weekday == weekday }), hours.opensAt <= clock, clock < hours.closesAt else { return false }
        let shifts = rules?.groomers.first { $0.id == groomerId }?.shifts ?? []
        return shifts.contains { $0.locationId == location.id && $0.weekday == weekday && $0.startsAt <= clock && clock < $0.endsAt }
    }

    // MARK: Sending it

    var canSend: Bool {
        guard working == nil, !(suggestsDates && isFindingDays), !pets.isEmpty, !isDone else { return false }
        if needsDeposit && depositCents == 0 { return false }
        // While its services or its day are being read again, the time and the price on the page are those of before.
        return pets.allSatisfy { $0.saved != nil || ($0.choice != nil && !$0.services.isEmpty && !$0.isReading) }
    }

    /// Every pet is booked, and checked in when it is already here.
    var isDone: Bool {
        !pets.isEmpty && pets.allSatisfy { $0.saved != nil && !awaitsCheckIn($0) }
    }

    func awaitsCheckIn(_ entry: PetBooking) -> Bool {
        entry.isHere && entry.saved?.visit.status == .scheduled
    }

    /// Books each pet that is not booked yet, and checks in one that is already here.
    func send() async {
        guard canSend else { return }
        for petId in pets.map(\.id) {
            if entry(petId)?.saved == nil {
                guard await book(petId) else { break }
            }
            if let entry = entry(petId), awaitsCheckIn(entry) {
                guard await checkIn(entry) else { break }
            }
        }
        working = nil
        guard !suggestsDates else { return }
        // The dates made way for the times of one day, and a pet that was not tried has none yet.
        await readTimes(of: waiting.filter { $0.open == nil && !$0.isReading && $0.readFailure == nil }.map(\.id))
    }

    /// - Returns: False when the pets after this one should not be tried either.
    private func book(_ petId: String) async -> Bool {
        guard let entry = entry(petId), let choice = entry.choice, let location, let day else { return true }
        working = .booking(pet: entry.pet.name)
        let wasUnsure = entry.mayBeSaved
        edit(petId) {
            $0.trouble = nil
            $0.isHere = purpose == .walkIn && !choice.isLater
            $0.mayBeSaved = true
        }
        let again = unsent[petId]
        let (visit, attempt) = again ?? (newVisit(entry, choice, at: location.id, on: day), Attempt(at: now()))
        keep(petId)
        do {
            let detail = try await session.desk.booking.book(visit, of: salon.businessId, attempt: attempt)
            // The same request again gets its first answer, so the visit may have been called off since. Only the visit itself says.
            if again != nil { return await findSaved(petId) }
            saved(petId, detail)
            return true
        } catch {
            let failure = noted(error)
            unsent[petId] = nil
            switch failure {
            case .signedOut:
                return false
            case .booking(let reason):
                notSaved(petId)
                if reason == .depositNeeded { needsDeposit = true }
                // Another time that day comes first. The dates are one press away.
                if reason.needsAnotherTime { choosesDate = true }
                edit(petId) {
                    $0.trouble = failure
                    if reason.needsAnotherTime { $0.choice = nil }
                }
                if reason == .serviceRetired || reason == .noPrice {
                    await readServicesAgain(petId)
                } else if reason.needsAnotherTime {
                    await readTimes(petId)
                }
                // A household that needs a deposit needs it for each of its pets.
                return reason != .depositNeeded
            case .invalid(let fields) where fields.contains("id"):
                return await findSaved(petId, wasSavedBefore: true)
            case .invalid, .notFound:
                edit(petId) { $0.trouble = failure }
                // This one was not saved. It says nothing about a try before it.
                if !wasUnsure { notSaved(petId) }
                return true
            case .refused, .conflict:
                edit(petId) { $0.trouble = failure }
                if !wasUnsure { notSaved(petId) }
                return false
            default:
                edit(petId) { $0.trouble = failure }
                unsent[petId] = (visit, attempt)
                // A server that is busy did not even look at it.
                if case .wait = failure, !wasUnsure { notSaved(petId) } else { inDoubt.insert(petId) }
                return false
            }
        }
    }

    private func newVisit(_ entry: PetBooking, _ choice: TimeChoice, at locationId: String, on day: String) -> NewVisit {
        let here = purpose == .walkIn && !choice.isLater ? entry.open.flatMap { now(with: choice.groomer.id, in: $0) } : nil
        return NewVisit(
            id: entry.visitId,
            locationId: locationId,
            petId: entry.id,
            serviceIds: entry.services,
            groomerId: choice.groomer.id,
            serviceDate: day,
            dropOff: here?.dropOff ?? choice.dropOff,
            depositCents: needsDeposit && depositCents > 0 ? depositCents : nil,
            groupId: pets.count > 1 ? groupId : nil
        )
    }

    /// Reads a visit the server already has, and takes it as it stands now. While
    /// it cannot be read, nobody says it is booked, and the same try can go again.
    /// - Parameter wasSavedBefore: An earlier try was saved, its answer was lost, and something else may have been chosen since.
    private func findSaved(_ petId: String, wasSavedBefore: Bool = false) async -> Bool {
        guard let entry = entry(petId) else { return true }
        let detail: VisitDetail
        do {
            detail = try await session.desk.booking.booked(entry.visitId, of: salon.businessId).detail
        } catch {
            let failure = noted(error)
            edit(petId) { $0.trouble = failure }
            if entry.saved == nil { inDoubt.insert(petId) }
            return false
        }
        guard detail.visit.status.isBooking else { return await bookAnew(petId) }
        edit(petId) { $0.wasSavedBefore = wasSavedBefore }
        saved(petId, detail)
        return true
    }

    /// The visit was called off, so the pet has none. What is chosen now becomes a visit of its own.
    private func bookAnew(_ petId: String) async -> Bool {
        unsent[petId] = nil
        inDoubt.remove(petId)
        checkIns[petId] = nil
        edit(petId) {
            $0.visitId = UUID().uuidString.lowercased()
            $0.mayBeSaved = false
            $0.saved = nil
            $0.wasSavedBefore = false
        }
        return await book(petId)
    }

    private func checkIn(_ entry: PetBooking) async -> Bool {
        working = .checkingIn(pet: entry.pet.name)
        edit(entry.id) { $0.trouble = nil }
        let again = checkIns[entry.id]
        let attempt = again ?? Attempt(at: now())
        checkIns[entry.id] = attempt
        do {
            let detail = try await session.salon.apply(.checkIn, to: entry.visitId, of: salon.businessId, attempt: attempt)
            if again == nil {
                saved(entry.id, detail)
                return true
            }
        } catch {
            let failure = noted(error)
            switch failure {
            case .moved, .conflict:
                break
            default:
                edit(entry.id) { $0.trouble = failure }
                return failure != .signedOut
            }
        }
        // Someone at the salon got to the visit first, or this is the answer to an earlier try. Where it stands now decides.
        let goesOn = await findSaved(entry.id)
        guard goesOn, let now = self.entry(entry.id), now.visitId != entry.visitId, awaitsCheckIn(now) else { return goesOn }
        return await checkIn(now)
    }

    private func saved(_ petId: String, _ detail: VisitDetail) {
        unsent[petId] = nil
        inDoubt.remove(petId)
        drafts.forget(petId)
        edit(petId) {
            $0.saved = detail
            $0.trouble = nil
            $0.mayBeSaved = false
            $0.bookedBefore = nil
        }
        onSaved(detail.visit)
    }

    /// The server said no, so nothing of the pet's was saved.
    private func notSaved(_ petId: String) {
        inDoubt.remove(petId)
        edit(petId) { $0.mayBeSaved = false }
        if purpose == .walkIn { drafts.forget(petId) } else { keep(petId) }
    }

    private func readServicesAgain(_ petId: String) async {
        await readRulesAgain()
        edit(petId) { $0.choice = nil }
        if suggestsDates { await readDays() } else { await readTimes(petId) }
    }

    /// The services as the salon offers them now. One it stopped offering leaves every pet that waits.
    private func readRulesAgain() async {
        do {
            rules = try await session.desk.booking.rules(of: salon.businessId)
        } catch {
            _ = noted(error)
        }
        for entry in waiting {
            let offered = Set(services(for: entry.id).map(\.id))
            edit(entry.id) { $0.services.removeAll { !offered.contains($0) } }
        }
    }

    // MARK: What the screen asks

    func entry(_ petId: String) -> PetBooking? { pets.first { $0.id == petId } }

    var zone: TimeZone { location?.timeZone ?? .gmt }

    var today: String { TodayModel.serviceDate(at: now(), in: zone) }

    var gaps: [BookingRules.Gap] {
        guard let rules, let location else { return [] }
        return rules.gaps(at: location)
    }

    func isClosed(_ day: String) -> Bool {
        location?.hours.allSatisfy { $0.weekday != BookingDates.weekday(of: day) } ?? false
    }

    var isClosedDay: Bool { day.map { isClosed($0) } ?? false }

    private func edit(_ petId: String, _ change: (inout PetBooking) -> Void) {
        guard let index = pets.firstIndex(where: { $0.id == petId }) else { return }
        // Changed apart and put back: a change that asks the model about its pets would otherwise read the list while it is written, and that closes the app.
        var entry = pets[index]
        change(&entry)
        pets[index] = entry
    }

    /// What went wrong. A session that ended closes the app.
    private func noted(_ failure: APIFailure) -> APIFailure {
        if failure == .signedOut { session.expire() }
        return failure
    }
}
