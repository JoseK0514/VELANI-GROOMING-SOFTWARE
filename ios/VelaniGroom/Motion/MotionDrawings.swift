import CoreGraphics
import Foundation

/// A start point, then three points for each curve: x, y, x, y and so on.
typealias MotionOutline = [Double]

/// The two species the drawings know. A pet of another species gets the paw and words, no drawing.
enum MotionSpecies: Sendable {
    case dog
    case cat
}

/// One part of a drawing at one instant.
struct MotionPiece: Sendable {
    enum Ink: Sendable {
        /// The pet's own color, which is the text's.
        case ink
        /// The page showing through.
        case paper
        /// The orange.
        case accent
    }

    var outline: MotionOutline
    var ink: Ink = .ink
    /// A thin line of page around it, so it stands apart from what it lies on.
    var isApart = false
    /// A line and not a filled shape.
    var isLine = false
    var opacity = 1.0
}

/// The few moments of the app that have a drawing in them. A moment is a
/// function from seconds to outlines with no view in it, so the tests can
/// look at any instant. The web app holds the same functions in
/// `src/core/motion.ts`; change them together.
enum MotionDrawings {
    /// Every moment's drawing area, in its own units.
    enum Box {
        static let dogHead = CGRect(x: 28, y: 8, width: 84, height: 84)
        static let catHead = CGRect(x: 25, y: 4, width: 84, height: 84)
        static let pawCheck = CGRect(x: 0, y: 0, width: 24, height: 24)
        static let settledPet = CGRect(x: -18, y: 4, width: 164, height: 90)
        static let homewardPet = CGRect(x: -4, y: 0, width: 400, height: 106)
        static let firstBrush = CGRect(x: 12, y: 8, width: 100, height: 112)
    }

    // MARK: Outlines

    static func outline(_ text: String) -> MotionOutline {
        text.split { !($0.isNumber || $0 == "." || $0 == "-") }.compactMap { Double($0) }
    }

    /// The outlines as numbers, read once.
    private enum Drawn {
        static let bust = MotionDrawings.outline(MotionShapes.bust)
        static let bustRough = MotionDrawings.outline(MotionShapes.bustRough)
        static let ear = MotionDrawings.outline(MotionShapes.ear)
        static let earRough = MotionDrawings.outline(MotionShapes.earRough)
        static let bandana = MotionDrawings.outline(MotionShapes.bandana)
        static let bandanaFolded = MotionDrawings.outline(MotionShapes.bandanaFolded)
        static let dogHead = MotionDrawings.outline(MotionShapes.dogHead)
        static let catHead = MotionDrawings.outline(MotionShapes.catHead)
        static let catEar = MotionDrawings.outline(MotionShapes.catEar)
        static let lyingBody = MotionDrawings.outline(MotionShapes.lyingBody)
        static let restingBody = MotionDrawings.outline(MotionShapes.restingBody)
        static let lyingBandana = MotionDrawings.outline(MotionShapes.lyingBandana)
        static let restingBandana = MotionDrawings.outline(MotionShapes.restingBandana)
        static let haunch = MotionDrawings.outline(MotionShapes.haunch)
        static let hindPaw = MotionDrawings.outline(MotionShapes.hindPaw)
        static let frontPaw = MotionDrawings.outline(MotionShapes.frontPaw)
        static let dogTail = MotionDrawings.outline(MotionShapes.dogTail)
        static let dogTailResting = MotionDrawings.outline(MotionShapes.dogTailResting)
        static let catTail = MotionDrawings.outline(MotionShapes.catTail)
        static let catTailResting = MotionDrawings.outline(MotionShapes.catTailResting)
        static let standingBody = MotionDrawings.outline(MotionShapes.standingBody)
        static let standingBandana = MotionDrawings.outline(MotionShapes.standingBandana)
        static let standingDogTail = MotionDrawings.outline(MotionShapes.standingDogTail)
        static let standingCatTail = MotionDrawings.outline(MotionShapes.standingCatTail)
        static let pad = MotionDrawings.outline(MotionShapes.pad)
    }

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

