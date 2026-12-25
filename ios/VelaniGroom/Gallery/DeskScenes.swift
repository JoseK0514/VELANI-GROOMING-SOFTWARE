#if DEBUG
import SwiftUI

/// Pictures of the front desk's own screens. List each name in
/// `ios/scripts/scenes/desk.txt` too, so a build photographs it.
@MainActor
enum DeskScenes {
    private typealias S = BookingSample

    static let all = counter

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

    private static func comesBack(_ model: BookingModel) {
        guard let open = model.entry("scene-pet-max")?.open else { return }
        let later = model.laterToday(open)
        if later.count > 2 { model.chooseTime(later[2], for: "scene-pet-max") }
    }
}
#endif
