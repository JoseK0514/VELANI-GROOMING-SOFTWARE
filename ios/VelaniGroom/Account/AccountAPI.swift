import Foundation

/// Why a request did not do what the person asked.
enum APIFailure: Error, Equatable, Sendable {
    /// The phone has no connection.
    case offline
    /// The request left the phone and no usable answer came back.
    case noAnswer
    /// The token is missing or no longer valid.
    case signedOut
    case wrongCode
    /// Three wrong tries. The code no longer works.
    case tooManyTries
    /// Too many requests. The server may say how long to wait.
    case wait(seconds: Int?)
    /// The server refused one or more fields.
    case invalid(fields: [String])
    /// The record changed on the server since the app read it.
    case conflict
    case notFound
    /// Someone else moved the visit first, so the step no longer applies.
    case moved(StatusConflict)
    /// The server refused the step for a reason the app can name.
    case refused(Refusal)
    /// The server refused a booking or a change to one.
    case booking(BookingRefusal)
    /// An answer the contract does not describe.
    case unexpected(status: Int)

    enum Refusal: Equatable, Sendable {
        case priceNotAccepted
        case agreementMissing
        case documentMissing
        /// Only an owner may do it.
        case ownerNeeded
        /// This person's role does not include it.
        case notAllowed
        case salonSuspended
        /// The appointment is for another day.
        case notToday
    }
}

struct SignedIn: Equatable, Sendable {
    var token: String
    var person: Person
}

/// A salon about to be created. The app chooses the ids, so sending the same
/// draft twice cannot create two salons.
struct SalonDraft: Equatable, Sendable {
    var id: String
    var memberId: String
    var locationId: String
    var idempotencyKey: String
    var name: String
    var language: AppLanguage
    var timeZone: String
    /// How many pets the salon can hold at once.
    var places: Int
}

/// The account operations of the API, in the app's own types. The live
/// version calls the server; tests and the debug scenes pass their own.
protocol AccountAPI: Sendable {
    func sendCode(to email: String, language: AppLanguage) async throws(APIFailure)
    func signIn(email: String, code: String) async throws(APIFailure) -> SignedIn
    func me() async throws(APIFailure) -> Person
    func setName(_ name: String, version: Int, idempotencyKey: String) async throws(APIFailure) -> Person
    func accept(invitationFrom businessId: String) async throws(APIFailure) -> Person
    func decline(invitationFrom businessId: String) async throws(APIFailure) -> Person
    func createSalon(_ draft: SalonDraft) async throws(APIFailure)
    func signOut() async throws(APIFailure)
}
