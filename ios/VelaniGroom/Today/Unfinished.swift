import Foundation

/// What a visit has under way that the server has not confirmed.
struct UnfinishedVisit: Equatable, Codable, Sendable {
    /// A price being agreed.
    var price: PriceDraft.Kept?
    /// A step with no answer.
    var step: VisitModel.KeptStep?
    /// A pickup or a payment saved in part.
    var money: PaymentsModel.Plan?

    var isEmpty: Bool { price == nil && step == nil && money == nil }
}

/// What is under way on the visits, kept on this phone for the person who is
/// signed in, so that opening another visit, closing the app or losing the
/// connection does not lose it. Nobody else who signs in here can read it.
struct Unfinished {
    /// One key, so that signing out forgets everything at once. The session does it.
    static let key = "unfinishedVisits"
    /// After this long the visit is over, and what was left on this phone about it is of no use.
    static let keptFor: TimeInterval = 48 * 3600

    private struct Entry: Codable {
        var visit: UnfinishedVisit
        /// When it was last touched.
        var at: Date
    }

    private struct Kept: Codable {
        var person: String
        /// By salon and visit.
        var visits: [String: Entry] = [:]
    }

    let defaults: UserDefaults
    let person: String
    let businessId: String
    let now: () -> Date
    /// Whether that person is still signed in. An answer that comes after they left writes nothing down.
    var isHere: () -> Bool = { true }

    func read(_ visitId: String) -> UnfinishedVisit {
        all().visits[name(visitId)]?.visit ?? UnfinishedVisit()
    }

    func change(_ visitId: String, _ work: (inout UnfinishedVisit) -> Void) {
        guard isHere() else { return }
        var kept = all()
        let before = kept.visits[name(visitId)]?.visit ?? UnfinishedVisit()
        var after = before
        work(&after)
        guard after != before else { return }
        kept.visits[name(visitId)] = after.isEmpty ? nil : Entry(visit: after, at: now())
        if !kept.visits.isEmpty, let written = try? JSONEncoder().encode(kept) {
            defaults.set(written, forKey: Self.key)
        } else {
            defaults.removeObject(forKey: Self.key)
        }
    }

    private func name(_ visitId: String) -> String { "\(businessId)/\(visitId)" }

    private func all() -> Kept {
        guard let written = defaults.data(forKey: Self.key) else { return Kept(person: person) }
        guard var kept = try? JSONDecoder().decode(Kept.self, from: written), kept.person == person else {
            defaults.removeObject(forKey: Self.key)
            return Kept(person: person)
        }
        let oldest = now().addingTimeInterval(-Self.keptFor)
        kept.visits = kept.visits.filter { $0.value.at > oldest }
        return kept
    }
}

extension APIFailure {
    /// True when the request may have reached the server although no usable answer came back.
    var mayBeSaved: Bool {
        switch self {
        case .offline, .noAnswer, .unexpected: true
        default: false
        }
    }
}
