import Foundation

/// What the app asks the server about clients, their pets and their files.
protocol ClientsAPI: Sendable {}

/// Stands in where none of it is needed.
struct NoClients: ClientsAPI {}
