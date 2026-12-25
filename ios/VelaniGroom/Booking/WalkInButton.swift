import SwiftUI

/// For a pet that is standing at the counter: books it for now and checks it
/// in. Owners and front desk see it.
struct WalkInButton: View {
    let session: Session
    let salon: Membership
    let locationId: String
    let onSaved: (DayVisit) -> Void
    /// Opens the visit of a pet that is here, for the price and the next step.
    let onOpen: (String) -> Void

    @State private var isOpen = false
    @State private var saved: [String: DayVisit] = [:]

    var body: some View {
        if salon.roles.owner || salon.roles.frontDesk {
            Button {
                saved = [:]
                isOpen = true
            } label: {
                Text("Book and check in")
                    .font(.body)
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: Metrics.minimumTarget)
                    .contentShape(Rectangle())
            }
            .tint(Palette.accentText.color)
            .sheet(isPresented: $isOpen, onDismiss: openOnlyOne) {
                NewBookingView(session: session, salon: salon, start: .init(purpose: .walkIn, locationId: locationId)) { visit in
                    saved[visit.id] = visit
                    onSaved(visit)
                }
            }
        }
    }

    private func openOnlyOne() {
        // One that comes back later needs nothing more now.
        guard saved.count == 1, let only = saved.values.first, only.status != .scheduled || only.dropOffFrom <= Date() else { return }
        onOpen(only.id)
    }
}
