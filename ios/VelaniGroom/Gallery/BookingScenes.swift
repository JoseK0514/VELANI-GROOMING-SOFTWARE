#if DEBUG
import SwiftUI

/// Pictures of the calendar and booking. List each name in
/// `ios/scripts/scenes/booking.txt` too, so a build photographs it.
@MainActor
enum BookingScenes {
    private typealias S = BookingSample

    static let all = [calendars, bookings, returns, changes].reduce([:]) { $0.merging($1) { first, _ in first } }

    private static let calendars: [String: () -> AnyView] = [
        "bookingWeek": { calendar() },
        "bookingMonth": { calendar(span: .month) },
        "bookingEmptyDay": { calendar(day: "2026-12-26", script { $0.places.plannedPlaces = 0 }) },
        "bookingClosedDay": { calendar(day: "2026-12-27") },
        "bookingGroomer": {
            calendar(as: DebugScene.groomerOnly, script { $0.visits = $0.visits.filter { $0.visit.groomer?.id == S.kiara.id } })
        },
        "bookingNotSetUp": {
            calendar(script {
                $0.rules = S.emptyRules
                $0.visits = []
                $0.details = []
            })
        },
        "bookingWaiting": { calendar { $0.hold(.visits) } },
        "bookingOffline": { calendar { $0.fail(.rules, with: .offline) } },
    ]

    private static let bookings: [String: () -> AnyView] = [
        "bookingFind": { booking() },
        "bookingFindNobody": { booking { model, _ in await model.find("Zeus") } },
        "bookingPets": { booking(forRivera) { model, _ in await bothPets(model) } },
        "bookingTimes": { booking(forMax) { model, _ in await maxOnly(model) } },
        "bookingTimesWaiting": {
            booking(forMax) { model, made in
                made.booking.hold(.openTimes)
                await maxOnly(model)
            }
        },
        "bookingSending": {
            booking(forRivera) { model, made in
                await bothPets(model)
                made.booking.hold(.book)
                await model.send()
            }
        },
        "bookingOneRefused": {
            booking(forRivera) { model, made in
                await bothPets(model)
                made.booking.take(S.kiara.id, S.window(S.friday))
                await model.send()
            }
        },
        "bookingNoAnswer": {
            booking(forMax) { model, made in
                await maxOnly(model)
                made.booking.loseAnswers(1)
                await model.send()
            }
        },
        "bookingDeposit": {
            booking(forMax, as: DebugScene.sampleSalon) { model, made in
                await maxOnly(model)
                made.booking.refuse("scene-pet-max", .depositNeeded)
                await model.send()
            }
        },
        "bookingDone": {
            booking(forRivera) { model, _ in
                await bothPets(model)
                await model.send()
            }
        },

        // The same, sent from the end of a long page, as a person does it.
        "bookingDoneFromEnd": {
            booking(forRivera) { model, _ in await sentFromEnd(model) }
        },

        "bookingOwes": { booking(forMax, script { $0.households = [S.santiagoOwes] }) { model, _ in await maxOnly(model) } },
        "bookingWalkInOwes": { booking(maxIsHere, script { $0.households = [S.santiagoOwes] }) { model, _ in await maxOnly(model) } },
        "bookingWalkIn": { booking(maxIsHere) { model, _ in await maxOnly(model) } },
        "bookingWalkInHalf": {
            booking(maxIsHere) { model, made in
                await maxOnly(model)
                made.salon.fail(.apply, with: .offline)
                await model.send()
            }
        },
        "bookingWalkInDone": {
            booking(maxIsHere) { model, _ in
                await maxOnly(model)
                await model.send()
            }
        },
        "bookingLongNames": {
            booking(.init(customerId: S.longHousehold.id, petId: S.longPet.id), script {
                $0.rules = S.longRules
                $0.households = [S.longHousehold]
                $0.files = [:]
            }) { model, _ in
                await model.toggle(S.longPet2)
                for pet in [S.longPet, S.longPet2] {
                    await model.toggleService("scene-groom", for: pet.id)
                    guard let free = model.entry(pet.id)?.open?.groomers.first else { continue }
                    model.chooseTime(TimeChoice(groomer: free.groomer, dropOff: S.window(S.friday)), for: pet.id)
                }
            }
        },
    ]

    // MARK: The next visit after the last one

