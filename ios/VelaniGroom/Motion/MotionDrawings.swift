import CoreGraphics
import Foundation

/// A start point, then three points for each curve: x, y, x, y and so on.
typealias MotionOutline = [Double]

/// One part of a drawing at one instant.
struct MotionPiece: Sendable {
    var outline: MotionOutline
    var opacity = 1.0
}

/// Where Velo is at one instant. The official silhouette is moved as a whole and
/// never bent or redrawn, so at rest it is the supplied artwork.
struct VeloStep: Equatable, Sendable {
    /// From where it stands at rest, in Velo's own widths.
    var x = 0.0
    var y = 0.0
    /// Turned around its feet.
    var degrees = 0.0
    var opacity = 1.0

    static let rest = VeloStep()
}

/// The few moments of the app that have a drawing in them. A moment is a
/// function from seconds to outlines with no view in it, so the tests can
/// look at any instant. The web app holds the same functions in
/// `src/core/motion.ts`; change them together.
enum MotionDrawings {
    /// The drawing area of the paw and the check.
    static let pawBox = CGRect(x: 0, y: 0, width: 24, height: 24)

    // MARK: Outlines

    static func outline(_ text: String) -> MotionOutline {
        text.split { !($0.isNumber || $0 == "." || $0 == "-") }.compactMap { Double($0) }
    }

    /// The outline as numbers, read once.
    private static let sole = outline(MotionShapes.pad)

    /// Collects points one at a time.
    private struct Pen {
        var points: MotionOutline = []

        mutating func to(_ x: Double, _ y: Double) {
            points.append(x)
            points.append(y)
        }
    }

    private static func lerp(_ from: Double, _ to: Double, _ amount: Double) -> Double {
        from + (to - from) * amount
    }

    private static func clamp(_ value: Double) -> Double {
        min(1, max(0, value))
    }

    /// How far a part has come at `time` when it moves from `start` to `end`.
    private static func span(_ time: Double, _ start: Double, _ end: Double, _ curve: MotionCurve = .glide) -> Double {
        curve.ease((time - start) / (end - start))
    }

    /// Puts the point `pivot` of a shape at `at`, turned and scaled around it.
    private static func place(
        _ shape: MotionOutline,
        pivot: CGPoint,
        at: CGPoint,
        scale: Double = 1,
        degrees: Double = 0
    ) -> MotionOutline {
        let angle = degrees * Double.pi / 180
        let cosine = cos(angle) * scale
        let sine = sin(angle) * scale
        let pivotX = Double(pivot.x)
        let pivotY = Double(pivot.y)
        let toX = Double(at.x)
        let toY = Double(at.y)
        var pen = Pen()
        for index in stride(from: 0, to: shape.count - 1, by: 2) {
            let dx = shape[index] - pivotX
            let dy = shape[index + 1] - pivotY
            pen.to(dx * cosine - dy * sine + toX, dx * sine + dy * cosine + toY)
        }
        return pen.points
    }

    /// The share of a radius at which a curve's handles draw a quarter of a circle.
    private static let round = 0.5523

    // MARK: Velo

    /// One hop for each step of a trot. `share` is 0 when it stands.
    private static func trot(_ x: Double, distance: Double, share: Double, opacity: Double) -> VeloStep {
        let hop = sin(distance / 0.45 * Double.pi)
        return VeloStep(x: x, y: -0.05 * abs(hop) * share, degrees: 2.5 * hop * share, opacity: opacity)
    }

    /// Velo trots in from the left, slows down and stands.
    static func veloArrives(_ time: Double) -> VeloStep {
        let slowing = 0.45
        let from = 1.25
        let speed = from / (Motion.Length.veloArrives - slowing / 2)
        let rest = max(0, Motion.Length.veloArrives - time)
        let left = rest > slowing ? from - speed * time : speed * rest * rest / (2 * slowing)
        return trot(-left, distance: left, share: clamp(left / 0.3), opacity: span(time, 0, 0.25))
    }

    /// Velo stands for a moment, gets going and trots out to the right. Nothing is left when it has gone.
    static func veloLeaves(_ time: Double) -> VeloStep {
        let going = max(0, time - 0.35)
        let gettingUp = 0.35
        let speed = 1.6
        let distance = going < gettingUp ? speed * going * going / (2 * gettingUp) : speed * (going - gettingUp / 2)
        // Past the edge of its place there is nothing left to see.
        return trot(distance, distance: distance, share: clamp(distance / 0.3), opacity: time >= Motion.Length.veloLeaves ? 0 : 1)
    }

    // MARK: The paw and the check

    private struct Toe: Sendable {
        var x: Double
        var y: Double
        /// Which way its long side points, from straight up.
        var degrees = 0.0
        /// Half the length of its straight part. A toe has none, a stroke is mostly that.
        var half = 0.0
        var rx: Double
        var ry: Double

