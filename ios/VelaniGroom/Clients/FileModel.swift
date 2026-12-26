import Foundation
import Observation

/// Why a file cannot be sent at all.
enum FileProblem: Equatable, Sendable {
    case tooLarge, wrongType, unreadable
}

/// A file on its way out: the bytes and what they are.
struct ReadyFile: Equatable, Sendable {
    /// The largest file the server takes: 20 MB.
    static let largest = 20 * 1024 * 1024

    var data: Data
    var type: FileType

    /// Draws a photo again as a JPEG, at most this many pixels on its longer side. Nil when this phone cannot open it.
    typealias Redraw = @Sendable (_ photo: Data, _ longestSide: Int) async -> Data?

    /// Gets a file ready for the server, or says why it cannot go.
    ///
    /// A photo that is too large, or of a type the server refuses, is drawn again
    /// as a smaller JPEG. An iPhone's HEIC photo is too, because most browsers
    /// cannot show one. If this phone cannot draw it, it goes as it is.
    static func make(
        _ data: Data,
        type: String,
        for purpose: FilePurpose,
        limit: Int = largest,
        redraw: Redraw
    ) async -> Result<ReadyFile, FileRefusal> {
        if data.isEmpty { return .failure(.init(.unreadable)) }
        let known = FileType(rawValue: type)
        if known == .pdf {
            if purpose != .document { return .failure(.init(.wrongType)) }
            return data.count > limit ? .failure(.init(.tooLarge)) : .success(ReadyFile(data: data, type: .pdf))
        }
        guard type.hasPrefix("image/") else { return .failure(.init(.wrongType)) }
        if let known, known != .heic, data.count <= limit { return .success(ReadyFile(data: data, type: known)) }
        for side in [3000, 2000, 1200] {
            guard let smaller = await redraw(data, side) else { break }
            if smaller.count <= limit { return .success(ReadyFile(data: smaller, type: .jpeg)) }
        }
        guard let known else { return .failure(.init(.wrongType)) }
        return data.count > limit ? .failure(.init(.tooLarge)) : .success(ReadyFile(data: data, type: known))
    }

    /// What the file says it is. Some systems leave the type out, and the ending of its name still tells.
    static func type(_ type: String, name: String) -> String {
        if type == "image/heif" { return FileType.heic.rawValue }
        if !type.isEmpty { return type }
        switch name.split(separator: ".").last?.lowercased() {
        case "heic", "heif": return FileType.heic.rawValue
        case "jpg", "jpeg": return FileType.jpeg.rawValue
        case "png": return FileType.png.rawValue
        case "pdf": return FileType.pdf.rawValue
        default: return ""
        }
    }
}

struct FileRefusal: Error, Equatable, Sendable {
    let problem: FileProblem
    init(_ problem: FileProblem) { self.problem = problem }
}

/// One file, from the person's hand to the record that keeps it: ask for a
/// private address, send the bytes there, then save the record.
///
/// The file stays here until the record is saved. A try that fails picks up
/// where it stopped, so bytes that already arrived are not sent twice.
@MainActor
@Observable
final class FileModel {
    enum Step: Equatable {
        /// No file chosen, or the chosen one cannot go.
        case empty
        case preparing
        case ready
        case sending
        /// The file is there. The record that keeps it is being saved.
        case saving
        case failed
        case saved
    }

    private(set) var file: ReadyFile?
    private(set) var step: Step
    private(set) var problem: FileProblem?
    private(set) var failure: APIFailure?
    /// How much of the file has left, from 0 to 1.
    private(set) var progress: Double

    let salon: Membership
    let purpose: FilePurpose

    @ObservationIgnored private let session: Session
    /// Whose file this is. On a shared phone somebody else may be signed in before it has left.
    @ObservationIgnored private let turn: Int
    @ObservationIgnored private let redraw: ReadyFile.Redraw
    @ObservationIgnored private let now: () -> Date
    @ObservationIgnored private var uploadId = UUID().uuidString.lowercased()
    @ObservationIgnored private var ticket: UploadTicket?
    @ObservationIgnored private var isStored = false
    @ObservationIgnored private var unsent: (change: ClientsChange, attempt: Attempt)?
    /// Counts the choices, so a slow photo does not replace one chosen after it.
    @ObservationIgnored private var choices = 0

