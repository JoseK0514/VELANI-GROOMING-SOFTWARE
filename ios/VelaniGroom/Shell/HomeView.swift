import SwiftUI

/// What a signed-in person sees until Today, Calendar and Clients exist: who
/// they are, where they work, and the way out.
struct HomeView: View {
    let session: Session
    let salon: Membership

    var body: some View {
        NavigationStack {
            List {
                Section("Your account") {
                    if let person = session.person {
                        if !person.name.isEmpty {
                            FactRow(label: "Name", value: person.name)
                        }
                        FactRow(label: "Email", value: person.email)
                    }
                    FactRow(label: "Your role", value: salon.roles.text)
                }
                .headerProminence(.increased)

                if (session.person?.salons.count ?? 0) > 1 {
                    Section {
                        Button("Switch salon") { session.leaveSalon() }
                    }
                }

                Section {
                    SignOutButton(session: session)
                } footer: {
                    Text("Today, Calendar and Clients are not built yet. This screen shows that sign-in works.")
                }
            }
            .navigationTitle(Text(verbatim: salon.businessName))
        }
    }
}

/// Asks before it signs the phone out.
struct SignOutButton: View {
    let session: Session
    @State private var isAsking = false

    var body: some View {
        // The app's own red, which stays readable on white. The system's is too light there.
        Button("Sign out") { isAsking = true }
            .foregroundStyle(Palette.danger.color)
            .confirmationDialog("Sign out?", isPresented: $isAsking, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await session.signOut() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("You need a new code to sign in again.")
            }
    }
}
