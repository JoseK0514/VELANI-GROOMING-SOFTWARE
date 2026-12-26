import SwiftUI

/// The client reads the salon's own words in their language, then signs here or on paper.
struct SignSheet: View {
    let model: ClientModel
    let agreement: AgreementToSign
    @State private var contactId: String?
    @State private var language: AppLanguage
    @State private var method = SignatureMethod.onDevice
    @State private var drawn: FileModel
    @State private var paper: FileModel
    @State private var strokes: [[CGPoint]] = []
    @State private var done: String?

    init(model: ClientModel, agreement: AgreementToSign, done: String? = nil) {
        self.model = model
        self.agreement = agreement
        _contactId = State(initialValue: model.primary?.id)
        _language = State(initialValue: model.primary?.language ?? .es)
        _drawn = State(initialValue: FileModel(session: model.session, salon: model.salon, purpose: .signature, redraw: PhotoDrawing.jpeg))
        _paper = State(initialValue: FileModel(session: model.session, salon: model.salon, purpose: .signature, redraw: PhotoDrawing.jpeg))
        _done = State(initialValue: done)
    }

    private var contact: ClientContact? { model.contacts.first { $0.id == contactId } }
    private var file: FileModel { method == .onDevice ? drawn : paper }

    var body: some View {
        ClientsSheet(
            title: agreement.name.text(in: language),
            action: String(localized: "Save the signature"),
            canAct: contact != nil && file.file != nil && !file.isBusy,
            progress: file.progress(.signing),
            info: ScreenInfo(title: String(localized: "About signing"), items: [
                .init(text: String(localized: "Sign with a finger. If that is hard, sign on paper and add a photo of it.")),
            ]),
            done: done,
            onAct: save
        ) {
            ClientsLanguage(title: "The client reads it in", chosen: $language)
            Text(words)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(Metrics.space16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            ClientsChoice("Who signs", model.contacts.map(\.id), name: { id in model.contacts.first { $0.id == id }?.name ?? "" }, chosen: contactId) { id in
                guard id != contactId else { return }
                contactId = id
                // Another person can read another language, and has not signed yet.
                language = contact?.language ?? language
                clear()
            }
            ClientsChoice("How they sign", SignatureMethod.allCases, name: name, chosen: method) { method = $0 }
            if method == .onDevice { pad } else { ClientsFileField(model: paper, label: "The signed paper") }
        }
        .motion(Motion.noticeIn, value: method)
    }

    /// The salon's own text, marked with its language so VoiceOver reads it in that voice.
    private var words: AttributedString {
        var words = AttributedString(agreement.text.text(in: language))
        words.languageIdentifier = language.rawValue
        return words
    }

    private func name(_ method: SignatureMethod) -> String {
        switch method {
        case .onDevice: String(localized: "On this screen")
        case .paper: String(localized: "On paper, with a photo of it")
        }
    }

    private var pad: some View {
        let isLocked = drawn.step == .sending || drawn.step == .saving || drawn.step == .saved
        return VStack(alignment: .leading, spacing: Metrics.space8) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                FieldTitle("Signature of \(contact?.name ?? "")")
                Spacer(minLength: 0)
                ClientsLink("Clear", action: clear)
                    .disabled(strokes.isEmpty || isLocked)
            }
            SignaturePad(strokes: $strokes, isLocked: isLocked) { picture in
                Task { await drawn.choose(picture, type: FileType.png.rawValue) }
            }
            .frame(height: 176)
            .clipShape(RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous)
                    .strokeBorder(Palette.separator.color)
            }
            .accessibilityElement()
            .accessibilityLabel(strokes.isEmpty ? Text("Signature pad, empty") : Text("Signature pad, signed"))
            .accessibilityHint("Sign with a finger. If that is hard, sign on paper and add a photo of it.")
            .accessibilityAddTraits(.allowsDirectInteraction)
            // Said when the first line is written and when the pad is cleared, not for every line.
            .speaks(strokes.isEmpty ? String(localized: "Signature pad, empty") : String(localized: "Signature pad, signed"))
        }
    }

    private func clear() {
        strokes = []
        drawn.clear()
    }

    private func save() async {
        guard let contact else { return }
        let saved = await file.send { uploadId in
            .sign(
                clientId: model.clientId,
                versionId: agreement.versionId,
                contactId: contact.id,
                name: contact.name,
                language: language,
                method: method,
                uploadId: uploadId
            )
        }
        guard saved else { return }
        done = String(localized: "Signed by \(contact.name)")
        model.tookSignature()
    }
}

/// White paper to sign on with a finger. The page behind it does not scroll
/// while the finger writes.
private struct SignaturePad: UIViewRepresentable {
    @Binding var strokes: [[CGPoint]]
    let isLocked: Bool
    let onSigned: (Data) -> Void

    func makeUIView(context: Context) -> Paper { Paper() }

    func updateUIView(_ paper: Paper, context: Context) {
        paper.isUserInteractionEnabled = !isLocked
        paper.onChange = { strokes = $0 }
        paper.onSigned = onSigned
        // A page that reads itself again does not wipe a line that is being written.
        if !paper.isWriting, paper.strokes != strokes { paper.strokes = strokes }
    }

    final class Paper: UIView {
        var strokes: [[CGPoint]] = [] { didSet { setNeedsDisplay() } }
        var onChange: ([[CGPoint]]) -> Void = { _ in }
        var onSigned: (Data) -> Void = { _ in }
        private(set) var isWriting = false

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
            isWriting = false
            onChange(strokes)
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
