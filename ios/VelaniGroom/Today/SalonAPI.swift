import Foundation

/// What the app asks the server about one salon's day.
///
/// Screens reach the server through this, so a test or a debug scene can hand
/// them a script instead.
protocol SalonAPI: Sendable {
    /// The salon's locations that are in use.
    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation]
    /// The people who work at the salon now.
    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember]
    /// One date at one location. A groomer receives only their own visits.
    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay
    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail
    /// The extra charges on the salon's price list that are in use.
    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge]
    /// Moves a visit one step and returns it as it stands after.
    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail
    /// Records the price the client accepted and returns its total in cents.
    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int
}

/// Stands in where no salon data is needed. Every call fails.
struct NoSalon: SalonAPI {
    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation] { throw .noAnswer }
    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember] { throw .noAnswer }
    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay {
        throw .noAnswer
    }
    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail { throw .noAnswer }
    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge] { throw .noAnswer }
    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        throw .noAnswer
    }
    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int {
        throw .noAnswer
    }
}
