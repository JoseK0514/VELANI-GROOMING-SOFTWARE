import Foundation

/// Money about to be recorded.
struct NewEntry: Equatable, Codable, Sendable {
    var kind: PaymentKind
    var cents: Int
    var method: PaymentMethod
    var reference: String?
    var tipForId: String?
    var answersId: String?
}

/// Who is about to take the pet.
struct NewRelease: Equatable, Codable, Sendable {
    /// The listed contact, when it is one.
    var contactId: String?
    var name: String
    /// Who allowed it. The server requires it for anyone the household did not list for pickup.
    var authorizedBy: String?
}

/// An entry the server saved, and the balance after it.
struct RecordedEntry: Equatable, Sendable {
    var entry: MoneyEntry
    var balance: Balance
}

/// What the app asks the server about money and handing a pet over.
protocol PaymentsAPI: Sendable {
    func record(_ entry: NewEntry, on visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> RecordedEntry
    func handOver(_ release: NewRelease, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail
    /// What a location received on a day. The server answers owners and front desk only.
    func dayMoney(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayMoney
}

/// Stands in where none of it is needed.
struct NoPayments: PaymentsAPI {
    func record(_ entry: NewEntry, on visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> RecordedEntry {
        throw .noAnswer
    }

    func handOver(_ release: NewRelease, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        throw .noAnswer
    }

    func dayMoney(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayMoney {
        throw .noAnswer
    }
}
