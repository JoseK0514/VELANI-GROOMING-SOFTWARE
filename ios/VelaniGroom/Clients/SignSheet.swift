import SwiftUI

/// The client reads the salon's own words in their language, then signs here or on paper.
struct SignSheet: View {
    let model: ClientModel
    @State private var signing: SigningModel
    @State private var done: String?

    init(model: ClientModel, agreement: AgreementToSign, done: String? = nil) {
        self.model = model
        _signing = State(initialValue: SigningModel(
            session: model.session, salon: model.salon, agreement: agreement, contact: model.primary, redraw: PhotoDrawing.jpeg
        ))
        _done = State(initialValue: done)
    }

    private var language: Binding<AppLanguage> {
        Binding { signing.language } set: { signing.choose(language: $0) }
    }

    var body: some View {
        ClientsSheet(
            title: signing.agreement.name.text(in: signing.language),
            action: String(localized: "Save the signature"),
            canAct: signing.canSave,
            progress: signing.file.progress(.signing),
            warning: missing,
            info: ScreenInfo(title: String(localized: "About signing"), items: [
                .init(text: String(localized: "Sign with a finger. If that is hard, sign on paper and add a photo of it.")),
            ]),
            done: done,
            showing: signing.method == .onDevice && signing.drawn.problem != nil ? SignatureField.notKept : nil,
            onAct: save
        ) {
            ClientsLanguage(title: "The client reads it in", chosen: language)
            Text(words)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(Metrics.space16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            ClientsChoice("Who signs", model.contacts.map(\.id), name: { id in model.contacts.first { $0.id == id }?.name ?? "" }, chosen: signing.contact?.id) { id in
                if let other = model.contacts.first(where: { $0.id == id }) { signing.choose(contact: other) }
            }
            ClientsChoice("How they sign", SignatureMethod.allCases, name: name, chosen: signing.method) { signing.choose(method: $0) }
            // Another person or another language begins with an empty pad and no photo.
            Group {
                if signing.method == .onDevice { SignatureField(signing: signing) } else { ClientsFileField(model: signing.paper, label: "The signed paper") }
            }
            .id(signing.turn)
        }
        .motion(Motion.noticeIn, value: signing.method)
    }

    /// What Save waits for. The pad is under the words of the agreement, so this also says to go on.
    private var missing: String? {
        guard done == nil, !signing.file.isBusy, !signing.canSave, signing.contact != nil else { return nil }
        switch signing.method {
        case .onDevice: return signing.mark == .signed ? nil : String(localized: "Sign on the pad to save.")
        case .paper: return signing.paper.file == nil ? String(localized: "Add a photo of the signed paper to save.") : nil
        }
    }

    /// The salon's own text, marked with its language so VoiceOver reads it in that voice.
    private var words: AttributedString {
        var words = AttributedString(signing.agreement.text.text(in: signing.language))
        words.languageIdentifier = signing.language.rawValue
        return words
    }

    private func name(_ method: SignatureMethod) -> String {
        switch method {
        case .onDevice: String(localized: "On this screen")
        case .paper: String(localized: "On paper, with a photo of it")
        }
    }

    private func save() async {
        guard let name = await signing.save(for: model.clientId) else { return }
        done = String(localized: "Signed by \(name)")
        model.tookSignature()
    }
}

/// The pad with the name of who signs, and what is missing after a mark that is too small.
struct SignatureField: View {
    let signing: SigningModel

    /// Marks the note, so the sheet brings it out from under its button.
    static let notKept = "notKept"

