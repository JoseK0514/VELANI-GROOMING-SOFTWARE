import SwiftUI

/// The account and the ways out. Settings join it as they are built.
struct MoreView: View {
    let session: Session
    let salon: Membership

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    Text("More")
                        .font(.largeTitle)
                        .fontWeight(.bold)
                        .foregroundStyle(Palette.text.color)
                        .padding(.horizontal, Metrics.space4)
                        .accessibilityAddTraits(.isHeader)
                    account
                    if salon.isOffice { ReviewRow(session: session, salon: salon) }
                    SetupSections(session: session, salon: salon)
                    PublicRows()
                    waysOut
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.top, Metrics.space8)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
            }
            .background(Palette.screen.color)
            // Keeps the page from passing behind the clock and the battery.
            .safeAreaInset(edge: .top, spacing: 0) {
                Color.clear
                    .frame(height: 0)
                    .background(Palette.screen.color)
            }
            .navigationTitle("More")
            .toolbar(.hidden, for: .navigationBar)
        }
    }

    private var account: some View {
        SetupGroup(title: String(localized: "Your account")) {
            EntryCard {
                if let person = session.person {
                    if !person.name.isEmpty {
                        EntryRow(label: "Name", value: person.name)
                        EntryDivider()
                    }
                    EntryRow(label: "Email", value: SetupWords.wrapping(person.email))
                    EntryDivider()
                }
                EntryRow(label: "Salon", value: salon.businessName)
                EntryDivider()
                EntryRow(label: "Your role", value: salon.roles.text)
            }
        }
    }

    private var waysOut: some View {
        VStack(alignment: .leading, spacing: 0) {
            if (session.person?.salons.count ?? 0) > 1 {
                TextAction("Switch salon") { session.leaveSalon() }
            }
            SignOutButton(session: session)
                .frame(minHeight: Metrics.minimumTarget)
                .padding(.horizontal, Metrics.space4)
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
