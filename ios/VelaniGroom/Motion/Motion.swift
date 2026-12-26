import SwiftUI

/// How long a movement takes and how it speeds up and slows down.
struct MotionTiming: Equatable, Sendable {
    let seconds: Double
    let curve: MotionCurve

    var animation: Animation {
        .timingCurve(curve.x1, curve.y1, curve.x2, curve.y2, duration: seconds)
    }

    /// The same, for a person who asked for less motion or did not. A row and
    /// what slides along with it are then in their place at once.
    func animation(reduced: Bool) -> Animation? {
        guard reduced else { return animation }
        return self == Motion.row ? nil : Motion.fade.animation
    }
}

/// A cubic curve from 0 to 1, given by its two handles.
struct MotionCurve: Equatable, Sendable {
    let x1: Double
    let y1: Double
    let x2: Double
    let y2: Double

    /// Fast at first, then lies down. For anything that comes in.
    static let arrive = MotionCurve(x1: 0.2, y1: 0.8, x2: 0.2, y2: 1)
    /// Starts and stops gently. For what a person follows from one place to another.
    static let glide = MotionCurve(x1: 0.45, y1: 0.05, x2: 0.25, y2: 1)
    /// Gets out of the way. For anything that goes.
    static let leave = MotionCurve(x1: 0.4, y1: 0, x2: 1, y2: 1)

    /// Where the curve stands after a share of its time.
    func ease(_ share: Double) -> Double {
        let x = min(1, max(0, share))
        if x == 0 || x == 1 { return x }
        var low = 0.0
        var high = 1.0
        for _ in 0..<24 {
            let middle = (low + high) / 2
            if Self.value(x1, x2, at: middle) < x { low = middle } else { high = middle }
        }
        return Self.value(y1, y2, at: (low + high) / 2)
    }

    private static func value(_ a: Double, _ b: Double, at t: Double) -> Double {
        let rest = 1 - t
        let first = 3 * rest * rest * t * a
        let second = 3 * rest * t * t * b
        return first + second + t * t * t
    }
}

/// Counts how long a drawing has played, from the frames the screen really
/// shows. When the screen stalls, such as while the keyboard leaves, the drawing
/// waits with it: nobody misses the start, and nothing jumps.
///
/// A class that views do not observe, because it is read while they draw.
@MainActor
final class MotionClock {
    /// The longest step between two frames, in seconds.
    static let longestStep = 0.1
    private var last: Date?
    private var played = 0.0

    /// The seconds played at a frame shown at `now`.
    func read(_ now: Date) -> Double {
        if let last { played += min(Self.longestStep, max(0, now.timeIntervalSince(last))) }
        last = now
        return played
    }
}

/// The timings every transition in the app shares, and how long each drawn
/// moment lasts. The web app holds the same values in `src/core/motion.ts`.
///
///     Motion.moveRows(reduceMotion: reduceMotion) { … }
///     content.motion(Motion.swap, value: isSaving)
///
/// Decision record: docs/decisions/0014-motion.md.
enum Motion {
    /// A finger goes down on something.
    static let press = MotionTiming(seconds: 0.12, curve: .arrive)
    /// A button's label gives way to the work it started, and the other way round.
    static let swap = MotionTiming(seconds: 0.18, curve: .glide)
    /// A notice, or a line of content that was being read, appears.
    static let noticeIn = MotionTiming(seconds: 0.24, curve: .arrive)
    static let noticeOut = MotionTiming(seconds: 0.16, curve: .leave)
    /// A panel the app draws itself. The system's own sheets, the (i) among them, keep the system's timing.
    static let sheetIn = MotionTiming(seconds: 0.32, curve: .arrive)
    static let sheetOut = MotionTiming(seconds: 0.2, curve: .leave)
    /// A row moves to another group, and the rows around it make room.
    static let row = MotionTiming(seconds: 0.36, curve: .glide)
    /// What every movement above becomes when Reduce Motion is on.
    static let fade = MotionTiming(seconds: 0.18, curve: .glide)

    /// How long a confirmation stays in the place of the button before the next step takes it, in seconds.
    static let confirmationHold = 1.6

    /// How long each drawn moment lasts, in seconds.
    enum Length {
        static let pawCheck = 0.36
        static let combedLine = 0.66
        static let veloArrives = 1.2
        static let veloLeaves = 2.4
    }

