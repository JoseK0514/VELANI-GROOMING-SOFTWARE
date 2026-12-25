import SwiftUI

/// A drawn moment: it plays once when it appears, stops, and then costs
/// nothing. With Reduce Motion on it fades in on its last frame. It is
/// decoration: put words beside it.
struct MotionDrawing: View {
    let box: CGRect
    let width: CGFloat
    let seconds: Double
    var plays = true
    /// Holds one instant, in seconds. For pictures.
    var at: Double?
    var paper: Color = Palette.screen.color
    let drawing: @Sendable (Double) -> [MotionPiece]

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
            let pieces = drawing(time)
            Canvas { context, size in
                draw(pieces, in: context, size: size)
            }
            .onChange(of: time >= seconds) { _, isAtEnd in
                if isAtEnd { isOver = true }
            }
        }
        .frame(width: width, height: width * box.height / box.width)
        .opacity(waitsToFade ? 0 : 1)
        .accessibilityHidden(true)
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

    private func draw(_ pieces: [MotionPiece], in context: GraphicsContext, size: CGSize) {
        let scale = size.width / box.width
        let fit = CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: -box.minX, y: -box.minY)
        // The narrowest line of page between two parts, so it holds at small sizes.
        let gap = max(2.6 * scale, 1.4)
        for piece in pieces where piece.opacity > 0 {
            var layer = context
            layer.opacity = piece.opacity
            let path = piece.outline.path(isClosed: !piece.isLine).applying(fit)
            if piece.isLine {
                layer.stroke(path, with: .color(paper), style: StrokeStyle(lineWidth: gap, lineCap: .round))
                continue
            }
            if piece.isApart {
                layer.stroke(path, with: .color(paper), style: StrokeStyle(lineWidth: gap * 2, lineJoin: .round))
            }
            switch piece.ink {
            case .ink: layer.fill(path, with: .foreground)
            case .paper: layer.fill(path, with: .color(paper))
            case .accent: layer.fill(path, with: .color(Palette.brand.color))
            }
        }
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

/// One pet's head, still. For the place of a pet that has no photo.
struct PetHead: View {
    var species: MotionSpecies = .dog
    var width: CGFloat = 40
    /// The color behind it, which shows in the lines between its parts.
    var paper: Color = Palette.card.color

    var body: some View {
        MotionDrawing(
            box: species == .cat ? MotionDrawings.Box.catHead : MotionDrawings.Box.dogHead,
            width: width,
            seconds: 0,
            plays: false,
            paper: paper,
            drawing: { [species = self.species] _ in MotionDrawings.petHead(species) }
        )
        .foregroundStyle(Palette.text.color)
    }
}

/// The day is empty: the pet lies down and closes its eyes.
struct SettledPet: View {
    var species: MotionSpecies = .dog
    var width: CGFloat = 164
    var plays = true
    var at: Double?
    var paper: Color = Palette.screen.color

    var body: some View {
        MotionDrawing(
            box: MotionDrawings.Box.settledPet,
            width: width,
            seconds: Motion.Length.settledPet,
            plays: plays,
            at: at,
            paper: paper,
            drawing: { [species = self.species] time in MotionDrawings.settledPet(time, species) }
        )
        .foregroundStyle(Palette.text.color)
    }
}

/// The last pet of the day walks out to the right. The space it crossed stays, empty.
struct HomewardPet: View {
    var species: MotionSpecies = .dog
    var width: CGFloat = 150
    var plays = true
    var at: Double?
    var paper: Color = Palette.screen.color

    var body: some View {
        MotionDrawing(
            box: MotionDrawings.Box.homewardPet,
            width: width,
            seconds: Motion.Length.homewardPet,
            plays: plays,
            at: at,
            paper: paper,
            drawing: { [species = self.species] time in MotionDrawings.homewardPet(time, species) }
        )
        .foregroundStyle(Palette.text.color)
        // It leaves past an edge that is not there, so it does not look cut off.
        .mask {
            HStack(spacing: 0) {
                Rectangle()
                LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: 28)
            }
        }
    }
}

/// The first sign-in: a scruffy dog is combed smooth and gets its bandana.
struct FirstBrush: View {
    var width: CGFloat = 112
    var plays = true
    var at: Double?
    var paper: Color = Palette.screen.color

    var body: some View {
        MotionDrawing(
            box: MotionDrawings.Box.firstBrush,
            width: width,
            seconds: Motion.Length.firstBrush,
            plays: plays,
            at: at,
            paper: paper,
            drawing: { time in MotionDrawings.firstBrush(time) }
        )
        .foregroundStyle(Palette.text.color)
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
                MotionDrawing(
                    box: MotionDrawings.Box.pawCheck,
                    width: size * textScale,
                    seconds: Motion.Length.pawCheck,
                    plays: plays ?? hasWorked,
                    at: at,
                    drawing: { time in MotionDrawings.pawCheck(time) }
                )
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