    private static func mix(_ from: MotionOutline, _ to: MotionOutline, _ amount: Double) -> MotionOutline {
        zip(from, to).map { lerp($0, $1, amount) }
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

    /// An open eye is a disc. A closed one is the line of the lid, at rest.
    private static func eye(_ x: Double, _ y: Double, closed: Double) -> MotionOutline {
        let r = 3.4
        let k = r * round
        var open = Pen()
        open.to(x - r, y)
        open.to(x - r, y - k)
        open.to(x - k, y - r)
        open.to(x, y - r)
        open.to(x + k, y - r)
        open.to(x + r, y - k)
        open.to(x + r, y)
        open.to(x + r, y + k)
        open.to(x + k, y + r)
        open.to(x, y + r)
        open.to(x - k, y + r)
        open.to(x - r, y + k)
        open.to(x - r, y)
        if closed == 0 { return open.points }

        let w = 5.6
        let cx = x + 2
        let cy = y + 1.5
        var lid = Pen()
        lid.to(cx - w, cy)
        lid.to(cx - w * 0.6, cy + 2.6)
        lid.to(cx - w * 0.3, cy + 3.2)
        lid.to(cx, cy + 3.2)
        lid.to(cx + w * 0.3, cy + 3.2)
        lid.to(cx + w * 0.6, cy + 2.6)
        lid.to(cx + w, cy)
        lid.to(cx + w * 0.85, cy + 4.4)
        lid.to(cx + w * 0.45, cy + 6)
        lid.to(cx, cy + 6)
        lid.to(cx - w * 0.45, cy + 6)
        lid.to(cx - w * 0.85, cy + 4.4)
        lid.to(cx - w, cy)
        return mix(open.points, lid.points, closed)
    }

    // MARK: The pets

    private static func head(
        _ species: MotionSpecies,
        x: Double,
        y: Double,
        degrees: Double,
        closed: Double,
        earDegrees: Double
    ) -> [MotionPiece] {
        let isCat = species == .cat
        let scale = isCat ? 0.6 : 0.62
        // Where the head joins the neck, in the head's own drawing.
        let neck = CGPoint(x: 54, y: 70)
        let at = CGPoint(x: x, y: y)
        let hinge = CGPoint(x: 52, y: 32)
        let ear = place(isCat ? Drawn.catEar : Drawn.ear, pivot: hinge, at: hinge, degrees: earDegrees)
        let shut = isCat ? eye(81, 44, closed: closed) : eye(77, 40, closed: closed)
        let skull = isCat ? Drawn.catHead : Drawn.dogHead
        return [
            MotionPiece(outline: place(skull, pivot: neck, at: at, scale: scale, degrees: degrees)),
            MotionPiece(outline: place(ear, pivot: neck, at: at, scale: scale, degrees: degrees), isApart: true),
            MotionPiece(outline: place(shut, pivot: neck, at: at, scale: scale, degrees: degrees), ink: .paper),
        ]
    }

    /// A dog's or a cat's head, still. For the place of one pet that has no photo.
    static func petHead(_ species: MotionSpecies) -> [MotionPiece] {
        let isCat = species == .cat
        return [
            MotionPiece(outline: isCat ? Drawn.catHead : Drawn.dogHead),
            MotionPiece(outline: isCat ? Drawn.catEar : Drawn.ear, isApart: true),
            MotionPiece(outline: isCat ? eye(81, 44, closed: 0) : eye(77, 40, closed: 0), ink: .paper),
        ]
    }

    /// The day is empty: a pet that was watching the door puts its chin on its paws.
    static func settledPet(_ time: Double, _ species: MotionSpecies = .dog) -> [MotionPiece] {
        let isCat = species == .cat
        let down = span(time, 0.35, 1.05)
        let tail = span(time, 0.5, 1.15)
        let closed = span(time, 1, 1.25)
        // The last tenth of the way down is one breath out, after the eyes have closed.
        let breath = span(time, 1.2, 1.7)
        let tailShape = isCat
            ? mix(Drawn.catTail, Drawn.catTailResting, tail)
            : mix(Drawn.dogTail, Drawn.dogTailResting, tail)
        var pieces = [
            MotionPiece(outline: tailShape),
            MotionPiece(outline: mix(Drawn.lyingBody, Drawn.restingBody, down * 0.9 + breath * 0.1)),
            MotionPiece(outline: Drawn.haunch, ink: .paper, isLine: true),
            MotionPiece(outline: Drawn.hindPaw, isApart: true),
            MotionPiece(outline: mix(Drawn.lyingBandana, Drawn.restingBandana, down), ink: .accent, isApart: true),
        ]
        pieces += head(
            species,
            x: lerp(87, 97, down),
            y: lerp(43, isCat ? 73 : 69, down),
            degrees: lerp(-4, 7, down),
            closed: closed,
            earDegrees: lerp(0, -3, down)
        )
        pieces.append(MotionPiece(outline: Drawn.frontPaw, isApart: true))
        return pieces
    }

    /// How far the body travels while a paw goes round once. A paw on the floor stays where it is.
    private static let strideLength = 76.0
    private static let speed = 230.0

    /// How far a pet has walked: it stands for a moment, gets going, then keeps its pace.
    static func walked(_ time: Double) -> Double {
        let going = max(0, time - 0.45)
        let gettingUp = 0.35
        return going < gettingUp ? speed * going * going / (2 * gettingUp) : speed * (going - gettingUp / 2)
    }

    private static func legOutline(
        hipX: Double,
        hipY: Double,
        footX: Double,
        footY: Double,
        kneeX: Double,
        width: Double
    ) -> MotionOutline {
        let f = 4.0
        let kneeY = (hipY + footY) / 2 + 2
        var pen = Pen()
        pen.to(hipX - width, hipY)
        pen.to(hipX - width, hipY + 12)
        pen.to(kneeX - f - 1.5, kneeY)
        pen.to(footX - f, footY - 3)
        pen.to(footX - f, footY - 1)
        pen.to(footX - f, footY)
        pen.to(footX - f + 1.5, footY)
        pen.to(footX, footY)
        pen.to(footX + f + 1, footY)
        pen.to(footX + f + 3, footY)
        pen.to(footX + f + 6, footY)
        pen.to(footX + f + 4, footY - 6)
        pen.to(footX + f + 0.5, footY - 9)
        pen.to(kneeX + f + 1.5, kneeY)
        pen.to(hipX + width, hipY + 12)
        pen.to(hipX + width, hipY)
        pen.to(hipX + width * 0.5, hipY - 2)
        pen.to(hipX - width * 0.5, hipY - 2)
        pen.to(hipX - width, hipY)
        return pen.points
    }

    private static let floorY = 104.0

    private static func leg(
        hipX: Double,
        hipY: Double,
        turn: Double,
        isFront: Bool,
        walking: Double
    ) -> MotionOutline {
        let width = isFront ? 8.0 : 10.0
        let stillX = hipX + (isFront ? 1 : -2)
        let stillKnee = (hipX + stillX) / 2 + (isFront ? 1 : -4)
        let still = legOutline(hipX: hipX, hipY: hipY, footX: stillX, footY: floorY, kneeX: stillKnee, width: width)
        if walking == 0 { return still }
        let lift = max(0, sin(turn))
        let footX = hipX + strideLength / 4 * cos(turn)
        let bend = isFront ? 3 + lift * 5 : -5 - lift * 3
        let moving = legOutline(
            hipX: hipX,
            hipY: hipY,
            footX: footX,
            footY: floorY - lift * 8,
            kneeX: (hipX + footX) / 2 + bend,
            width: width
        )
        return mix(still, moving, walking)
    }

    /// The last pet of the day walks out. Nothing is left when it has gone.
    static func homewardPet(_ time: Double, _ species: MotionSpecies = .dog) -> [MotionPiece] {
        let isCat = species == .cat
        let distance = walked(time)
        let walking = clamp(distance / 20)
        let turn = distance / strideLength * 2 * Double.pi
        let other = turn + Double.pi
        let step = abs(sin(turn)) * walking
        let rise = -1.6 * step
        func shift(_ shape: MotionOutline, _ y: Double = 0) -> MotionOutline {
            place(shape, pivot: .zero, at: CGPoint(x: distance, y: y))
        }
        let root = CGPoint(x: 30, y: 54)
        let tail = place(
            isCat ? Drawn.standingCatTail : Drawn.standingDogTail,
            pivot: root,
            at: root,
            degrees: sin(turn) * 5 * walking
        )
        var pieces = [
            MotionPiece(outline: shift(leg(hipX: 96, hipY: 62, turn: turn, isFront: true, walking: walking))),
            MotionPiece(outline: shift(leg(hipX: 36, hipY: 62, turn: other, isFront: false, walking: walking))),
            MotionPiece(outline: shift(tail, rise)),
            MotionPiece(outline: shift(leg(hipX: 29, hipY: 60, turn: turn, isFront: false, walking: walking))),
            MotionPiece(outline: shift(leg(hipX: 100, hipY: 60, turn: other, isFront: true, walking: walking))),
            MotionPiece(outline: shift(Drawn.standingBody, rise)),
            MotionPiece(outline: shift(Drawn.standingBandana, rise), ink: .accent, isApart: true),
        ]
        pieces += head(
            species,
            x: 95 + distance,
            y: 37 + rise * 0.7,
            degrees: -3 + sin(2 * turn) * 1.2 * walking,
            closed: 0,
            earDegrees: -5 * step
        )
        // Past the edge of the drawing there is nothing left to draw.
        let opacity = time >= Motion.Length.homewardPet ? 0.0 : 1.0
        for index in pieces.indices { pieces[index].opacity = opacity }
        return pieces
    }

    /// Every point lies down when the comb reaches it. The comb goes from the beard back, with the coat.
    private static func combed(_ rough: MotionOutline, _ smooth: MotionOutline, _ time: Double) -> MotionOutline {
        var pen = Pen()
        for index in stride(from: 0, to: smooth.count - 1, by: 2) {
            let x = smooth[index]
            let y = smooth[index + 1]
            let reached = 0.35 + clamp((108 - x) / 88) * 0.75
            let amount = MotionCurve.arrive.ease((time - reached) / 0.3)
            pen.to(lerp(rough[index], x, amount), lerp(rough[index + 1], y, amount))
        }
        return pen.points
    }

    /// The first sign-in: a scruffy dog is combed smooth and gets its bandana.
    static func firstBrush(_ time: Double) -> [MotionPiece] {
        let tied = span(time, 1.45, 1.8, .arrive)
        let chin = -4 * span(time, 1.75, 2.15)
        let blink = max(0, 1 - abs(time - 2) / 0.09)
        let seat = CGPoint(x: 55, y: 125)
        func sit(_ shape: MotionOutline) -> MotionOutline {
            place(shape, pivot: seat, at: seat, degrees: chin)
        }
        return [
            MotionPiece(outline: sit(combed(Drawn.bustRough, Drawn.bust, time))),
            MotionPiece(
                outline: sit(mix(Drawn.bandanaFolded, Drawn.bandana, tied)),
                ink: .accent,
                isApart: true,
                opacity: span(time, 1.45, 1.55, .arrive)
            ),
            MotionPiece(outline: sit(combed(Drawn.earRough, Drawn.ear, time)), isApart: true),
            MotionPiece(outline: sit(eye(77, 40, closed: blink)), ink: .paper),
        ]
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
            Drawn.pad,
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