    private static let again = BookingModel.Start(customerId: S.santiago.id, petId: "scene-pet-max", again: .init(visitId: S.maxToday.detail.visit.id))
    private static let againForCoco = BookingModel.Start(customerId: S.rivera.id, petId: S.cocosPet.id, again: .init())

    private static let returns: [String: () -> AnyView] = [
        "bookingBalanceChecking": {
            booking { model, made in
                made.booking.hold(.household)
                await model.choose(S.santiago)
            }
        },
        "bookingBalanceUnread": {
            booking { model, made in
                made.booking.fail(.household, with: .noAnswer)
                await model.choose(S.santiago)
            }
        },
        "bookingOneLeft": {
            booking(forRivera) { model, made in
                await bothPets(model)
                made.booking.take(S.kiara.id, S.window(S.friday))
                await model.send()
                model.chooseTime(TimeChoice(groomer: S.kiara, dropOff: S.exact(S.friday, 14, 30)), for: S.canela.id)
            }
        },
        "bookingSameAsLast": { booking(forMax, script { $0.lastVisits = S.lastVisits }) },
        "bookingNextRow": { change(entry: S.maxToday, lastVisits: S.lastVisits) },
        "bookingNext": { nextVisit() },
        "bookingNextChosen": { nextVisit { model, _ in await chooseSecond(model) } },
        "bookingNextTimes": {
            nextVisit { model, _ in
                await chooseSecond(model)
                await model.showTimes()
            }
        },
        "bookingNextTwo": {
            nextVisit(againForCoco) { model, _ in
                await model.toggle(S.canela)
                await chooseSecond(model)
            }
        },
        "bookingNextChanged": {
            nextVisit(edit: {
                $0.rules = S.changedRules
                $0.lastVisits["scene-pet-max"] = S.withNails
            })
        },
        "bookingNextNoDates": {
            nextVisit(edit: { script in
                for index in script.rules.groomers.indices where script.rules.groomers[index].id == S.kiara.id {
                    script.rules.groomers[index].shifts = []
                }
            })
        },
        "bookingNextWaiting": { nextVisit(before: { $0.hold(.suitableDays) }) },
        "bookingNextOffline": { nextVisit(before: { $0.fail(.suitableDays, with: .offline) }) },
        "bookingNextUnread": { nextVisit(before: { $0.fail(.booked, with: .noAnswer) }) },
        "bookingNextSoon": { nextVisit(edit: { $0.lastVisits["scene-pet-max"]?.serviceDate = "2026-11-12" }) },
        "bookingNextAnotherDate": { nextVisit { model, _ in await model.lookForDay() } },
        "bookingNextDone": {
            nextVisit { model, _ in
                await chooseSecond(model)
                await model.send()
            }
        },
        "bookingKept": { booking(forMax, left: left()) },
        "bookingWasBooked": {
            booking(forMax, script { $0.details.append(S.savedUnseen) }, left: left(S.savedUnseen.detail.visit.id, isSent: true))
        },
    ]

    private static func nextVisit(
        _ start: BookingModel.Start = again,
        steps: @escaping @MainActor (BookingModel, Made) async -> Void = { _, _ in },
        edit: (inout ScriptedBooking.Script) -> Void = { _ in },
        before: (ScriptedBooking) -> Void = { _ in }
    ) -> AnyView {
        booking(start, script {
            $0.lastVisits = S.lastVisits
            edit(&$0)
        }, steps: steps, before: before)
    }

    private static func chooseSecond(_ model: BookingModel) async {
        guard let days = model.suitable?.days, days.count > 1 else { return }
        await model.chooseDate(days[1].serviceDate)
    }

    /// What this person left before, on this device.
    private static func left(_ visitId: String = "scene-left", isSent: Bool = false) -> BookingDraft {
        BookingDraft(
            visitId: visitId, isSent: isSent, services: ["scene-bath"],
            time: .init(locationId: SampleDay.location.id, serviceDate: S.friday, groomerId: S.kiara.id, dropOff: S.exact(S.friday, 9, 30))
        )
    }

