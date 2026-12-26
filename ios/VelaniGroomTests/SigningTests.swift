import Foundation
import Testing
@testable import VelaniGroom

/// The same cases as the web's `tests/signing.test.ts`.
@Suite("Signing an agreement")
@MainActor
struct SigningTests {
    private static func contact(_ id: String, _ name: String, _ language: AppLanguage) -> ClientContact {
        ClientContact(id: id, name: name, language: language, isPrimary: id == "k-1", mayPickUp: true, isEmergency: false, version: 1)
    }

    private static let maria = contact("k-1", "María Santiago", .es)
    private static let carlos = contact("k-2", "Carlos Santiago", .en)
    private static let waiver = AgreementToSign(
        id: "g-1",
        name: TwoNames(en: "Waiver", es: "Relevo"),
        isRequired: true,
        versionId: "v-2",
        text: TwoNames(en: "Text", es: "Texto")
    )
    private static let photo = Data(count: 100)

    private struct Made {
        let api: ScriptedClients
        let model: SigningModel
    }

    private func signing(redraw: @escaping ReadyFile.Redraw = { _, _ in nil }) -> Made {
        let api = ScriptedClients(.init(agreements: [Self.waiver]))
        let (session, _) = Fixture.session(
            ScriptedAccount(person: Fixture.person(salons: [Fixture.salon])),
            salon: ScriptedSalon(locations: [Fixture.sanJuan]),
            desk: Desk(clients: api)
        )
        return Made(api: api, model: SigningModel(session: session, salon: Fixture.salon, agreement: Self.waiver, contact: Self.maria, redraw: redraw))
    }

    private func draw(_ model: SigningModel) async {
        await add([(1, 1), (40, 30)], to: model)
    }

    /// One line, as the pad hands it over when the finger leaves.
    private func add(_ points: [(CGFloat, CGFloat)], to model: SigningModel) async {
        model.strokes.append(points.map { CGPoint(x: $0.0, y: $0.1) })
        await model.keep(picture: Self.photo)
    }

    private func photograph(_ model: SigningModel) async {
        model.choose(method: .paper)
        await model.paper.choose(Self.photo, type: FileType.jpeg.rawValue)
    }

    // MARK: The person

    @Test("The photo of the paper is let go of when another person is chosen, and does not come back")
    func anotherPerson() async {
        let made = signing()
        await photograph(made.model)
        #expect(made.model.canSave)
        made.model.choose(contact: Self.carlos)
        #expect(made.model.contact?.id == "k-2")
        #expect(made.model.paper.file == nil)
        #expect(!made.model.canSave)
        #expect(await made.model.save(for: "c-1") == nil)
        #expect(made.api.received.isEmpty)
        made.model.choose(contact: Self.maria)
        #expect(made.model.paper.file == nil)
        #expect(!made.model.canSave)
    }

    @Test("A photo that was still being opened or prepared is not given to the next person")
    func latePhoto() async {
        let gate = Gate()
        let model = signing(redraw: { _, _ in
            await gate.wait()
            return Data(count: 10)
        }).model
        model.choose(method: .paper)
        // The page took hold of the field before the photo was read.
        let field = model.paper
        let preparing = Task { await field.choose(Self.photo, type: FileType.heic.rawValue) }
        while field.step != .preparing { await Task.yield() }
        model.choose(contact: Self.carlos)
        await gate.open()
        await preparing.value
        #expect(model.paper.file == nil)
        #expect(!model.canSave)
    }

    @Test("A drawing that was still being made is not given to the next person, and the other way to sign is cleared too")
    func lateDrawing() async {
        let model = signing().model
        await draw(model)
        let pad = model.drawn
        await photograph(model)
        model.choose(contact: Self.carlos)
        await pad.choose(Self.photo, type: FileType.png.rawValue)
        #expect(model.paper.file == nil)
        model.choose(method: .onDevice)
        #expect(model.drawn.file == nil)
        #expect(model.strokes.isEmpty)
        #expect(!model.canSave)
    }

    @Test("The person, the text, the language and the way it was signed are saved together")
    func saved() async {
        let made = signing()
        made.model.choose(contact: Self.carlos)
        await photograph(made.model)
        #expect(await made.model.save(for: "c-1") == "Carlos Santiago")
        guard case .change(.sign(let client, let version, let contact, let name, let language, let method, _))? = made.api.received.first?.what else {
            Issue.record("Nothing was signed")
            return
        }
        #expect([client, version, contact, name] == ["c-1", "v-2", "k-2", "Carlos Santiago"])
        #expect(language == .en)
        #expect(method == .paper)
    }

