import Foundation

/// What the app asks the server about the salon's settings, services and staff.
protocol SetupAPI: Sendable {}

/// Stands in where none of it is needed.
struct NoSetup: SetupAPI {}
