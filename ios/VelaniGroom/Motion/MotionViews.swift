import SwiftUI

/// A moment: it plays once when it appears, stops, and then costs nothing. The
/// content gets the seconds that have played. With Reduce Motion on it fades in
/// at its end. It is decoration: put words beside it.
struct MotionPlayer<Content: View>: View {
    let seconds: Double
    var plays = true
    /// Holds one instant, in seconds. For pictures.
    var at: Double?
    @ViewBuilder let content: (Double) -> Content

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var clock = MotionClock()
    @State private var isOver = false
    @State private var isShown = false

    private var moves: Bool { plays && at == nil && !reduceMotion && !isOver }
    private var waitsToFade: Bool { plays && at == nil && reduceMotion && !isShown }

    var body: some View {
        TimelineView(.animation(paused: !moves)) { timeline in
            let time = instant(timeline.date)
            content(time)
                .onChange(of: time >= seconds) { _, isAtEnd in
                    if isAtEnd { isOver = true }
                }
        }
        .opacity(waitsToFade ? 0 : 1)
        .onAppear {
            withAnimation(Motion.fade.animation) { isShown = true }
        }
        .onDisappear { isOver = true }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { isOver = true }
        }
    }

    private func instant(_ now: Date) -> Double {
        if let at { return at }
        guard moves else { return seconds }
        return min(seconds, clock.read(now))
    }
}

/// The paw closing into a check, in the color of the text around it.
private struct ClosingPaw: View {
    let width: CGFloat
    let plays: Bool
    var at: Double?

    var body: some View {
        MotionPlayer(seconds: Motion.Length.pawCheck, plays: plays, at: at) { time in
            let pieces = MotionDrawings.pawCheck(time)
            Canvas { context, size in
                let scale = size.width / MotionDrawings.pawBox.width
                let fit = CGAffineTransform(scaleX: scale, y: scale)
                for piece in pieces {
                    var layer = context
                    layer.opacity = piece.opacity
                    layer.fill(piece.outline.path().applying(fit), with: .foreground)
                }
            }
        }
        .frame(width: width, height: width)
        .accessibilityHidden(true)
    }
}

extension MotionOutline {
    func path(isClosed: Bool = true) -> Path {
        var path = Path()
        guard count >= 2 else { return path }
        path.move(to: CGPoint(x: self[0], y: self[1]))
        for index in stride(from: 2, to: count - 5, by: 6) {
            path.addCurve(
                to: CGPoint(x: self[index + 4], y: self[index + 5]),
                control1: CGPoint(x: self[index], y: self[index + 1]),
                control2: CGPoint(x: self[index + 2], y: self[index + 3])
            )
        }
        if isClosed { path.closeSubpath() }
        return path
    }
}

/// Draws a rare moment and remembers that it was shown. The content gets true
/// the first time, and false whenever the moment has played already. The answer
/// is there from the first draw and holds while the page stays open, so nothing
/// moves.
struct PlayedOnce<Content: View>: View {
    let moment: Motion.Rare
    let whose: String
    let when: String
    let defaults: UserDefaults
    let content: (Bool) -> Content

    init(
        _ moment: Motion.Rare,
        whose: String,
        when: String = "once",
        in defaults: UserDefaults,
        @ViewBuilder content: @escaping (Bool) -> Content
    ) {
        self.moment = moment
        self.whose = whose
        self.when = when
        self.defaults = defaults
        self.content = content
    }

    var body: some View {
        PlayedOnceFor(once: self, plays: Motion.isFirstTime(moment, whose: whose, when: when, in: defaults))
            .id("\(whose) \(when)")
    }
}

private struct PlayedOnceFor<Content: View>: View {
    let once: PlayedOnce<Content>
    /// Kept from the first draw, whatever is remembered later.
    @State var plays: Bool

    var body: some View {
        once.content(plays)
            .onAppear { Motion.markPlayed(once.moment, whose: once.whose, when: once.when, in: once.defaults) }
    }
}

/// The paw that works until the server answers, then closes into a check,
/// with the success tap in the hand. Set `isDone` only once the server has
/// confirmed. Keep one `PawCheck` on screen through both, so it can close.
struct PawCheck: View {
    let isDone: Bool
    var size: CGFloat = 22
    /// Says so where another part showed the paw. Without it, a check that was there from the start does not play.
    var plays: Bool?
    var at: Double?

    @ScaledMetric(relativeTo: .body) private var textScale: CGFloat = 1
    @State private var hasWorked = false

