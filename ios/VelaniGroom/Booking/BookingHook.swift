import SwiftUI

/// A screen that adds a client, or a pet to a client, in the middle of a
/// booking. It opens as a sheet over the booking and calls `onCreated` once
/// the server has saved the household and its pet. The booking closes it.
///
/// `customerId` is set when only a pet is missing: the household it belongs to.
typealias AddClientScreen = @MainActor (
    _ session: Session,
    _ salon: Membership,
    _ customerId: String?,
    _ onCreated: @escaping @MainActor (_ customerId: String, _ petId: String?) -> Void,
    _ onClose: @escaping @MainActor () -> Void
) -> AnyView

@MainActor
enum BookingHook {
    /// Not here yet. While this is empty, a booking shows no "New client" and no "New pet".
    static let addClientScreen: AddClientScreen? = nil
}
