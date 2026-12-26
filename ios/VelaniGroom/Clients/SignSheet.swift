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
            info: ScreenInfo(title: String(localized: "About signing"), items: [
                .init(text: String(localized: "Sign with a finger. If that is hard, sign on paper and add a photo of it.")),
            ]),
            done: done,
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
    @Bindable var signing: SigningModel

    var body: some View {
        let drawn = signing.drawn
        let isLocked = drawn.step == .sending || drawn.step == .saving || drawn.step == .saved
        VStack(alignment: .leading, spacing: Metrics.space8) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                FieldTitle("Signature of \(signing.contact?.name ?? "")")
                Spacer(minLength: 0)
                ClientsLink("Clear", action: signing.clearPad)
                    .disabled(signing.mark == .empty || isLocked)
            }
            SignaturePad(strokes: $signing.strokes, isWriting: $signing.isWriting, isLocked: isLocked) { picture in
                Task { await signing.keep(picture: picture) }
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
        }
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
    @Binding var strokes: [[CGPoint]]
    @Binding var isWriting: Bool
    let isLocked: Bool
    let onSigned: (Data) -> Void

    func makeUIView(context: Context) -> Paper { Paper() }

    func updateUIView(_ paper: Paper, context: Context) {
        paper.isUserInteractionEnabled = !isLocked
        paper.onChange = { strokes = $0 }
        paper.onWriting = { isWriting = $0 }
        paper.onSigned = onSigned
        // A page that reads itself again does not wipe a line that is being written.
        if !paper.isWriting, paper.strokes != strokes { paper.strokes = strokes }
    }

    final class Paper: UIView {
        var strokes: [[CGPoint]] = [] { didSet { setNeedsDisplay() } }
        var onChange: ([[CGPoint]]) -> Void = { _ in }
        var onSigned: (Data) -> Void = { _ in }
        var onWriting: (Bool) -> Void = { _ in }
        private(set) var isWriting = false { didSet { onWriting(isWriting) } }

        override init(frame: CGRect) {
            super.init(frame: frame)
            // The picture is white paper with black ink in the dark too.
            backgroundColor = .white
            contentMode = .redraw
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        /// Keeps the page from scrolling and the sheet from closing under the finger that signs.
        override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool { false }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
            guard let touch = touches.first else { return }
            isWriting = true
            strokes.append([touch.location(in: self)])
        }

        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
            guard let touch = touches.first, !strokes.isEmpty else { return }
            let points = (event?.coalescedTouches(for: touch) ?? [touch]).map { $0.location(in: self) }
            strokes[strokes.count - 1] += points
        }

        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { finish() }

        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { finish() }

        private func finish() {
            onChange(strokes)
            isWriting = false
            let picture = UIGraphicsImageRenderer(bounds: bounds).pngData { _ in paint() }
            onSigned(picture)
        }

        override func draw(_ rect: CGRect) { paint() }

        private func paint() {
            UIColor.white.setFill()
            UIBezierPath(rect: bounds).fill()
            UIColor.black.setStroke()
            for stroke in strokes { line(through: stroke).stroke() }
        }

        /// One stroke as a smooth line through its points. A single press is a dot.
        private func line(through points: [CGPoint]) -> UIBezierPath {
            let path = UIBezierPath()
            path.lineWidth = 2.5
            path.lineCapStyle = .round
            path.lineJoinStyle = .round
            guard let first = points.first else { return path }
            path.move(to: first)
            if points.count == 1 { path.addLine(to: CGPoint(x: first.x + 0.1, y: first.y)) }
            for (from, to) in zip(points, points.dropFirst()) {
                path.addQuadCurve(to: CGPoint(x: (from.x + to.x) / 2, y: (from.y + to.y) / 2), controlPoint: from)
            }
            return path
        }
    }
}