    @Test("A signature stays with its person while it is being sent")
    func onItsWay() async {
        let made = signing()
        await draw(made.model)
        made.api.hold(.apply)
        let saving = Task { await made.model.save(for: "c-1") }
        while made.model.drawn.step != .saving { await Task.yield() }
        made.model.choose(contact: Self.carlos)
        made.model.choose(language: .en)
        made.model.choose(method: .paper)
        made.model.clearPad()
        made.api.release(.apply)
        #expect(await saving.value == "María Santiago")
        #expect(made.model.contact?.id == "k-1")
        #expect(made.model.language == .es)
        #expect(made.model.method == .onDevice)
        #expect(!made.model.canSave)
    }

    // MARK: The words

    @Test("It is signed again when the language changes", arguments: SignatureMethod.allCases)
    func anotherLanguage(_ method: SignatureMethod) async {
        let model = signing().model
        if method == .paper { await photograph(model) } else { await draw(model) }
        #expect(model.canSave)
        model.choose(language: .en)
        #expect(model.contact?.id == "k-1")
        #expect(model.file.file == nil)
        #expect(model.strokes.isEmpty)
        model.choose(language: .es)
        #expect(!model.canSave)
    }

    @Test("It stays when the same person or the same language is chosen again, and starts in the language of the next person")
    func same() async {
        let model = signing().model
        await draw(model)
        model.choose(contact: Self.maria)
        model.choose(language: .es)
        #expect(model.canSave)
        model.choose(contact: Self.carlos)
        #expect(model.language == .en)
    }

    // MARK: The pad

    @Test("The pad keeps its lines while the person looks at the other way to sign, and is empty once cleared")
    func pad() async {
        let model = signing().model
        await draw(model)
        model.choose(method: .paper)
        #expect(!model.canSave)
        model.choose(method: .onDevice)
        #expect(model.strokes.count == 1)
        #expect(model.canSave)
        model.clearPad()
        #expect(model.strokes.isEmpty)
        #expect(!model.canSave)
    }

    // MARK: A line drawn on purpose

    enum Small: CaseIterable, Sendable {
        case tap, tremble, tooShort, dots

        var strokes: [[(CGFloat, CGFloat)]] {
            switch self {
            case .tap: [[(50, 50)]]
            case .tremble: [(0..<200).map { (CGFloat(50 + $0 % 5), CGFloat(50 + $0 % 3)) }]
            case .tooShort: [[(50, 50), (73, 50)]]
            case .dots: [[(10, 50)], [(60, 50)], [(110, 50)], [(160, 50)]]
            }
        }
    }

    @Test("A tap, a finger that rests, a line that is too short and dots are not a signature", arguments: Small.allCases)
    func tooSmall(_ small: Small) async {
        let made = signing()
        for stroke in small.strokes { await add(stroke, to: made.model) }
        #expect(made.model.mark == .tooSmall)
        #expect(made.model.drawn.file == nil)
        #expect(!made.model.canSave)
        #expect(await made.model.save(for: "c-1") == nil)
        #expect(made.api.received.isEmpty)
    }

    enum Simple: CaseIterable, Sendable {
        case line, cross, initial, loop

        var strokes: [[(CGFloat, CGFloat)]] {
            switch self {
            case .line: [[(50, 50), (74, 50)]]
            case .cross: [[(50, 50), (70, 70)], [(70, 50), (50, 70)]]
            case .initial: [[(50, 80), (50, 50), (60, 65), (70, 50), (70, 80)]]
            case .loop: [[(50, 50), (70, 45), (70, 65), (50, 65), (50, 50)]]
            }
        }
    }

    @Test("A short line, an X, an initial and a small loop are a signature", arguments: Simple.allCases)
    func simple(_ simple: Simple) async {
        let model = signing().model
        for stroke in simple.strokes { await add(stroke, to: model) }
        #expect(model.mark == .signed)
        #expect(model.canSave)
    }

    @Test("A line can follow a dot, and the dots that belong to it stay")
    func dotted() async {
        let model = signing().model
        await add([(50, 50)], to: model)
        await add([(50, 60), (50, 90)], to: model)
        #expect(model.canSave)
        await add([(80, 50)], to: model)
        #expect(model.mark == .signed)
        #expect(model.strokes.count == 3)
        #expect(model.canSave)
        model.clearPad()
        #expect(model.mark == .empty)
        #expect(!model.canSave)
    }

    @Test("A signed paper asks for no line")
    func paperNeedsNoLine() async {
        let model = signing().model
        await add([(50, 50)], to: model)
        await photograph(model)
        #expect(model.canSave)
    }

    private actor Gate {
        private var isOpen = false
        private var waiting: [CheckedContinuation<Void, Never>] = []

        func wait() async {
            if !isOpen { await withCheckedContinuation { waiting.append($0) } }
        }

        func open() {
            isOpen = true
            for one in waiting { one.resume() }
            waiting = []
        }
    }
}
