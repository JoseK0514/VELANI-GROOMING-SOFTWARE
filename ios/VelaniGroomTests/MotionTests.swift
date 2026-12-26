import Foundation
import os
import SwiftUI
import Testing
import UIKit
@testable import VelaniGroom

struct MotionTests {
    private struct Instant {
        let name: String
        let time: Double
        /// The sum of every coordinate of each part.
        let parts: [Double]

        init(_ name: String, _ time: Double, _ parts: [Double]) {
            self.name = name
            self.time = time
            self.parts = parts
        }
    }

    /// The web's tests/motion.test.ts holds the same table.
    private static let instants: [Instant] = [
        Instant("pawCheck", 0, [309.3, 295.8, 390.8, 560.1, 551.7]),
        Instant("pawCheck", 0.1, [361.56, 329.03, 395.14, 560.1, 529.64]),
        Instant("pawCheck", 0.22, [410.08, 488.21, 484.93, 521.4, 509.24]),
        Instant("pawCheck", 0.36, [411.66, 503.5, 503.5, 503.5, 508.58]),
        Instant("combedLine", 0.08, [52554.36]),
        Instant("combedLine", 0.24, [53190.38]),
        Instant("combedLine", 0.36, [53719.51]),
    ]

    /// Where Velo is at one instant: x, y, degrees and opacity. The web holds the same table.
    private static let arrives: [(Double, [Double])] = [
        (0, [-1.25, -0.0321, 1.607, 0]),
        (0.2, [-0.9936, -0.0304, 1.5197, 0.9728]),
        (0.5, [-0.609, -0.0448, -2.2391, 1]),
        (0.8, [-0.2279, -0.038, 1.8989, 1]),
        (1, [-0.057, -0.0037, 0.1839, 1]),
        (1.2, [0, 0, 0, 1]),
    ]
    private static let leaves: [(Double, [Double])] = [
        (0, [0, 0, 0, 1]),
        (0.5, [0.0514, -0.003, 0.1506, 1]),
        (0.9, [0.6, -0.0433, -2.1651, 1]),
        (1.7, [1.88, -0.0265, 1.3248, 1]),
        (2.3, [2.84, -0.0415, 2.0726, 1]),
    ]

    private func numbers(_ step: VeloStep) -> [Double] {
        [step.x, step.y, step.degrees, step.opacity]
    }

    @Test func slidesNoRowsWithReduceMotion() {
        #expect(Motion.row.animation(reduced: true) == nil)
        #expect(Motion.row.animation(reduced: false) == Motion.row.animation)
        #expect(Motion.noticeIn.animation(reduced: true) == Motion.fade.animation)
        #expect(Motion.swap.animation(reduced: false) == Motion.swap.animation)
    }

    @Test func movesVeloTheSameWayAtTheSameInstantsOnBothApps() {
        for (table, move) in [(Self.arrives, MotionDrawings.veloArrives), (Self.leaves, MotionDrawings.veloLeaves)] {
            for (time, step) in table {
                for (value, expected) in zip(numbers(move(time)), step) {
                    #expect(abs(value - expected) < 0.0005, "\(time)")
                }
            }
        }
    }

