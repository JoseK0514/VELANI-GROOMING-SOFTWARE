import SwiftUI

/// For a pet that is standing at the counter: books it for now and checks it
/// in. Owners and front desk see it.
struct WalkInButton: View {
    let session: Session
    let salon: Membership
    let locationId: String
    let onSaved: (DayVisit) -> Void
    /// Opens the visit once the pet is in, for the price and the next step.
    let onOpen: (String) -> Void

    @State private var isOpen = false
    @State private var saved: Set<String> = []

    var body: some View {
        if salon.roles.owner || salon.roles.frontDesk {
            Button {
                saved = []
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
                    saved.insert(visit.id)
                    onSaved(visit)
                }
            }
        }
    }

    private func openOnlyOne() {
        if saved.count == 1, let only = saved.first { onOpen(only) }
    }
}
