import Foundation

/// The ink of one signature.
///
/// What is drawn, what is measured and what is saved are the same lines. A
/// finger that leaves the pad leaves no ink outside it, and a pad that changes
/// its size shows the whole drawing. The same rules as the web's
/// `signatureInk.ts`.
struct SignatureInk: Equatable {
    /// What stands on the pad: nothing, marks too small to be a signature, or a signature.
    enum Mark {
        case empty, tooSmall, signed
    }

    /// Where the pad looks at the drawing: the corner it starts at, and how large it draws it.
    struct View: Equatable {
        var x: CGFloat = 0
        var y: CGFloat = 0
        var scale: CGFloat = 1

        func placed(_ point: CGPoint) -> CGPoint {
            CGPoint(x: x + point.x / scale, y: y + point.y / scale)
        }
    }

    /// How far one line has to reach, in points, to be meant as a signature. An
    /// X or an initial does; a tap or a hand that rests does not.
    static let shortestLine: CGFloat = 24

    /// How thick the ink is, in points. All of it stays on the pad, so a line
    /// that ends at the edge is not cut along its side.
    static let thickness: CGFloat = 2.5
    private static let edge = thickness / 2

    private(set) var lines: [[CGPoint]] = []
    private var isSigned = false
    private var writing: Writing?

    /// The line one finger is drawing now.
    private struct Writing: Equatable {
        /// The lines from here on are its own. A finger that leaves the pad and comes back starts another.
        let first: Int
        var last: CGPoint
        let view: View
        let box: Box
    }

    /// What the lines that were finished add up to.
    var mark: Mark {
        if isSigned { return .signed }
        return (writing?.first ?? lines.count) == 0 ? .empty : .tooSmall
    }

    var isWriting: Bool { writing != nil }

    mutating func start(at place: CGPoint, on pad: CGSize) {
        guard writing == nil else { return }
        let view = view(on: pad)
        let corner = view.placed(CGPoint(x: Self.edge, y: Self.edge))
        let end = view.placed(CGPoint(x: pad.width - Self.edge, y: pad.height - Self.edge))
        let box = Box(left: corner.x, top: corner.y, right: end.x, bottom: end.y)
        let from = view.placed(place)
        // A touch on the very edge belongs to the pad.
        let point = CGPoint(x: min(max(from.x, box.left), box.right), y: min(max(from.y, box.top), box.bottom))
        writing = Writing(first: lines.count, last: point, view: view, box: box)
        lines.append([point])
    }

    mutating func move(to place: CGPoint) {
        guard let writing else { return }
        let from = writing.last
        let to = writing.view.placed(place)
        if to == from { return }
        self.writing?.last = to
        guard let part = writing.box.part(from, to) else { return }
        if part.enters == from { lines[lines.count - 1].append(part.leaves) } else { lines.append([part.enters, part.leaves]) }
    }

    /// The finger was lifted. One line of it that reaches far enough is a
    /// signature, and short ones do not add up.
    mutating func end() {
        guard let writing else { return }
        self.writing = nil
        if lines[writing.first...].contains(where: { Self.reach($0) * writing.view.scale >= Self.shortestLine - 0.001 }) { isSigned = true }
    }

    /// The system took the finger away, so what it drew does not count.
    mutating func cancel() {
        guard let writing else { return }
        self.writing = nil
        lines.removeSubrange(writing.first...)
    }

    /// How a pad of this size shows the drawing: as it was drawn when that fits.
    /// On a smaller pad it moves over first, and is drawn smaller only when it
    /// is larger than the pad itself.
    func view(on pad: CGSize) -> View {
        guard let box = Box(around: lines.joined()) else { return View() }
        let room = CGSize(width: pad.width - Self.thickness, height: pad.height - Self.thickness)
        let scale = min(1, room.width / max(box.right - box.left, 1), room.height / max(box.bottom - box.top, 1))
        guard scale > 0 else { return View() }
        return View(
            x: max(0, box.right - (pad.width - Self.edge) / scale),
            y: max(0, box.bottom - (pad.height - Self.edge) / scale),
            scale: scale
        )
    }

    /// The points of the ink itself: a smooth line that starts and ends where the finger did. A single touch is a dot.
    static func smooth(_ line: [CGPoint]) -> [CGPoint] {
        guard let first = line.first, let last = line.last, line.count > 1 else { return line }
        let steps = 8
        var ink = [first]
        for (bend, next) in zip(line, line.dropFirst()) {
            let start = ink[ink.count - 1]
            let end = CGPoint(x: (bend.x + next.x) / 2, y: (bend.y + next.y) / 2)
            for step in 1...steps {
                let share = CGFloat(step) / CGFloat(steps)
                let rest = 1 - share
                ink.append(CGPoint(
                    x: rest * rest * start.x + 2 * rest * share * bend.x + share * share * end.x,
                    y: rest * rest * start.y + 2 * rest * share * bend.y + share * share * end.y
                ))
            }
        }
        ink.append(last)
        return ink
    }

    /// How far apart the ends of the space the ink covers are. A trembling finger
    /// draws a long line in one place, and that stays small.
    private static func reach(_ line: [CGPoint]) -> CGFloat {
        guard let box = Box(around: smooth(line)) else { return 0 }
        return hypot(box.right - box.left, box.bottom - box.top)
    }
}

private struct Box: Equatable {
    var left: CGFloat
    var top: CGFloat
    var right: CGFloat
    var bottom: CGFloat

    init(left: CGFloat, top: CGFloat, right: CGFloat, bottom: CGFloat) {
        (self.left, self.top, self.right, self.bottom) = (left, top, right, bottom)
    }

    /// The space some points cover. Nil when there is none.
    init?(around points: some Sequence<CGPoint>) {
        self.init(left: .infinity, top: .infinity, right: -.infinity, bottom: -.infinity)
        for point in points {
            left = min(left, point.x)
            top = min(top, point.y)
            right = max(right, point.x)
            bottom = max(bottom, point.y)
        }
        if left > right { return nil }
    }

    /// The part of a straight step that lies in the box, from where it enters to where it leaves.
    func part(_ from: CGPoint, _ to: CGPoint) -> (enters: CGPoint, leaves: CGPoint)? {
        let (dx, dy) = (to.x - from.x, to.y - from.y)
        var (start, end) = (CGFloat(0), CGFloat(1))
        for (step, room) in [(-dx, from.x - left), (dx, right - from.x), (-dy, from.y - top), (dy, bottom - from.y)] {
            if step == 0 {
                if room < 0 { return nil }
            } else if step < 0 {
                start = max(start, room / step)
            } else {
                end = min(end, room / step)
            }
        }
        if start > end { return nil }
        func at(_ share: CGFloat) -> CGPoint {
            share == 0 ? from : share == 1 ? to : CGPoint(x: from.x + dx * share, y: from.y + dy * share)
        }
        return (at(start), at(end))
    }
}
