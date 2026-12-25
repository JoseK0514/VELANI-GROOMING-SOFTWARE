import Foundation

/// What the app asks the server about money at pickup and handing a pet over.
protocol PaymentsAPI: Sendable {}

/// Stands in where none of it is needed.
struct NoPayments: PaymentsAPI {}
