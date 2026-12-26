import Foundation
import Testing
@testable import VelaniGroom

/// The same cases as the web's `tests/signatureInk.test.ts`.
@Suite("The ink of a signature")
struct SignatureInkTests {
    typealias Place = (CGFloat, CGFloat)

    private static let wide = CGSize(width: 448, height: 176)
    private static let narrow = CGSize(width: 288, height: 176)
    /// Ink stops this far from the edge, so all of its thickness is on the pad.
    private static let edge = SignatureInk.thickness / 2

    private static func line(_ places: [Place], in ink: inout SignatureInk, on pad: CGSize = wide) {
        ink.start(at: CGPoint(x: places[0].0, y: places[0].1), on: pad)
        for (x, y) in places.dropFirst() { ink.move(to: CGPoint(x: x, y: y)) }
        ink.end()
    }

    private static func drawn(_ lines: [[Place]]) -> SignatureInk {
        var ink = SignatureInk()
        for places in lines { line(places, in: &ink) }
        return ink
    }

    /// Where the ink of each line lies on a pad of this size.
    private static func shown(_ ink: SignatureInk, on pad: CGSize = wide) -> [CGRect] {
        let view = ink.view(on: pad)
        return ink.lines.map { line in
            let points = SignatureInk.smooth(line).map { CGPoint(x: ($0.x - view.x) * view.scale, y: ($0.y - view.y) * view.scale) }
            let (xs, ys) = (points.map(\.x), points.map(\.y))
            return CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)
        }
    }

    private static func longest(_ ink: SignatureInk, on pad: CGSize = wide) -> CGFloat {
        shown(ink, on: pad).map { hypot($0.width, $0.height) }.max() ?? 0
    }

    private static func isClose(_ one: CGFloat, _ other: CGFloat) -> Bool { abs(one - other) < 0.001 }

    // MARK: One line drawn on purpose

    enum Small: CaseIterable, Sendable {
        case tap, tremble, tooShort, dots, shortLines, sharpTurn

        var lines: [[Place]] {
            switch self {
            case .tap: [[(50, 50)]]
            case .tremble: [(0..<200).map { (CGFloat(50 + $0 % 5), CGFloat(50 + $0 % 3)) }]
            case .tooShort: [[(50, 50), (73, 50)]]
            case .dots: [[(10, 50)], [(60, 50)], [(110, 50)], [(160, 50)]]
            case .shortLines: [[(50, 50), (65, 50)], [(70, 50), (85, 50)], [(90, 50), (105, 50)]]
            case .sharpTurn: [[(50, 50), (74, 50), (50, 50)]]
            }
        }
    }

    @Test("A tap, a finger that rests, 23 points, dots and short lines that would add up are not a signature", arguments: Small.allCases)
    func tooSmall(_ small: Small) {
        #expect(Self.drawn(small.lines).mark == .tooSmall)
    }

    enum Simple: CaseIterable, Sendable {
        case line, oddPlaces, cross, initial, loop, afterDot, beforeDot

        var lines: [[Place]] {
            switch self {
            case .line: [[(50, 50), (74, 50)]]
            case .oddPlaces: [[(74.3, 50.7), (98.3, 50.7)]]
            case .cross: [[(50, 50), (70, 70)], [(70, 50), (50, 70)]]
            case .initial: [[(50, 80), (50, 50), (60, 65), (70, 50), (70, 80)]]
            case .loop: [[(50, 50), (70, 45), (70, 65), (50, 65), (50, 50)]]
            case .afterDot: [[(50, 50)], [(50, 60), (50, 90)]]
            case .beforeDot: [[(50, 60), (50, 90)], [(80, 50)]]
            }
        }
    }

    @Test("24 points with only two samples, an X, an initial and a small loop are a signature", arguments: Simple.allCases)
    func simple(_ simple: Simple) {
        let ink = Self.drawn(simple.lines)
        #expect(ink.mark == .signed)
        #expect(Self.longest(ink) >= 23.999)
    }

    @Test("The ink reaches the place where the finger was lifted, and nothing is marked before that")
    func reaches() {
        let shown = Self.shown(Self.drawn([[(50, 50), (74, 50)]]))
        #expect(shown[0].minX == 50)
        #expect(shown[0].maxX == 74)
        var ink = SignatureInk()
        ink.start(at: CGPoint(x: 10, y: 10), on: Self.wide)
        #expect(ink.mark == .empty)
        #expect(ink.isWriting)
    }

    // MARK: Only ink on the pad counts

    enum Edge: CaseIterable, Sendable {
        case left, right, top, bottom

        /// A line that has this many points on the pad, and then leaves it.
        func leaving(after room: CGFloat) -> [Place] {
            switch self {
            case .left: [(room, 80), (-60, 80)]
            case .right: [(448 - room, 80), (520, 80)]
            case .top: [(200, room), (200, -60)]
            case .bottom: [(200, 176 - room), (200, 240)]
            }
        }
    }

    @Test("What was drawn past an edge does not count, and 24 points that end at the edge do", arguments: Edge.allCases)
    func edge(_ edge: Edge) {
        let short = Self.drawn([edge.leaving(after: 4)])
        #expect(short.mark == .tooSmall)
        #expect(Self.longest(short) < 6)
        let long = Self.drawn([edge.leaving(after: 24 + Self.edge)])
        #expect(long.mark == .signed)
        #expect(Self.isClose(Self.longest(long), 24))
    }

    @Test("A finger that comes back starts another line, and the two are not added")
    func comesBack() {
        let ink = Self.drawn([[(15, 80), (-40, 80), (-40, 120), (15, 120)]])
        #expect(ink.lines.count == 2)
        #expect(ink.mark == .tooSmall)
        #expect(Self.shown(ink).allSatisfy { $0.minX >= Self.edge })
    }

    @Test("A quick step that crosses the pad shows, and a touch on the border belongs to the pad")
    func crosses() throws {
        let ink = Self.drawn([[(10, 170), (-20, 100), (500, 100)]])
        #expect(ink.mark == .signed)
        let last = try #require(Self.shown(ink).last)
        #expect(last.minX == Self.edge)
        #expect(last.maxX == 448 - Self.edge)
        #expect(Self.drawn([[(-1, 177)]]).lines == [[CGPoint(x: Self.edge, y: 176 - Self.edge)]])
    }

    // MARK: One finger draws one line

    @Test("A second finger starts no line and does not stretch the first")
    func secondFinger() {
        var ink = SignatureInk()
        ink.start(at: CGPoint(x: 50, y: 50), on: Self.wide)
        ink.start(at: CGPoint(x: 200, y: 50), on: Self.wide)
        ink.end()
        #expect(ink.lines.count == 1)
        #expect(ink.mark == .tooSmall)
    }

    @Test("A line that was taken away leaves nothing")
    func takenAway() {
        var ink = Self.drawn([[(50, 50)]])
        ink.start(at: CGPoint(x: 60, y: 60), on: Self.wide)
        ink.move(to: CGPoint(x: 160, y: 60))
        ink.cancel()
        #expect(!ink.isWriting)
        ink.move(to: CGPoint(x: 300, y: 60))
        ink.end()
        #expect(ink.lines.count == 1)
        #expect(ink.mark == .tooSmall)
    }

    // MARK: The pad changes its size

    @Test("A narrower pad shows the whole signature, as large as before when it fits, and a wide one the same as before")
    func narrower() {
        let ink = Self.drawn([[(330, 80), (427, 60)]])
        let before = Self.shown(ink)
        #expect(ink.view(on: Self.narrow).scale == 1)
        let shown = Self.shown(ink, on: Self.narrow)[0]
        #expect(shown.minX >= Self.edge)
        #expect(shown.maxX <= 288 - Self.edge)
        #expect(Self.isClose(Self.longest(ink, on: Self.narrow), Self.longest(ink)))
        #expect(Self.shown(ink) == before)
    }

    @Test("It is drawn smaller only when it is larger than the pad")
    func larger() {
        let shown = Self.shown(Self.drawn([[(10, 20), (440, 160)]]), on: Self.narrow)[0]
        #expect(Self.isClose(shown.minX, Self.edge))
        #expect(Self.isClose(shown.maxX, 288 - Self.edge))
        #expect(shown.minY >= Self.edge)
        #expect(shown.maxY <= 176 - Self.edge)
    }

    @Test("It stays a signature that is seen when a dot is added on the narrower pad")
    func dotAfter() {
        var ink = Self.drawn([[(330, 80), (427, 60)]])
        Self.line([(20, 20)], in: &ink, on: Self.narrow)
        #expect(ink.lines.count == 2)
        #expect(ink.mark == .signed)
        #expect(Self.longest(ink, on: Self.narrow) > 90)
        #expect(Self.shown(ink, on: Self.narrow)[1].origin == CGPoint(x: 20, y: 20))
    }

    @Test("The drawing keeps its place under the finger while a line is added on the narrower pad")
    func keepsPlace() {
        var ink = Self.drawn([[(10, 20), (440, 160)]])
        ink.start(at: CGPoint(x: 30, y: 30), on: Self.narrow)
        let before = ink.view(on: Self.narrow)
        ink.move(to: CGPoint(x: 280, y: 170))
        ink.move(to: CGPoint(x: 400, y: 300))
        ink.end()
        let after = ink.view(on: Self.narrow)
        #expect(Self.isClose(after.x, before.x))
        #expect(Self.isClose(after.y, before.y))
        #expect(Self.isClose(after.scale, before.scale))
    }

    @Test("A new line needs the same 24 points under the finger when the drawing is shown smaller")
    func sameReach() {
        var ink = Self.drawn([[(1, 80)], [(447, 80)]])
        Self.line([(50, 50), (73, 50)], in: &ink, on: Self.narrow)
        #expect(ink.mark == .tooSmall)
        Self.line([(50, 100), (74, 100)], in: &ink, on: Self.narrow)
        #expect(ink.mark == .signed)
    }
}
