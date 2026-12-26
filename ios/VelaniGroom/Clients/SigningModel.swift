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
    let agreement: AgreementToSign
    private(set) var contact: ClientContact?
    private(set) var language: AppLanguage
    private(set) var method = SignatureMethod.onDevice
    private(set) var drawn: FileModel
    private(set) var paper: FileModel
    /// What is drawn on the pad. It stays while the person looks at the other way to sign.
    private(set) var ink = SignatureInk()
    /// A finger is on the pad. Until it is lifted nothing else about the signature changes.
    private(set) var isWriting = false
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

    var mark: SignatureInk.Mark { ink.mark }

    var canSave: Bool {
        if method == .onDevice, isWriting || mark != .signed { return false }
        return contact != nil && file.file != nil && !file.isBusy && file.step != .saved
    }

    /// The picture there was shows less than the pad does from here on, so it is let go of.
    func startLine() {
        guard !isHeld else { return }
        isWriting = true
        drawn.clear()
    }

    /// The finger left, or the system took it away.
    func endLine(_ ink: SignatureInk) {
        guard isWriting else { return }
        isWriting = false
        self.ink = ink
    }

    /// Keeps the picture of the pad once it holds a signature. One of a pad that
    /// changed meanwhile is dropped, and Save waits for the one of what the pad
    /// shows. With no picture at all the page says so, and the person signs again.
    func keep(_ picture: Data, of ink: SignatureInk) async {
        guard !isWriting, ink == self.ink, mark == .signed else { return }
        await drawn.choose(picture, type: FileType.png.rawValue)
    }

    /// Another person can read another language, and has not signed yet.
    func choose(contact other: ClientContact) {
        guard other.id != contact?.id, !isHeld else { return }
        contact = other
        language = other.language
        startOver()
    }

    /// It is signed in the words the person read, so other words are signed again.
    func choose(language other: AppLanguage) {
        guard other != language, !isHeld else { return }
        language = other
        startOver()
    }

    func choose(method other: SignatureMethod) {
        if !isHeld { method = other }
    }

    func clearPad() {
        guard !isHeld else { return }
        ink = SignatureInk()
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

    /// It is on its way or saved, so nothing about it changes any more.
    private var isLeaving: Bool { file.step == .sending || file.step == .saving || file.step == .saved }

    /// A line that is being drawn is finished first, by the finger that draws it.
    private var isHeld: Bool { isLeaving || isWriting }

    private func startOver() {
        ink = SignatureInk()
        drawn = newFile()
        paper = newFile()
        turn += 1
    }
}
