import SwiftUI

/// The account and the ways out. Settings join it as they are built.
struct MoreView: View {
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
                    FactRow(label: "Salon", value: salon.businessName)
                    FactRow(label: "Your role", value: salon.roles.text)
                }
                .headerProminence(.increased)

                SetupSections(session: session, salon: salon)

                if (session.person?.salons.count ?? 0) > 1 {
                    Section {
                        Button("Switch salon") { session.leaveSalon() }
                    }
                }

                Section {
                    SignOutButton(session: session)
                }
            }
            .navigationTitle("More")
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
