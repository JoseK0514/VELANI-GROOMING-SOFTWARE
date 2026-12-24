import SwiftUI

/// The app's "working on it" mark: a paw whose toes light up one after
/// another, then the pad. It stands still when Reduce Motion is on.
///
/// It is decoration. The words beside it say what is happening, so screen
/// readers skip the paw and read the words.
struct PawProgress: View {
    /// The side of the paw at the standard text size. It grows with the person's text size.
    var size: CGFloat = 22

    @ScaledMetric(relativeTo: .body) private var textScale: CGFloat = 1
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion)) { timeline in
            let time = timeline.date.timeIntervalSinceReferenceDate
            let still = reduceMotion
            Canvas { context, canvasSize in
                let scale = min(canvasSize.width, canvasSize.height) / PawAnimation.box
                let fit = CGAffineTransform(scaleX: scale, y: scale)
                for (index, part) in PawAnimation.parts.enumerated() {
                    var layer = context
                    layer.opacity = still ? PawAnimation.stillOpacity : PawAnimation.opacity(part: index, time: time)
                    layer.fill(part.applying(fit), with: .foreground)
                }
            }
        }
        .frame(width: size * textScale, height: size * textScale)
        .accessibilityHidden(true)
    }
}

/// The paw's outline and timing, kept apart from the view so tests can check them.
enum PawAnimation {
    /// The paw is drawn in a square this many units wide.
    static let box: CGFloat = 24
    /// One full pass over the toes and the pad, in seconds.
    static let period: Double = 1.2
    /// When each part starts to light up, in seconds. Four toes, then the pad.
    static let delays: [Double] = [0, 0.12, 0.24, 0.36, 0.5]
    static let dimOpacity: Double = 0.25
    static let stillOpacity: Double = 0.8

    /// How visible a part is at a moment: dim, a quick rise to full, a slow fall.
    static func opacity(part: Int, time: Double) -> Double {
        let delay = delays[part % delays.count]
        var phase = (time - delay).truncatingRemainder(dividingBy: period) / period
        if phase < 0 { phase += 1 }
        let rise = 0.3
        let amount = phase < rise ? ease(phase / rise) : 1 - ease((phase - rise) / (1 - rise))
        return dimOpacity + (1 - dimOpacity) * amount
    }

    private static func ease(_ x: Double) -> Double {
        x * x * (3 - 2 * x)
    }

    /// Four toes from left to right, then the pad.
    static var parts: [Path] {
        let toes = [
            CGRect(x: 3.5, y: 8.7, width: 3.8, height: 4.6),
            CGRect(x: 7.5, y: 3.7, width: 4, height: 5),
            CGRect(x: 12.5, y: 3.7, width: 4, height: 5),
            CGRect(x: 16.7, y: 8.7, width: 3.8, height: 4.6),
        ].map { Path(ellipseIn: $0) }

        var pad = Path()
        pad.move(to: CGPoint(x: 12, y: 11.6))
        pad.addCurve(to: CGPoint(x: 6.3, y: 17), control1: CGPoint(x: 9, y: 11.6), control2: CGPoint(x: 6.3, y: 14.5))
        pad.addCurve(to: CGPoint(x: 9.3, y: 19.8), control1: CGPoint(x: 6.3, y: 18.8), control2: CGPoint(x: 7.7, y: 19.8))
        pad.addCurve(to: CGPoint(x: 12, y: 19.3), control1: CGPoint(x: 10.5, y: 19.8), control2: CGPoint(x: 11.1, y: 19.3))
        pad.addCurve(to: CGPoint(x: 14.7, y: 19.8), control1: CGPoint(x: 12.9, y: 19.3), control2: CGPoint(x: 13.5, y: 19.8))
        pad.addCurve(to: CGPoint(x: 17.7, y: 17), control1: CGPoint(x: 16.3, y: 19.8), control2: CGPoint(x: 17.7, y: 18.8))
        pad.addCurve(to: CGPoint(x: 12, y: 11.6), control1: CGPoint(x: 17.7, y: 14.5), control2: CGPoint(x: 15, y: 11.6))
        pad.closeSubpath()

        return toes + [pad]
    }
}
