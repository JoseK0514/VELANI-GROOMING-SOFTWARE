import Foundation
import Observation

/// Signing one agreement: who signs, in which language they read it, and how.
///
/// What was drawn and the photo of the paper belong to the person and the
/// language they were given for. Another person or another language starts with
/// nothing, and a photo that is still being opened stays with the one it was
/// taken for.
@MainActor
@Observable
final class SigningModel {
    /// What stands on the pad: nothing, marks too small to be a signature, or a signature.
    enum Mark {
        case empty, tooSmall, signed
    }

    /// How far one line has to reach, in points, to be meant as a signature. An
    /// X or an initial does; a tap or a hand that rests does not.
    static let shortestStroke: CGFloat = 24

    let agreement: AgreementToSign
    private(set) var contact: ClientContact?
    private(set) var language: AppLanguage
    private(set) var method = SignatureMethod.onDevice
    private(set) var drawn: FileModel
    private(set) var paper: FileModel
    /// The lines on the pad. They stay while the person looks at the other way to sign.
    var strokes: [[CGPoint]] = []
    /// A finger is on the pad.
    var isWriting = false
    /// Grows with each new start, so the page begins its pad and its file field again too.
    private(set) var turn = 0

    @ObservationIgnored private let newFile: @MainActor () -> FileModel

    init(session: Session, salon: Membership, agreement: AgreementToSign, contact: ClientContact?, redraw: @escaping ReadyFile.Redraw) {
        self.agreement = agreement
        self.contact = contact
        language = contact?.language ?? .es
        let newFile: @MainActor () -> FileModel = { FileModel(session: session, salon: salon, purpose: .signature, redraw: redraw) }
        self.newFile = newFile
        drawn = newFile()
        paper = newFile()
    }

    var file: FileModel { method == .onDevice ? drawn : paper }

    /// What the lines that were finished add up to.
    var mark: Mark {
        if strokes.isEmpty { return .empty }
        return strokes.contains { Self.reach($0) >= Self.shortestStroke } ? .signed : .tooSmall
    }

    var canSave: Bool {
        if method == .onDevice, mark != .signed { return false }
        return contact != nil && file.file != nil && !file.isBusy && file.step != .saved
    }

    /// Keeps the picture of the pad once it holds a signature.
    func keep(picture: Data) async {
        guard mark == .signed else { return }
        await drawn.choose(picture, type: FileType.png.rawValue)
    }

    /// Another person can read another language, and has not signed yet.
    func choose(contact other: ClientContact) {
        guard other.id != contact?.id, !isLeaving else { return }
        contact = other
        language = other.language
        startOver()
    }

    /// It is signed in the words the person read, so other words are signed again.
    func choose(language other: AppLanguage) {
        guard other != language, !isLeaving else { return }
        language = other
        startOver()
    }

    func choose(method other: SignatureMethod) {
        if !isLeaving { method = other }
    }

    func clearPad() {
        guard !isLeaving else { return }
        strokes = []
        drawn.clear()
    }

    /// - Returns: The name that signed, once the server confirmed it.
    func save(for clientId: String) async -> String? {
        guard let contact, canSave else { return nil }
        let (language, method, versionId) = (language, method, agreement.versionId)
        let isSaved = await file.send { uploadId in
            .sign(
                clientId: clientId,
                versionId: versionId,
                contactId: contact.id,
                name: contact.name,
                language: language,
                method: method,
                uploadId: uploadId
            )
        }
        return isSaved ? contact.name : nil
    }

    /// How far apart the ends of the space a line covers are. A trembling finger
    /// draws a long line in one place, and that stays small.
    private static func reach(_ stroke: [CGPoint]) -> CGFloat {
        let (xs, ys) = (stroke.map(\.x), stroke.map(\.y))
        guard let left = xs.min(), let right = xs.max(), let top = ys.min(), let bottom = ys.max() else { return 0 }
        return hypot(right - left, bottom - top)
    }

    /// It is on its way or saved, so nothing about it changes any more.
    private var isLeaving: Bool { file.step == .sending || file.step == .saving || file.step == .saved }

    private func startOver() {
        strokes = []
        drawn = newFile()
        paper = newFile()
        turn += 1
    }
}
