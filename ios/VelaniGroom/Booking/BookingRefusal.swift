import Foundation

/// Why the server refused a booking, or a change to one.
enum BookingRefusal: Equatable, Sendable {
    /// The groomer or the salon has no place left at that time.
    case full
    /// The pet already has a visit at that time.
    case petBusy
    /// The pet or its household was archived, or the pet died.
    case petNotBookable
    /// The salon stopped offering one of the services.
    case serviceRetired
    /// A service has no price for a pet of this size.
    case noPrice
    case cannotDoService
    case outsideShift
    /// The groomer left the salon since the list was read.
    case groomerGone
    /// The salon stopped offering windows, or exact times.
    case wayNotOffered
    /// The household missed too many visits, so front desk needs a deposit.
    case depositNeeded
    case past
    case closed

    /// The refusals that mean the time chosen will not do, so another has to be picked.
    var needsAnotherTime: Bool {
        switch self {
        case .full, .petBusy, .outsideShift, .wayNotOffered, .past, .closed, .cannotDoService, .groomerGone: true
        case .petNotBookable, .serviceRetired, .noPrice, .depositNeeded: false
        }
    }
}

extension BookingRefusal {
    init?(_ problem: Components.Schemas.Problem?) {
        switch problem?.code {
        case .capacityFull: self = .full
        case .petOverlap: self = .petBusy
        case .petNotBookable: self = .petNotBookable
        case .serviceRetired: self = .serviceRetired
        case .staffCannotPerformService: self = .cannotDoService
        case .outsideShift: self = .outsideShift
        case .bookingModeNotOffered: self = .wayNotOffered
        case .depositRequired: self = .depositNeeded
        case .validationFailed:
            for field in problem?.fields ?? [] {
                // A question about several pets names the pet first: `pets.0.groomerId`.
                let path = field.path.replacing(/^pets\.\d+\./, with: "")
                if path == "serviceDate", field.code == "past" { self = .past; return }
                if path == "serviceDate", field.code == "closed" { self = .closed; return }
                if path.hasPrefix("serviceIds"), field.code == "no_price" { self = .noPrice; return }
                if path == "groomerId", field.code == "invalid" { self = .groomerGone; return }
                // The hours changed since the window was shown, and it no longer fits that day.
                if path == "dropOff.windowId", field.code == "outside_hours" { self = .wayNotOffered; return }
            }
            return nil
        default: return nil
        }
    }
}