    /// Makes a change that moves rows between groups marked with
    /// `movesBetweenGroups`. With Reduce Motion on nothing travels: every row is
    /// in its place at once, and the one that changed group fades in.
    @MainActor
    static func moveRows(reduceMotion: Bool, _ change: () -> Void) {
        if reduceMotion {
            change()
        } else {
            withAnimation(row.animation, change)
        }
    }

    /// A moment that plays rarely. `whose` and `when` say how rarely.
    enum Rare: String, Sendable {
        /// Once for each person. `whose` is the person.
        case welcome
        /// Once a day for each person in each salon. `whose` is the person and
        /// the salon, `when` the salon's date.
        case emptyDay
        /// Once a day for each location. `whose` is the location, `when` the
        /// salon's date.
        case goneHome

        fileprivate func key(_ whose: String) -> String { "motion.\(rawValue).\(whose)" }
    }

    /// Whether the moment has not played yet. Looking changes nothing, so a
    /// view may ask as often as it is made.
    static func isFirstTime(
        _ moment: Rare,
        whose: String,
        when: String = "once",
        in defaults: UserDefaults = .standard
    ) -> Bool {
        defaults.string(forKey: moment.key(whose)) != when
    }

    /// Call it when the moment is on the screen.
    static func markPlayed(
        _ moment: Rare,
        whose: String,
        when: String = "once",
        in defaults: UserDefaults = .standard
    ) {
        defaults.set(when, forKey: moment.key(whose))
    }

    /// Asks and marks in one step, for a moment that starts from something that happened.
    static func firstTime(
        _ moment: Rare,
        whose: String,
        when: String = "once",
        in defaults: UserDefaults = .standard
    ) -> Bool {
        let isFirst = isFirstTime(moment, whose: whose, when: when, in: defaults)
        if isFirst { markPlayed(moment, whose: whose, when: when, in: defaults) }
        return isFirst
    }
}

extension View {
    /// Animates a change with one of the app's timings. With Reduce Motion on it is a plain fade, and rows do not slide.
    func motion<Value: Equatable>(_ timing: MotionTiming, value: Value) -> some View {
        modifier(MotionAnimation(timing: timing, value: value))
    }

    /// Lets a row travel from its old group to its new one when both changes
    /// are made inside `Motion.moveRows`. Give every group the same namespace.
    /// The groups must not clip their rows, or the row is cut off on its way.
    func movesBetweenGroups(_ id: String, in space: Namespace.ID) -> some View {
        modifier(MovingRow(id: id, space: space))
    }
}

private struct MotionAnimation<Value: Equatable>: ViewModifier {
    let timing: MotionTiming
    let value: Value

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.animation(timing.animation(reduced: reduceMotion), value: value)
    }
}

private struct MovingRow: ViewModifier {
    let id: String
    let space: Namespace.ID

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @ViewBuilder
    func body(content: Content) -> some View {
        if reduceMotion {
            content.transition(.asymmetric(insertion: .opacity.animation(Motion.fade.animation), removal: .identity))
        } else {
            content
                // It passes over other rows, and their words must not show through.
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                // Without this each line of text finds its own way, and crosses the next one.
                .geometryGroup()
                .matchedGeometryEffect(id: id, in: space)
                .transition(StaysWhole())
        }
    }
}

/// The row that leaves and the one that arrives lie on each other all the way,
/// so neither fades. The difference nobody sees keeps both there until they arrive.
private struct StaysWhole: Transition {
    func body(content: Content, phase: TransitionPhase) -> some View {
        content.opacity(phase.isIdentity ? 1 : 0.999)
    }
}

/// How a notice, a confirmation or a line that was being read comes and goes:
/// it rises a little into its place, and fades out where it stands.
struct ArrivingTransition: Transition {
    func body(content: Content, phase: TransitionPhase) -> some View {
        content.modifier(ArrivingOffset(phase: phase))
    }
}

private struct ArrivingOffset: ViewModifier {
    let phase: TransitionPhase

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .opacity(phase.isIdentity ? 1 : 0)
            .offset(y: phase == .willAppear && !reduceMotion ? Metrics.space8 : 0)
    }
}

extension Transition where Self == ArrivingTransition {
    static var arriving: ArrivingTransition { ArrivingTransition() }
}
