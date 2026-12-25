import Foundation

/// The parts of the server beyond the day itself, one for each feature.
///
/// A screen reaches its part through the session, so a test or a debug scene
/// can hand it a script instead.
struct Desk: Sendable {
    var payments: any PaymentsAPI = NoPayments()
    var clients: any ClientsAPI = NoClients()
    var booking: any BookingAPI = NoBooking()
    var setup: any SetupAPI = NoSetup()
    var review: any ReviewAPI = NoReview()
}

extension Desk {
    static func live(_ client: Client) -> Desk {
        Desk(
            payments: LivePayments(client: client),
            clients: LiveClients(client: client),
            booking: LiveBooking(client: client),
            setup: LiveSetup(client: client),
            review: LiveReview(client: client)
        )
    }
}
