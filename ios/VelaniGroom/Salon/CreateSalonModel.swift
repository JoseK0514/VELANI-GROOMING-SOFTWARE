import Foundation
import Observation

/// Creating a salon, which makes the person its owner.
@MainActor
@Observable
final class CreateSalonModel {
    enum Problem: Equatable, Sendable {
        case offline
        case noAnswer
        case refused
    }

    static let placesRange = 1...50

    var yourName = ""
    var salonName = ""
    /// How many pets the salon can hold at once.
    var places = 4
    private(set) var isWorking: Bool
    private(set) var problem: Problem?
    /// True after an attempt whose answer never arrived. The salon may exist.
    private var mayHaveGoneThrough = false

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let language: AppLanguage
    @ObservationIgnored private let timeZone: String

    init(
        session: Session,
        language: AppLanguage = .current,
        timeZone: String = TimeZone.current.identifier,
        isWorking: Bool = false,
        problem: Problem? = nil
    ) {
        self.session = session
        self.language = language
        self.timeZone = timeZone
        self.isWorking = isWorking
        self.problem = problem
    }

    /// The server needs the person's name before it makes them an owner.
    var needsName: Bool {
        session.person?.name.isEmpty ?? false
    }

    var canCreate: Bool {
        !isWorking && Self.trimmed(salonName).count > 1 && (!needsName || Self.trimmed(yourName).count > 1)
    }

    func create() async {
        guard canCreate, var person = session.person else { return }
        isWorking = true
        problem = nil
        defer { isWorking = false }
        do {
            if mayHaveGoneThrough {
                // An earlier answer was lost. Ask before sending again, so one tap never makes two salons.
                person = try await session.account.me()
                session.update(person)
                if !person.salons.isEmpty { return }
            }
            if person.name.isEmpty {
                person = try await session.account.setName(
                    Self.trimmed(yourName),
                    version: person.version,
                    idempotencyKey: Self.newId()
                )
                session.update(person)
            }
            try await session.account.createSalon(SalonDraft(
                id: Self.newId(),
                memberId: Self.newId(),
                locationId: Self.newId(),
                idempotencyKey: Self.newId(),
                name: Self.trimmed(salonName),
                language: language,
                timeZone: timeZone,
                places: places
            ))
            mayHaveGoneThrough = true
            session.update(try await session.account.me())
        } catch {
            switch error {
            case .signedOut:
                session.expire()
            case .offline:
                mayHaveGoneThrough = true
                problem = .offline
            case .invalid:
                problem = .refused
            default:
                mayHaveGoneThrough = true
                problem = .noAnswer
            }
        }
    }

    private static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func newId() -> String {
        UUID().uuidString.lowercased()
    }
}
