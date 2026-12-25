#if DEBUG
import SwiftUI

/// Pictures of the front desk's own screens. List each name in
/// `ios/scripts/scenes/desk.txt` too, so a build photographs it.
@MainActor
enum DeskScenes {
    private typealias S = BookingSample

    static let all = [lists, otherDays, ReviewScenes.all].reduce(counter) { $0.merging($1) { first, _ in first } }

    // MARK: Max at the counter while nobody can take him

    private static let counter: [String: () -> AnyView] = [
        "deskNobodyFree": { busy(fullNow) },
        "deskLaterChosen": { busy(fullNow) { comesBack($0) } },
        "deskLaterBooked": {
            busy(fullNow) { model in
                comesBack(model)
                await model.send()
            }
        },
        "deskDayFull": { busy(dayFull) },
        "deskClosedToday": { busy(fullNow, now: S.at("2026-12-27", 10, 50)) },
        "deskAnotherDay": { busy(dayFull) { await $0.chooseAnotherDay() } },
    ]

    nonisolated private static func fullNow(_ day: String) -> [DropOff] {
        [S.exact(day, 13), S.exact(day, 14, 30), S.exact(day, 15, 30)]
    }

    nonisolated private static func dayFull(_ day: String) -> [DropOff] {
        day == S.today ? [] : S.dropOffs(day)
    }

    private static func busy(
        _ dropOffs: @escaping @Sendable (String) -> [DropOff],
        now: Date = S.now,
        then: @escaping @MainActor (BookingModel) async -> Void = { _ in }
    ) -> AnyView {
        BookingScenes.booking(BookingScenes.maxIsHere, BookingScenes.script { $0.dropOffs = dropOffs }, now: now) { model, _ in
            await BookingScenes.maxOnly(model)
            await then(model)
        }
    }

    // MARK: An appointment for another day

    private static let otherDays: [String: () -> AnyView] = [
        "deskOtherDay": {
            BookingScenes.change {
                $0.dropOffFrom = S.at(S.friday, 11)
                $0.dropOffTo = S.at(S.friday, 11)
                $0.expectedPickupAt = S.at(S.friday, 14)
                $0.steps = ScriptedSalon.steps(.scheduled, isToday: false)
            }
        },
        "deskNotToday": {
            var tomorrow = SampleDay.cocoInFull
            tomorrow.visit.dropOffFrom += 24 * 3600
            tomorrow.visit.dropOffTo += 24 * 3600
            tomorrow.visit.steps = ScriptedSalon.steps(.scheduled, isToday: false)
            let salon = SampleDay.salon()
            salon.set(tomorrow)
            return AnyView(DebugScene.visitScreen(
                tomorrow.visit,
                salon: salon,
                detail: tomorrow,
                trouble: VisitModel.Trouble(work: .checkingIn, failure: .refused(.notToday), day: tomorrow.visit.dropOffFrom)
            ))
        },
    ]

    // MARK: Pets that bite

    private static let lists: [String: () -> AnyView] = [
        "deskBites": { AnyView(DebugScene.tabs(salon: SampleDay.salon(day: biters))) },
        "deskBitesCalendar": {
            BookingScenes.calendar(BookingScenes.script { script in
                for index in script.visits.indices where ["Toby", "Nala"].contains(script.visits[index].visit.petName) {
                    script.visits[index].visit.alerts = [PetAlert(code: .bites)]
                }
            })
        },
    ]

    /// Short names and long ones, before they arrive and once they owe.
    private static let biters: SalonDay = {
        var day = SampleDay.busyDay
        var arriving = SampleDay.longInFull.visit
        arriving.status = .scheduled
        arriving.dueCents = 0
        day.visits = day.visits.filter { $0.id != arriving.id } + [arriving]
        for index in day.visits.indices where [arriving.id, SampleDay.bella.id].contains(day.visits[index].id) {
            day.visits[index].alerts = [PetAlert(code: .bites)]
        }
        return day
    }()

    private static func comesBack(_ model: BookingModel) {
        guard let open = model.entry("scene-pet-max")?.open else { return }
        let later = model.laterToday(open)
        if later.count > 2 { model.chooseTime(later[2], for: "scene-pet-max") }
    }
}
#endif