    var body: some View {
        Group {
            if isDone {
                ClosingPaw(width: size * textScale, plays: plays ?? hasWorked, at: at)
                .foregroundStyle(Palette.positive.color)
                // It starts on the paw that was there, so the two must not fade across.
                .transition(.identity)
            } else {
                PawProgress(size: size)
                    .onAppear { hasWorked = true }
                    .transition(.identity)
            }
        }
        .sensoryFeedback(.success, trigger: isDone) { before, now in !before && now }
    }
}

/// What is being saved and then what was saved, in the place of the button
/// that started it. The paw stays where it is while the words change beside it.
///
/// What was saved reads the same everywhere: a green check, the first sentence
/// in bold, and any more in the quieter color, as in `DoneNote`. It starts
/// where the words of the page start.
struct SavingLine: View {
    /// Both already in the person's language.
    let working: String
    let done: String
    /// What else there is to say once it is saved, after those words.
    var detail: String?
    let isDone: Bool
    var at: Double?

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            PawCheck(isDone: isDone, size: 20, at: at)
                .alignmentGuide(.firstTextBaseline) { mark in mark.height * 0.8 }
            // Both take up room, so the line is as wide as the longer one from the start. The old
            // words are nearly gone before the new ones show, so the two are never read as one.
            ZStack(alignment: .topLeading) {
                // An empty text has its baseline at the top and would lift the mark above the words.
                if !working.isEmpty {
                    Text(verbatim: working)
                        .opacity(isDone ? 0 : 1)
                        .animation(.linear(duration: isDone ? 0.08 : 0.12).delay(isDone ? 0 : 0.06), value: isDone)
                }
                if !spoken.isEmpty {
                    saved
                        .opacity(isDone ? 1 : 0)
                        .animation(.linear(duration: isDone ? 0.12 : 0.08).delay(isDone ? 0.06 : 0), value: isDone)
                }
            }
            .font(.body)
            .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Palette.secondaryText.color)
        .padding(.horizontal, Metrics.space4)
        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: isDone ? spoken : working))
        // The button it replaces is gone, so a person who does not see the line hears that the work began and how it ended.
        .onAppear {
            if !isDone, !working.isEmpty { AccessibilityNotification.Announcement(working).post() }
        }
        .onChange(of: isDone) { _, now in
            if now { AccessibilityNotification.Announcement(spoken).post() }
        }
    }

    private var spoken: String { [done, detail].compactMap(\.self).filter { !$0.isEmpty }.joined(separator: " ") }

    private var saved: Text {
        let head = Text(verbatim: done).fontWeight(.semibold).foregroundStyle(Palette.text.color)
        guard let detail else { return head }
        return Text("\(head) \(Text(verbatim: detail).foregroundStyle(Palette.secondaryText.color))")
    }
}

/// Short hairs along the bottom of a row are combed flat from left to right,
/// then fade. Nothing is drawn before or after, and nothing at all with
/// Reduce Motion on.
private struct CombedLine: View {
    /// Runs while the row travels and the line is combed after it.
    let clock: MotionClock?
    var at: Double?
    let ended: () -> Void

    var body: some View {
        TimelineView(.animation(paused: clock == nil)) { timeline in
            let time = at ?? clock.map { $0.read(timeline.date) - Motion.row.seconds } ?? Motion.Length.combedLine
            Canvas { context, size in
                guard time >= 0 else { return }
                let line = MotionDrawings.combedLine(time, width: size.width)
                guard line.opacity > 0 else { return }
                var path = Path()
                for hair in line.hairs { path.addPath(hair.path(isClosed: false)) }
                var layer = context
                layer.opacity = line.opacity
                layer.stroke(path, with: .color(Palette.brand.color), style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
            }
            .onChange(of: time >= Motion.Length.combedLine) { _, isAtEnd in
                if isAtEnd { ended() }
            }
        }
        .frame(height: MotionDrawings.combedLineHeight)
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

private struct Combed: ViewModifier {
    let isJustReady: Bool
    var at: Double?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var clock: MotionClock?

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                CombedLine(clock: clock, at: at, ended: { clock = nil })
            }
            // Also on the first look: a row that changes group is a new view there.
            .onChange(of: isJustReady, initial: true) { _, now in
                clock = now && at == nil && !reduceMotion ? MotionClock() : nil
            }
            .onDisappear { clock = nil }
    }
}

extension View {
    /// Combs a line along the bottom of a pet's row, once the row has arrived in its
    /// new group. Pass true only for a pet that became ready while the person was
    /// looking, never for one that was ready when the screen opened.
    func combed(when isJustReady: Bool, at: Double? = nil) -> some View {
        modifier(Combed(isJustReady: isJustReady, at: at))
    }
}
