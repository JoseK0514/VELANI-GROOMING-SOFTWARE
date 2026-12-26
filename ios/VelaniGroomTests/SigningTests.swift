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
    private static let pad = CGSize(width: 343, height: 176)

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

    private func draw(_ model: SigningModel, as picture: Data = photo) async {
        let ink = write(on: model)
        model.endLine(ink)
        await model.keep(picture, of: ink)
    }

    /// One line on the pad, until the finger is lifted. The pad hands its ink over after that.
    private func write(_ points: [(CGFloat, CGFloat)] = [(1, 1), (40, 30)], on model: SigningModel, isTaken: Bool = false) -> SignatureInk {
        var ink = model.ink
        ink.start(at: CGPoint(x: points[0].0, y: points[0].1), on: Self.pad)
        model.startLine()
        for (x, y) in points.dropFirst() { ink.move(to: CGPoint(x: x, y: y)) }
        if isTaken { ink.cancel() } else { ink.end() }
        return ink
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
        #expect(model.ink.lines.isEmpty)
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
        #expect(model.ink.lines.isEmpty)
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
        #expect(model.ink.lines.count == 1)
        #expect(model.canSave)
        model.clearPad()
        #expect(model.ink.lines.isEmpty)
        #expect(!model.canSave)
    }

    @Test("It cannot be saved while a line is drawn, or before the picture of what the pad shows is there")
    func waitsForPicture() async {
        let model = signing().model
        let (first, second) = (Data(count: 1), Data(count: 2))
        await draw(model, as: first)
        #expect(model.canSave)
        #expect(model.drawn.file?.data == first)
        let ink = write([(50, 50), (90, 90)], on: model)
        #expect(!model.canSave)
        #expect(model.drawn.file == nil)
        model.endLine(ink)
        #expect(!model.canSave)
        #expect(await model.save(for: "c-1") == nil)
        await model.keep(second, of: ink)
        #expect(model.canSave)
        #expect(model.drawn.file?.data == second)
    }

    @Test("The picture of the last line is kept, whichever comes last")
    func latePicture() async {
        let model = signing().model
        let (first, second) = (Data(count: 1), Data(count: 2))
        let one = write(on: model)
        model.endLine(one)
        let two = write([(50, 50), (90, 90)], on: model)
        await model.keep(first, of: one)
        #expect(model.drawn.file == nil)
        model.endLine(two)
        await model.keep(second, of: two)
        await model.keep(first, of: one)
        #expect(model.canSave)
        #expect(model.drawn.file?.data == second)
    }

    @Test("A pad that gives no picture says so, and a new line can be drawn")
    func noPicture() async {
        let model = signing().model
        await draw(model, as: Data())
        #expect(!model.canSave)
        #expect(model.drawn.problem == .unreadable)
        model.clearPad()
        #expect(model.drawn.problem == nil)
        await draw(model)
        #expect(model.canSave)
    }

    @Test("A line the system took away leaves the pad as it was")
    func takenAway() async {
        let model = signing().model
        let nothing = write(on: model, isTaken: true)
        model.endLine(nothing)
        await model.keep(Self.photo, of: nothing)
        #expect(model.mark == .empty)
        #expect(!model.canSave)
        await draw(model)
        let ink = write([(50, 50), (90, 90)], on: model, isTaken: true)
        model.endLine(ink)
        await model.keep(Data(count: 3), of: ink)
        #expect(model.ink.lines.count == 1)
        #expect(model.canSave)
        #expect(model.drawn.file?.data == Data(count: 3))
    }

    @Test("The person, the language and the way to sign stay while a line is drawn")
    func held() async {
        let model = signing().model
        let ink = write(on: model)
        model.choose(contact: Self.carlos)
        model.choose(language: .en)
        model.choose(method: .paper)
        model.clearPad()
        #expect(model.contact?.id == "k-1")
        #expect(model.language == .es)
        #expect(model.method == .onDevice)
        model.endLine(ink)
        await model.keep(Self.photo, of: ink)
        #expect(model.canSave)
    }

    @Test("A dot is not a signature, a line can follow it, and a signed paper asks for neither")
    func dot() async {
        let made = signing()
        let dot = write([(50, 50)], on: made.model)
        made.model.endLine(dot)
        await made.model.keep(Self.photo, of: dot)
        #expect(made.model.mark == .tooSmall)
        #expect(made.model.drawn.file == nil)
        #expect(!made.model.canSave)
        #expect(await made.model.save(for: "c-1") == nil)
        #expect(made.api.received.isEmpty)
        await photograph(made.model)
        #expect(made.model.canSave)
        made.model.choose(method: .onDevice)
        await draw(made.model)
        #expect(made.model.mark == .signed)
        #expect(made.model.canSave)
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
