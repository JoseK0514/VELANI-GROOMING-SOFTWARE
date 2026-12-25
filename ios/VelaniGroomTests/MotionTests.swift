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
        Instant("settledDog", 0, [1450.8, 5124.7, 1256.9, 2637, 5109.2, 8411.61, 4124.39, 1601.96, 5223.1]),
        Instant("settledDog", 0.7, [1561.13, 5352.01, 1256.9, 2637, 5273.01, 10336.68, 5235.56, 2009.12, 5223.1]),
        Instant("settledDog", 1.1, [1797.56, 5431.51, 1256.9, 2637, 5330.3, 11008.68, 5627.64, 2178.83, 5223.1]),
        Instant("settledDog", 1.7, [1798.8, 5465.6, 1256.9, 2637, 5330.3, 11008.68, 5627.64, 2201.14, 5223.1]),
        Instant("settledCat", 0.7, [1692.44, 5352.01, 1256.9, 2637, 5273.01, 9551.44, 2660.88, 2110.78, 5223.1]),
        Instant("settledCat", 1.7, [1805.2, 5465.6, 1256.9, 2637, 5330.3, 10243.42, 2886.76, 2313.68, 5223.1]),
        Instant("homewardDog", 0, [3494, 2309, 1371.3, 2160, 3554, 5967.8, 5168.3, 8566.56, 4213.16, 1635.31]),
        Instant("homewardDog", 0.6, [3678.6, 2393.59, 1529.95, 2351.19, 3628.61, 6313.42, 5408.12, 9035.72, 4482.71, 1731.39]),
        Instant("homewardDog", 1.2, [5986.8, 4760.88, 4231.53, 4679.8, 5994.85, 12369.8, 9610.5, 16963.01, 9059.67, 3341.12]),
        Instant("homewardCat", 1.2, [5986.8, 4760.88, 5640.07, 4679.8, 5994.85, 12369.8, 9610.5, 15720.22, 4545.43, 3406.01]),
        Instant("firstBrush", 0, [16478.7, 4786.3, 3608.5, 1517.6]),
        Instant("firstBrush", 0.7, [16351.1, 4786.3, 3605.83, 1517.6]),
        Instant("firstBrush", 1.6, [16380.7, 5030.03, 3579.4, 1517.6]),
        Instant("firstBrush", 2, [15862.44, 5008.8, 3374.57, 1520.89]),
        Instant("firstBrush", 2.3, [15794.14, 5003.31, 3347.85, 1422.81]),
        Instant("combedLine", 0.08, [52554.36]),
        Instant("combedLine", 0.24, [53190.38]),
        Instant("combedLine", 0.36, [53719.51]),
    ]

    private struct Moment {
        let box: CGRect
        let seconds: Double
        let draw: (Double) -> [MotionPiece]
    }

    private static func moment(_ name: String) -> Moment? {
        switch name {
        case "pawCheck":
            Moment(box: MotionDrawings.Box.pawCheck, seconds: Motion.Length.pawCheck) { MotionDrawings.pawCheck($0) }
        case "settledDog":
            Moment(box: MotionDrawings.Box.settledPet, seconds: Motion.Length.settledPet) { MotionDrawings.settledPet($0, .dog) }
        case "settledCat":
            Moment(box: MotionDrawings.Box.settledPet, seconds: Motion.Length.settledPet) { MotionDrawings.settledPet($0, .cat) }
        case "homewardDog":
            Moment(box: MotionDrawings.Box.homewardPet, seconds: Motion.Length.homewardPet) { MotionDrawings.homewardPet($0, .dog) }
        case "homewardCat":
            Moment(box: MotionDrawings.Box.homewardPet, seconds: Motion.Length.homewardPet) { MotionDrawings.homewardPet($0, .cat) }
        case "firstBrush":
            Moment(box: MotionDrawings.Box.firstBrush, seconds: Motion.Length.firstBrush) { MotionDrawings.firstBrush($0) }
        default:
            nil
        }
    }

    private static let names = ["pawCheck", "settledDog", "settledCat", "homewardDog", "homewardCat", "firstBrush"]

    private func total(_ outline: MotionOutline) -> Double {
        outline.reduce(0, +)
    }

    @Test func drawsTheSameOutlinesAtTheSameInstantsOnBothApps() throws {
        for instant in Self.instants {
            let drawn: [Double]
            if instant.name == "combedLine" {
                drawn = [MotionDrawings.combedLine(instant.time, width: 358).hairs.map(total).reduce(0, +)]
            } else {
                let moment = try #require(Self.moment(instant.name))
                drawn = moment.draw(instant.time).map { total($0.outline) }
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

    @Test func standsStillOnceAMomentIsOver() throws {
        for name in Self.names {
            let moment = try #require(Self.moment(name))
            let resting = moment.draw(moment.seconds)
            if moment.seconds == Motion.Length.homewardPet {
                // The pet has gone: nothing is left to see.
                #expect(resting.allSatisfy { $0.opacity == 0 })
            } else {
                #expect(moment.draw(moment.seconds + 5).map(\.outline) == resting.map(\.outline))
            }
        }
        #expect(MotionDrawings.combedLine(Motion.Length.combedLine, width: 358).opacity == 0)
    }

    @Test func neverJumpsBetweenTwoFrames() throws {
        for name in Self.names {
            let moment = try #require(Self.moment(name))
            let most = Double(moment.box.width) * 0.09
            var before = moment.draw(0)
            var largest = 0.0
            for frame in 1..<Int((moment.seconds * 60).rounded(.up)) {
                let now = moment.draw(Double(frame) / 60)
                for (piece, last) in zip(now, before) {
                    for (value, old) in zip(piece.outline, last.outline) {
                        largest = max(largest, abs(value - old))
                    }
                }
                before = now
            }
            #expect(largest < most, "\(name)")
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
        #expect(Motion.firstTime(.firstBrush, whose: "kiara", in: defaults))
        #expect(!Motion.firstTime(.firstBrush, whose: "kiara", in: defaults))
        #expect(Motion.firstTime(.firstBrush, whose: "sonia", in: defaults))
        #expect(!Motion.firstTime(.firstBrush, whose: "kiara", in: defaults))
        #expect(Motion.firstTime(.homewardPet, whose: "norte", when: "2026-12-25", in: defaults))
        #expect(!Motion.firstTime(.homewardPet, whose: "norte", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.homewardPet, whose: "norte", when: "2026-12-26", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }

    /// A picture of the end cannot tell a drawing that played from one that jumped there.
    @MainActor
    @Test func aDrawingOnTheScreenPlaysFromItsStartToItsEnd() async throws {
        let seconds = 1.5
        let seen = OSAllocatedUnfairLock<[Double]>(initialState: [])
        let drawing = MotionDrawing(
            box: MotionDrawings.Box.firstBrush,
            width: 40,
            seconds: seconds,
            drawing: { time in
                seen.withLock { $0.append(time) }
                return []
            }
        )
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

    @Test func liesDownOnTheFirstLookAtAnEmptyDayForEachPersonSalonAndDate() throws {
        let suite = "motion-tests-day"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        #expect(Motion.firstTime(.settledPet, whose: "kiara.patitas", when: "2026-12-25", in: defaults))
        #expect(!Motion.firstTime(.settledPet, whose: "kiara.patitas", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.settledPet, whose: "sonia.patitas", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.settledPet, whose: "kiara.luna", when: "2026-12-25", in: defaults))
        #expect(Motion.firstTime(.settledPet, whose: "kiara.patitas", when: "2026-12-26", in: defaults))
        #expect(!Motion.firstTime(.settledPet, whose: "kiara.patitas", when: "2026-12-26", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }

    @Test func doesNotUseAMomentUpByLookingWhetherItHasPlayed() throws {
        let suite = "motion-tests-look"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        #expect(Motion.isFirstTime(.firstBrush, whose: "kiara", in: defaults))
        #expect(Motion.isFirstTime(.firstBrush, whose: "kiara", in: defaults))
        Motion.markPlayed(.firstBrush, whose: "kiara", in: defaults)
        #expect(!Motion.isFirstTime(.firstBrush, whose: "kiara", in: defaults))
        defaults.removePersistentDomain(forName: suite)
    }
}