        static func stroke(_ fromX: Double, _ fromY: Double, _ toX: Double, _ toY: Double) -> Toe {
            Toe(
                x: (fromX + toX) / 2,
                y: (fromY + toY) / 2,
                degrees: atan2(toX - fromX, fromY - toY) * 180 / Double.pi,
                half: hypot(toX - fromX, toY - fromY) / 2,
                rx: 1.3,
                ry: 1.3
            )
        }

        func on(_ way: Toe, _ amount: Double) -> Toe {
            Toe(
                x: MotionDrawings.lerp(x, way.x, amount),
                y: MotionDrawings.lerp(y, way.y, amount),
                degrees: MotionDrawings.lerp(degrees, way.degrees, amount),
                half: MotionDrawings.lerp(half, way.half, amount),
                rx: MotionDrawings.lerp(rx, way.rx, amount),
                ry: MotionDrawings.lerp(ry, way.ry, amount)
            )
        }

        var outline: MotionOutline {
            let angle = degrees * Double.pi / 180
            let k = MotionDrawings.round
            var pen = Pen()
            func at(_ end: Double, _ a: Double, _ c: Double) {
                let along = end * half + a * ry
                let across = c * rx
                pen.to(x + sin(angle) * along + cos(angle) * across, y - cos(angle) * along + sin(angle) * across)
            }
            at(1, 1, 0)
            at(1, 1, -k)
            at(1, k, -1)
            at(1, 0, -1)
            at(1, 0, -1)
            at(-1, 0, -1)
            at(-1, 0, -1)
            at(-1, -k, -1)
            at(-1, -1, -k)
            at(-1, -1, 0)
            at(-1, -1, k)
            at(-1, -k, 1)
            at(-1, 0, 1)
            at(-1, 0, 1)
            at(1, 0, 1)
            at(1, 0, 1)
            at(1, k, 1)
            at(1, 1, k)
            at(1, 1, 0)
            return pen.points
        }
    }

    /// The loader's four toes, from left to right.
    private static let toes = [
        Toe(x: 5.4, y: 11, rx: 1.9, ry: 2.3),
        Toe(x: 9.5, y: 6.2, rx: 2, ry: 2.5),
        Toe(x: 14.5, y: 6.2, rx: 2, ry: 2.5),
        Toe(x: 18.6, y: 11, rx: 1.9, ry: 2.3),
    ]
    /// The short arm of the check, then the long one in three parts.
    private static let strokes = [
        Toe.stroke(9.5, 17, 5, 12.5),
        Toe.stroke(9.5, 17, 12.8, 13.7),
        Toe.stroke(12.6, 13.9, 16, 10.5),
        Toe.stroke(15.8, 10.7, 19, 7.5),
    ]
    private static let toeDelays = [0, 0.04, 0.07, 0.1]

    /// The server confirmed it: the paw that was working closes into a check.
    static func pawCheck(_ time: Double) -> [MotionPiece] {
        // The loader's parts are lit to different degrees. They all come up to full in the first tenth of a second.
        let opacity = lerp(0.6, 1, span(time, 0, 0.1))
        let pad = span(time, 0, 0.26)
        var pieces = toes.indices.map { index in
            let amount = span(time, toeDelays[index], toeDelays[index] + 0.26)
            return MotionPiece(outline: toes[index].on(strokes[index], amount).outline, opacity: opacity)
        }
        let closing = place(
            sole,
            pivot: CGPoint(x: 12, y: 15.7),
            at: CGPoint(x: lerp(12, 9.5, pad), y: lerp(15.7, 17, pad)),
            scale: lerp(1, 0.2, pad)
        )
        pieces.append(MotionPiece(outline: closing, opacity: opacity))
        return pieces
    }

    // MARK: The combed line

    /// How tall the line is, in points.
    static let combedLineHeight = 9.0
    private static let standing = [62.0, 78, 54, 84, 66, 50, 74, 58]

    /// A pet is ready: the short hairs along the bottom of its row are combed flat, then the line fades.
    static func combedLine(_ time: Double, width: Double) -> (hairs: [MotionOutline], opacity: Double) {
        let count = max(1, Int((width / 5).rounded()))
        let step = width / Double(count)
        let y = 7.5
        let hairs = (0..<count).map { index -> MotionOutline in
            let reached = 0.08 + 0.26 * Double(index) / Double(count)
            let flat = MotionCurve.arrive.ease((time - reached) / 0.16)
            let angle = lerp(standing[index % 8], 0, flat) * Double.pi / 180
            let length = lerp(4.6 + Double(index * 3 % 4) * 0.55, step, flat)
            let x = Double(index) * step
            let across = cos(angle) * length
            let up = sin(angle) * length
            var pen = Pen()
            pen.to(x, y)
            pen.to(x + across * 0.4, y - up * 0.62)
            pen.to(x + across * 0.75, y - up * 0.95)
            pen.to(x + across + (1 - flat) * 1.6, y - up)
            return pen.points
        }
        let opacity = min(span(time, 0, 0.08), 1 - span(time, 0.5, Motion.Length.combedLine))
        return (hairs, opacity)
    }
}
