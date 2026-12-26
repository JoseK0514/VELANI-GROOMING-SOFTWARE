import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The salon's private file storage, which takes a file at an address the server made for it.
enum PrivateStorage {
    /// Keeps no copy of a file or its address on the phone.
    static let session: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        // How long a file may stand still on its way before the app calls it lost.
        settings.timeoutIntervalForRequest = 30
        return URLSession(configuration: settings)
    }()

    static func send(
        _ data: Data,
        to ticket: UploadTicket,
        onProgress: @escaping @Sendable (Double) -> Void
    ) async throws(APIFailure) {
        var request = URLRequest(url: ticket.url)
        request.httpMethod = "PUT"
        for (name, value) in ticket.headers { request.setValue(value, forHTTPHeaderField: name) }
        let ready = request
        let response = try await APIFailure.guarding {
            try await session.upload(for: ready, from: data, delegate: SendProgress(onProgress)).1
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // 412 says this file is already there: an earlier try arrived and its answer was lost.
        guard (200..<300).contains(status) || status == 412 else { throw .unexpected(status: status) }
    }
}

private final class SendProgress: NSObject, URLSessionTaskDelegate {
    private let report: @Sendable (Double) -> Void

    init(_ report: @escaping @Sendable (Double) -> Void) {
        self.report = report
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        if totalBytesExpectedToSend > 0 { report(Double(totalBytesSent) / Double(totalBytesExpectedToSend)) }
    }
}
