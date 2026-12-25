import Foundation

/// What the app asks the server about the calendar and booking.
protocol BookingAPI: Sendable {}

/// Stands in where none of it is needed.
struct NoBooking: BookingAPI {}