    var body: some View {
        let drawn = signing.drawn
        let failure = drawn.problem == nil ? nil : Notice(
            head: String(localized: "The signature was not kept."),
            detail: String(localized: "Clear the pad and sign again.")
        )
        let isLocked = drawn.step == .sending || drawn.step == .saving || drawn.step == .saved
        VStack(alignment: .leading, spacing: Metrics.space8) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                FieldTitle("Signature of \(signing.contact?.name ?? "")")
                Spacer(minLength: 0)
                ClientsLink("Clear", action: signing.clearPad)
                    .disabled(signing.mark == .empty || isLocked || signing.isWriting)
            }
            SignaturePad(ink: signing.ink, isLocked: isLocked, onStart: signing.startLine) { ink, picture in
                signing.endLine(ink)
                Task { await signing.keep(picture, of: ink) }
            }
            .frame(height: 176)
            .overlay(alignment: .bottom) { hint }
            .clipShape(RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous)
                    .strokeBorder(Palette.separator.color)
            }
            .accessibilityElement()
            .accessibilityLabel(name)
            .accessibilityHint("Sign with a finger. If that is hard, sign on paper and add a photo of it.")
            .accessibilityAddTraits(.allowsDirectInteraction)
            // Said when the pad is signed, when a mark is too small, and when the pad is cleared. Not for every line.
            .speaks(spoken)
            if let failure {
                StatusNote(.failed, notice: failure)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView(as: Self.notKept)
                    .transition(.arriving)
            }
        }
        .motion(Motion.noticeIn, value: failure)
        .announces(failure)
    }

    /// On the pad, so nothing moves under the finger. It is not part of the picture, and it leaves while the person writes.
    @ViewBuilder private var hint: some View {
        if signing.mark == .tooSmall, !signing.isWriting {
            Text("Draw a line to sign. A dot is not enough.")
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Metrics.space16)
                .padding(.bottom, Metrics.space12)
                // The pad is white paper in the dark too.
                .environment(\.colorScheme, .light)
                .allowsHitTesting(false)
        }
    }

    private var name: Text {
        switch signing.mark {
        case .empty: Text("Signature pad, empty")
        case .tooSmall: Text("Signature pad, not signed yet")
        case .signed: Text("Signature pad, signed")
        }
    }

    private var spoken: String {
        switch signing.mark {
        case .empty: String(localized: "Signature pad, empty")
        case .tooSmall: String(localized: "Draw a line to sign. A dot is not enough.")
        case .signed: String(localized: "Signature pad, signed")
        }
    }
}

/// White paper to sign on with a finger. The page behind it does not scroll
/// while the finger writes.
private struct SignaturePad: UIViewRepresentable {
    let ink: SignatureInk
    let isLocked: Bool
    let onStart: () -> Void
    let onEnd: (SignatureInk, Data) -> Void

    func makeUIView(context: Context) -> SignaturePaper { SignaturePaper() }

    func updateUIView(_ paper: SignaturePaper, context: Context) {
        paper.isUserInteractionEnabled = !isLocked
        paper.onStart = onStart
        paper.onEnd = onEnd
        // A page that reads itself again does not wipe a line that is being written.
        if !paper.ink.isWriting, paper.ink != ink { paper.ink = ink }
    }
}

final class SignaturePaper: UIView {
    var ink = SignatureInk() { didSet { setNeedsDisplay() } }
    var onStart: () -> Void = {}
    var onEnd: (SignatureInk, Data) -> Void = { _, _ in }
    /// The one finger that is drawing. Any other that touches the pad meanwhile leaves no ink.
    private var writer: UITouch?

    override init(frame: CGRect) {
        super.init(frame: frame)
        // The picture is white paper with black ink in the dark too.
        backgroundColor = .white
        contentMode = .redraw
        isMultipleTouchEnabled = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    /// Keeps the page from scrolling and the sheet from closing under the finger that signs.
    override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool { false }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard writer == nil, let touch = touches.first else { return }
        writer = touch
        ink.start(at: touch.location(in: self), on: bounds.size)
        onStart()
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let writer, touches.contains(writer) else { return }
        follow(writer, event)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let writer, touches.contains(writer) else { return }
        // The last place counts too, so the ink ends where the finger did.
        follow(writer, event)
        self.writer = nil
        ink.end()
        onEnd(ink, picture())
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let writer, touches.contains(writer) else { return }
        self.writer = nil
        ink.cancel()
        onEnd(ink, picture())
    }

    override func draw(_ rect: CGRect) { paint() }

    /// The picture of what the pad shows now.
    func picture() -> Data {
        UIGraphicsImageRenderer(bounds: bounds).pngData { _ in paint() }
    }

    private func follow(_ touch: UITouch, _ event: UIEvent?) {
        var moved = ink
        for part in event?.coalescedTouches(for: touch) ?? [touch] { moved.move(to: part.location(in: self)) }
        ink = moved
    }

    private func paint() {
        UIColor.white.setFill()
        UIBezierPath(rect: bounds).fill()
        UIColor.black.setStroke()
        let view = ink.view(on: bounds.size)
        for line in ink.lines { path(SignatureInk.smooth(line), view).stroke() }
    }

    /// The ink that was measured, and nothing else. A single touch is a dot.
    private func path(_ points: [CGPoint], _ view: SignatureInk.View) -> UIBezierPath {
        let path = UIBezierPath()
        path.lineWidth = SignatureInk.thickness
        path.lineCapStyle = .round
        path.lineJoinStyle = .round
        let shown = points.map { CGPoint(x: ($0.x - view.x) * view.scale, y: ($0.y - view.y) * view.scale) }
        guard let first = shown.first else { return path }
        path.move(to: first)
        for point in shown.dropFirst() { path.addLine(to: point) }
        if shown.count == 1 { path.addLine(to: CGPoint(x: first.x + 0.1, y: first.y)) }
        return path
    }
}
