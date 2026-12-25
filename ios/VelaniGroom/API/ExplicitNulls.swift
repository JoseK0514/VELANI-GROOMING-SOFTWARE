import Foundation
import HTTPTypes
import OpenAPIRuntime

/// The fields a change has to name even when they hold nothing.
///
/// To the server a field that is left out means "leave it as it is", and null
/// means "it is empty now". The generated bodies leave every empty field out,
/// so without this nobody could take back a phone number or a birth date.
struct ExplicitNulls: Sendable {
    let fields: [String]
    /// The list whose records hold the fields, when they are not on the body itself.
    let list: String?

    init(_ fields: [String], inEach list: String? = nil) {
        self.fields = fields
        self.list = list
    }

    @TaskLocal static var now: ExplicitNulls?

    func added(to json: Data) throws -> Data {
        guard var body = try JSONSerialization.jsonObject(with: json) as? [String: Any] else { return json }
        if let list, let records = body[list] as? [[String: Any]] {
            body[list] = records.map(filled)
        } else {
            body = filled(body)
        }
        return try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
    }

    private func filled(_ record: [String: Any]) -> [String: Any] {
        var record = record
        for field in fields where record[field] == nil { record[field] = NSNull() }
        return record
    }
}

/// Writes those fields as null.
struct ExplicitNullsMiddleware: ClientMiddleware {
    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        guard let nulls = ExplicitNulls.now, !nulls.fields.isEmpty, let body else { return try await next(request, body, baseURL) }
        let json = try await Data(collecting: body, upTo: 1 << 20)
        let full = try nulls.added(to: json)
        var request = request
        if request.headerFields[.contentLength] != nil { request.headerFields[.contentLength] = String(full.count) }
        return try await next(request, HTTPBody(full), baseURL)
    }
}