    @Test func leavesVeloStandingExactlyAsTheArtworkIs() {
        for step in [MotionDrawings.veloArrives(Motion.Length.veloArrives), MotionDrawings.veloArrives(10), MotionDrawings.veloLeaves(0)] {
            for (value, rest) in zip(numbers(step), numbers(.rest)) { #expect(abs(value - rest) < 1e-10) }
        }
    }

    private func total(_ outline: MotionOutline) -> Double {
        outline.reduce(0, +)
    }

    @Test func drawsTheSameOutlinesAtTheSameInstantsOnBothApps() {
        for instant in Self.instants {
            let drawn: [Double]
            if instant.name == "combedLine" {
                drawn = [MotionDrawings.combedLine(instant.time, width: 358).hairs.map(total).reduce(0, +)]
            } else {
                drawn = MotionDrawings.pawCheck(instant.time).map { total($0.outline) }
            }
            #expect(drawn.count == instant.parts.count)
            for (index, pair) in zip(drawn, instant.parts).enumerated() {
                #expect(abs(pair.0 - pair.1) < 0.05, "\(instant.name) \(instant.time) part \(index)")
            }
        }
    }

    @Test func beginsAndEndsEveryCurveWhereItShouldAndNeverTurnsBack() {
        for curve in [MotionCurve.arrive, .glide, .leave] {
            #expect(curve.ease(0) == 0)
            #expect(curve.ease(1) == 1)
            let values = (0...100).map { curve.ease(Double($0) / 100) }
            #expect(values == values.sorted())
        }
    }

    @Test func startsTheCheckOnTheLoadersPaw() {
        let pieces = MotionDrawings.pawCheck(0)
        #expect(pieces.count == PawAnimation.parts.count)
        for (piece, part) in zip(pieces, PawAnimation.parts) {
            let mine = piece.outline.path().boundingRect
            let theirs = part.boundingRect
            #expect(abs(mine.midX - theirs.midX) < 0.05)
            #expect(abs(mine.midY - theirs.midY) < 0.05)
            #expect(abs(mine.width - theirs.width) < 0.05)
            #expect(abs(mine.height - theirs.height) < 0.05)
        }
    }

    @Test func standsStillOnceAMomentIsOver() {
        #expect(MotionDrawings.pawCheck(Motion.Length.pawCheck + 5).map(\.outline) == MotionDrawings.pawCheck(Motion.Length.pawCheck).map(\.outline))
        #expect(MotionDrawings.veloArrives(Motion.Length.veloArrives + 5) == MotionDrawings.veloArrives(Motion.Length.veloArrives))
        // Velo has gone: nothing is left to see, and it was out of its place before.
        #expect(MotionDrawings.veloLeaves(Motion.Length.veloLeaves).opacity == 0)
        #expect(MotionDrawings.veloLeaves(Motion.Length.veloLeaves - 0.01).x > 150.0 / 52)
        #expect(MotionDrawings.combedLine(Motion.Length.combedLine, width: 358).opacity == 0)
    }

    @Test func neverJumpsBetweenTwoFrames() {
        func frames(_ seconds: Double) -> [Double] {
            (1..<Int((seconds * 60).rounded(.up))).map { Double($0) / 60 }
        }
        var largest = 0.0
        for time in frames(Motion.Length.pawCheck) {
            for (piece, last) in zip(MotionDrawings.pawCheck(time), MotionDrawings.pawCheck(time - 1.0 / 60)) {
                for (value, old) in zip(piece.outline, last.outline) { largest = max(largest, abs(value - old)) }
            }
        }
        #expect(largest < 24 * 0.09)
        for (seconds, move) in [(Motion.Length.veloArrives, MotionDrawings.veloArrives), (Motion.Length.veloLeaves, MotionDrawings.veloLeaves)] {
            for time in frames(seconds) {
                let before = move(time - 1.0 / 60)
                let now = move(time)
                #expect(hypot(now.x - before.x, now.y - before.y) < 0.05, "\(time)")
                #expect(abs(now.degrees - before.degrees) < 1, "\(time)")
            }
        }
    }

    @Test func combsTheLineFromLeftToRightAndLeavesItFlat() {
        let midway = MotionDrawings.combedLine(0.24, width: 358).hairs
        #expect(7.5 - midway[2][7] < 0.3)
        #expect(7.5 - midway[midway.count - 1][7] > 2)
        for hair in MotionDrawings.combedLine(0.5, width: 358).hairs {
            #expect(abs(7.5 - hair[7]) < 0.005)
        }
    }

    @Test func playsARareMomentOnceForAPersonAndOnceADayForALocation() throws {
        let suite = "motion-tests"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        #expect(Motion.firstTime(.welcome, whose: "kiara", in: defaults))
        #expect(!Motion.firstTime(.welcome, whose: "kiara", in: defaults))
        #expect(Motion.firstTime(.welcome, whose: "sonia", in: defaults))
        #expect(!Motion.firstTime(.welcome, whose: "kiara", in: defaults))
        #expect(Motion.firstTime(.goneHome, whose: "norte", when: "2026-12-25", in: defaults))
        #expect(!Motion.firstTime(.goneHome, whose: "norte", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.goneHome, whose: "norte", when: "2026-12-26", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }

    /// A picture of the end cannot tell a drawing that played from one that jumped there.
    @MainActor
    @Test func aDrawingOnTheScreenPlaysFromItsStartToItsEnd() async throws {
        let seconds = 1.5
        let seen = OSAllocatedUnfairLock<[Double]>(initialState: [])
        let drawing = MotionPlayer(seconds: seconds) { time in
            let _ = seen.withLock { $0.append(time) }
            Color.clear
        }
        var scene: UIWindowScene?
        for _ in 0..<100 where scene == nil {
            scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            if scene == nil { try await Task.sleep(for: .seconds(0.1)) }
        }
        let window = UIWindow(windowScene: try #require(scene))
        window.rootViewController = UIHostingController(rootView: drawing)
        window.isHidden = false
        for _ in 0..<100 where seen.withLock({ $0.last }) != seconds {
            try await Task.sleep(for: .seconds(0.1))
        }
        window.isHidden = true
        let times = seen.withLock { $0 }
        #expect(times.first == 0)
        #expect(times.contains { $0 > 0 && $0 < seconds })
        #expect(times.last == seconds)
    }

    @MainActor
    @Test func waitsWhenTheScreenStallsInsteadOfJumpingAhead() {
        let clock = MotionClock()
        let start = Date(timeIntervalSinceReferenceDate: 0)
        #expect(clock.read(start) == 0)
        #expect(abs(clock.read(start + 0.05) - 0.05) < 0.0001)
        #expect(abs(clock.read(start + 2.05) - 0.15) < 0.0001)
        #expect(abs(clock.read(start + 2.05) - 0.15) < 0.0001)
        #expect(abs(clock.read(start + 2.1) - 0.2) < 0.0001)
    }

    @Test func trotsInOnTheFirstLookAtAnEmptyDayForEachPersonSalonAndDate() throws {
        let suite = "motion-tests-day"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        #expect(Motion.firstTime(.emptyDay, whose: "kiara.patitas", when: "2026-12-25", in: defaults))
        #expect(!Motion.firstTime(.emptyDay, whose: "kiara.patitas", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.emptyDay, whose: "sonia.patitas", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.emptyDay, whose: "kiara.luna", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.emptyDay, whose: "kiara.patitas", when: "2026-12-26", in: defaults))
        #expect(!Motion.firstTime(.emptyDay, whose: "kiara.patitas", when: "2026-12-26", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }

    @Test func doesNotUseAMomentUpByLookingWhetherItHasPlayed() throws {
        let suite = "motion-tests-look"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        #expect(Motion.isFirstTime(.welcome, whose: "kiara", in: defaults))
        #expect(Motion.isFirstTime(.welcome, whose: "kiara", in: defaults))
        Motion.markPlayed(.welcome, whose: "kiara", in: defaults)
        #expect(!Motion.isFirstTime(.welcome, whose: "kiara", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }
}