    private static let changes: [String: () -> AnyView] = [
        "bookingVisit": { change() },
        "bookingConfirming": { change(.init(changes: .init(working: .confirm))) },
        "bookingConfirmed": { change(.init(changes: .init(saved: .confirm))) { $0.isConfirmed = true } },
        "bookingMove": { change(.init(changes: .init(choice: later), opening: .move)) },
        "bookingMoving": { change(.init(changes: .init(working: .move, choice: later), opening: .move)) },
        "bookingMoved": {
            change(.init(changes: .init(saved: .move))) {
                $0.dropOffFrom = later.dropOff.start
                $0.dropOffTo = later.dropOff.end
                $0.expectedPickupAt = S.at(S.today, 17, 30)
                $0.groomer = later.groomer
            }
        },
        "bookingChangeServices": { change(.init(opening: .services)) },
        "bookingServicesDoNotFit": {
            change(.init(changes: .init(trouble: .init(work: .services, failure: .booking(.full))), opening: .services))
        },
        "bookingChangeGroomer": { change(.init(opening: .reassign)) },
        "bookingGroomerChanged": { change(.init(changes: .init(saved: .reassign))) { $0.groomer = later.groomer } },
        "bookingCancel": { change(.init(opening: .cancel)) },
        "bookingCancelled": { change(.init(changes: .init(saved: .cancel))) { end(&$0, .cancelled) } },
        "bookingNoShow": { change(.init(opening: .noShow)) },
        "bookingNoShowSaved": { change(.init(changes: .init(saved: .noShow))) { end(&$0, .noShow) } },
        "bookingLongNamesMoved": { change(.init(changes: .init(saved: .move)), entry: S.booked(S.longVisit, petId: S.longPet.id)) },
    ]

    // MARK: A salon with a calendar

    struct Made {
        let session: Session
        let booking: ScriptedBooking
        let salon: ScriptedSalon
    }

    static func script(_ edit: (inout ScriptedBooking.Script) -> Void = { _ in }) -> ScriptedBooking.Script {
        var script = ScriptedBooking.Script(
            rules: S.rules,
            households: S.households,
            files: S.files,
            visits: S.visits,
            details: [S.booked(S.coco)],
            places: DayPlaces(holdingPlaces: 8, plannedPlaces: 4),
            dropOffs: { S.dropOffs($0) }
        )
        edit(&script)
        return script
    }

    private static func make(_ script: ScriptedBooking.Script, as salon: Membership) -> Made {
        let made = SampleDay.salon()
        var script = script
        script.salon = made
        let booking = ScriptedBooking(script)
        let session = DebugScene.session(DebugScene.person(salons: [salon]), salon: made, desk: Desk(booking: booking))
        return Made(session: session, booking: booking, salon: made)
    }

    /// For a scene of the whole app, so its calendar has something to show.
    static func desk() -> Desk {
        Desk(booking: ScriptedBooking(script()))
    }

    // MARK: The calendar

    static func calendar(
        span: CalendarModel.Span = .week,
        day: String? = nil,
        as salon: Membership = DebugScene.ownerSalon,
        _ script: ScriptedBooking.Script = script(),
        before: (ScriptedBooking) -> Void = { _ in }
    ) -> AnyView {
        let made = make(script, as: salon)
        before(made.booking)
        return AnyView(InTab {
            CalendarView(session: made.session, salon: salon, model: calendarModel(made, salon, span: span, day: day))
        })
    }

    private static func calendarModel(
        _ made: Made, _ salon: Membership, span: CalendarModel.Span = .week, day: String? = nil
    ) -> CalendarModel {
        CalendarModel(
            session: made.session, salon: salon, defaults: UserDefaults(suiteName: "scenes") ?? .standard,
            now: { S.now }, span: span, day: day
        )
    }

    // MARK: A booking, taken as far as the steps go

    private static let forRivera = BookingModel.Start(customerId: S.rivera.id)
    private static let forMax = BookingModel.Start(customerId: S.santiago.id, petId: "scene-pet-max")
    static let maxIsHere = BookingModel.Start(purpose: .walkIn, customerId: S.santiago.id, petId: "scene-pet-max")