    init(
        session: Session,
        salon: Membership,
        purpose: FilePurpose,
        redraw: @escaping ReadyFile.Redraw,
        file: ReadyFile? = nil,
        step: Step? = nil,
        progress: Double = 0,
        problem: FileProblem? = nil,
        failure: APIFailure? = nil,
        now: @escaping () -> Date = Date.init
    ) {
        self.session = session
        self.turn = session.turn
        self.salon = salon
        self.purpose = purpose
        self.redraw = redraw
        self.file = file
        self.step = step ?? (file == nil ? .empty : .ready)
        self.progress = progress
        self.problem = problem
        self.failure = failure
        self.now = now
    }

    var isBusy: Bool { step == .preparing || step == .sending || step == .saving }

    /// The file arrived and its record was on its way when the answer was lost, so it may be saved.
    var maybeSaved: Bool { isStored && failure?.maybeSaved == true }

    private var isOnItsWay: Bool { step == .sending || step == .saving }

    func choose(_ data: Data, type: String) async {
        guard !isOnItsWay else { return }
        choices += 1
        let mine = choices
        step = .preparing
        problem = nil
        failure = nil
        let made = await ReadyFile.make(data, type: type, for: purpose, redraw: redraw)
        guard mine == choices else { return }
        startOver()
        switch made {
        case .success(let ready):
            file = ready
            step = .ready
        case .failure(let refusal):
            file = nil
            problem = refusal.problem
            step = .empty
        }
    }

    /// A file that could not even be opened.
    func refuse(_ problem: FileProblem) {
        guard !isOnItsWay else { return }
        clear()
        self.problem = problem
    }

    func clear() {
        guard !isOnItsWay else { return }
        choices += 1
        file = nil
        problem = nil
        failure = nil
        step = .empty
        startOver()
    }

    /// Another file is another upload.
    private func startOver() {
        uploadId = UUID().uuidString.lowercased()
        ticket = nil
        isStored = false
        unsent = nil
        progress = 0
    }

    /// Sends the file, then saves the record that keeps it. True once the server confirmed the record.
    func send(_ record: (_ uploadId: String) -> ClientsChange) async -> Bool {
        guard isMine, let file, !isBusy, step != .saved else { return false }
        let clients = session.desk.clients
        let businessId = salon.businessId
        failure = nil
        problem = nil
        do {
            if !isStored {
                step = .sending
                progress = 0
                let ticket = try await address(for: file, clients, businessId)
                try await clients.sendFile(file.data, to: ticket) { [weak self] share in
                    Task { @MainActor in self?.moved(to: share) }
                }
                // The bytes go straight to storage, so nothing else notices that the person left meanwhile.
                guard isMine else { return letGo() }
                isStored = true
            }
            step = .saving
            progress = 1
            let change = record(uploadId)
            let attempt = unsent.flatMap { $0.change == change ? $0.attempt : nil } ?? Attempt(at: now())
            unsent = (change, attempt)
            try await clients.apply(change, of: businessId, attempt: attempt)
            step = .saved
            return true
        } catch {
            guard isMine else { return letGo() }
            fell(error)
            return false
        }
    }

    private var isMine: Bool { session.turn == turn }

    /// Whoever chose the file left before it was saved, so it is not kept and nothing is said about it.
    private func letGo() -> Bool {
        step = .empty
        clear()
        return false
    }

    /// The address works for a few minutes. The margin covers a clock that is a little off.
    private func address(for file: ReadyFile, _ clients: any ClientsAPI, _ businessId: String) async throws(APIFailure) -> UploadTicket {
        if let ticket, ticket.expiresAt.timeIntervalSince(now()) >= 30 { return ticket }
        let fresh = try await clients.openUpload(uploadId, for: purpose, type: file.type, size: file.data.count, of: businessId)
        ticket = fresh
        return fresh
    }

    private func moved(to share: Double) {
        // A report can arrive late. The bar never goes back.
        if step == .sending { progress = max(progress, min(share, 1)) }
    }

    private func fell(_ error: APIFailure) {
        switch error {
        case .signedOut: session.expire()
        case .invalid(let fields) where fields.contains("uploadId"): startOver()
        // Storage turned the address down, so the next try asks for a new one.
        case .unexpected: ticket = nil
        default: break
        }
        if error.isFinal { unsent = nil }
        failure = error
        step = .failed
    }
}
