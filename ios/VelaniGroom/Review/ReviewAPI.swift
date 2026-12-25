import Foundation

/// The steps the server keeps for a person to look at when it cannot apply them.
enum FlaggedStep: String, Equatable, Sendable, CaseIterable {
    case checkIn, startGrooming, markReady, completePickup, acceptPrice
}

/// What was written with a step, so that none of it is lost with the step.
struct WrittenStep: Equatable, Sendable {
    var totalCents: Int?
    var acceptedBy: String?
    var pickedUpBy: String?
    var authorizedBy: String?
    var outcome: ServiceOutcome?
    var reason: String?
}

/// A step someone took on a device that the server did not apply, because the visit had changed first.
struct FlaggedChange: Equatable, Identifiable, Sendable {
    let id: String
    var memberId: String
    /// Nil for a step this version of the app does not know.
    var step: FlaggedStep?
    var visitId: String?
    /// When the person took the step.
    var at: Date
    /// When it reached the server.
    var receivedAt: Date
    var written = WrittenStep()
}

/// The changes nobody has reviewed yet. The live version calls the server; tests and debug scenes pass their own.
protocol ReviewAPI: Sendable {
    /// The newest first, `limit` at a time and at most 100.
    func waiting(_ limit: Int, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<FlaggedChange>
    /// Takes a change off the list. The visit it was about stays as it is.
    func finish(_ changeId: String, note: String?, of businessId: String, attempt: Attempt) async throws(APIFailure)
}

/// Stands in where none of it is needed. Every call fails.
struct NoReview: ReviewAPI {
    func waiting(_ limit: Int, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<FlaggedChange> {
        throw .noAnswer
    }
    func finish(_ changeId: String, note: String?, of businessId: String, attempt: Attempt) async throws(APIFailure) {
        throw .noAnswer
    }
}