    static func booking(
        _ start: BookingModel.Start = .init(),
        as salon: Membership = DebugScene.ownerSalon,
        _ script: ScriptedBooking.Script = script(),
        now: Date = S.now,
        left draft: BookingDraft? = nil,
        steps: @escaping @MainActor (BookingModel, Made) async -> Void = { _, _ in },
        before: (ScriptedBooking) -> Void = { _ in }
    ) -> AnyView {
        let made = make(script, as: salon)
        before(made.booking)
        var start = start
        if start.again == nil { start.day = S.friday }
        // Each picture starts with nothing left from another one.
        let defaults = UserDefaults(suiteName: "scenes-booking") ?? .standard
        defaults.removePersistentDomain(forName: "scenes-booking")
        if let draft {
            BookingDrafts(defaults: defaults, businessId: salon.businessId, memberId: salon.memberId, now: { now }).keep("scene-pet-max", draft)
        }
        let model = BookingModel(session: made.session, salon: salon, start: start, defaults: defaults, now: { now }, pause: {})
        return AnyView(
            InTab { CalendarView(session: made.session, salon: salon, model: calendarModel(made, salon)) }
                .sheet(isPresented: .constant(true)) {
                    NewBookingView(session: made.session, salon: salon, prepared: model)
                }
                .task {
                    await model.load()
                    await steps(model, made)
                }
        )
    }

    /// Both of the household's pets, each with a service and a time.
    private static func bothPets(_ model: BookingModel) async {
        await model.toggle(S.cocosPet)
        await model.toggle(S.canela)
        await model.toggleService("scene-groom", for: S.cocosPet.id)
        await model.toggleService("scene-bath", for: S.canela.id)
        model.chooseTime(TimeChoice(groomer: S.sonia, dropOff: S.exact(S.friday, 9)), for: S.cocosPet.id)
        model.chooseTime(TimeChoice(groomer: S.kiara, dropOff: S.window(S.friday)), for: S.canela.id)
    }

    private static func sentFromEnd(_ model: BookingModel) async {
        await bothPets(model)
        try? await Task.sleep(for: .milliseconds(400))
        scrollToEnd()
        try? await Task.sleep(for: .milliseconds(600))
        await model.send()
    }

    /// Moves the page of the open sheet to its end, as a finger would.
    private static func scrollToEnd() {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        guard let sheet = windows.compactMap({ $0.rootViewController?.presentedViewController?.view }).first else { return }
        func pages(in view: UIView) -> [UIScrollView] {
            view.subviews.flatMap { pages(in: $0) } + [view as? UIScrollView].compactMap { $0 }
        }
        guard let page = pages(in: sheet).max(by: { $0.contentSize.height < $1.contentSize.height }) else { return }
        let end = page.contentSize.height + page.adjustedContentInset.bottom - page.bounds.height
        page.setContentOffset(CGPoint(x: 0, y: max(end, -page.adjustedContentInset.top)), animated: false)
    }

    static func maxOnly(_ model: BookingModel) async {
        await model.toggleService("scene-groom", for: "scene-pet-max")
        if model.purpose == .appointment {
            model.chooseTime(TimeChoice(groomer: S.kiara, dropOff: S.exact(S.friday, 9, 30)), for: "scene-pet-max")
        }
    }

    // MARK: A visit with one of its changes under way

    private static let later = TimeChoice(groomer: S.sonia, dropOff: S.exact(S.today, 14, 30))

    private static func end(_ visit: inout DayVisit, _ status: VisitStatus) {
        visit.status = status
        visit.steps = ScriptedSalon.steps(status)
        visit.statusSince = S.now
    }

    static func change(
        _ start: VisitChangesView.Start = .init(),
        entry: BookedVisit = S.booked(S.coco),
        lastVisits: [String: BookedVisit] = [:],
        _ edit: (inout DayVisit) -> Void = { _ in }
    ) -> AnyView {
        var entry = entry
        edit(&entry.detail.visit)
        let salon = DebugScene.ownerSalon
        let made = make(script {
            $0.details = [entry]
            $0.lastVisits = lastVisits
        }, as: salon)
        let model = VisitModel(
            session: made.session, salon: salon, visitId: entry.detail.visit.id, detail: entry.detail, now: { S.now }
        )
        return AnyView(NavigationStack {
            VisitView(
                model: model, zone: SampleDay.location.timeZone, staff: SampleDay.staff, onOpen: { _ in }, changes: start, settles: false
            )
        })
    }
}

/// The Calendar tab with the app's tab bar under it.
private struct InTab<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        TabView(selection: .constant(1)) {
            Tab("Today", systemImage: "list.bullet", value: 0) { Color.clear }
            Tab("Calendar", systemImage: "calendar", value: 1) { content }
            Tab("Clients", systemImage: "dog", value: 2) { Color.clear }
            Tab("More", systemImage: "ellipsis", value: 3) { Color.clear }
        }
    }
}
#endif
