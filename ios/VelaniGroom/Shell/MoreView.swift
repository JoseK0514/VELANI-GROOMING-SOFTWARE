import SwiftUI

/// The account, what the salon set up, and the ways out.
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

    @ViewBuilder private var account: some View {
        if let person = session.person {
            if person.session.isStaff { workingNow(person) } else { own(person) }
        }
    }

    /// A PIN opened the phone: who is working, and the way to the next person.
    private func workingNow(_ person: Person) -> some View {
        SetupGroup(title: String(localized: "Working now")) {
            EntryCard {
                EntryRow(label: "Name", value: person.name)
                EntryDivider()
                EntryRow(label: "Your role", value: salon.roles.text)
            }
            Button("Switch person") { Task { await session.switchPerson() } }
                .buttonStyle(.primary)
        }
    }

    private func own(_ person: Person) -> some View {
        SetupGroup(title: String(localized: "Your account")) {
            RowCard {
                link(
                    person.name.isEmpty ? SetupWords.wrapping(person.email) : person.name,
                    lines: (person.name.isEmpty ? [] : [SetupWords.wrapping(person.email)]) + [salon.roles.text]
                ) { AccountView(session: session) }
                EntryDivider()
                link(String(localized: "My PIN")) { MyPinView(session: session, salon: salon) }
                if salon.roles.owner {
                    EntryDivider()
                    link(String(localized: "Shared devices")) { SharedDevicesView(session: session, salon: salon) }
                }
                if person.salons.count > 1 {
                    EntryDivider()
                    EditRow(title: String(localized: "Switch salon"), side: salon.businessName) { session.leaveSalon() }
                }
            }
        }
    }

    private func link(_ title: String, lines: [String] = [], @ViewBuilder to page: @escaping () -> some View) -> some View {
        NavigationLink { page() } label: { SetupRow(title: title, lines: lines) }
            .buttonStyle(RowPressStyle())
    }

    @ViewBuilder private var waysOut: some View {
        // In a session a PIN opened, "Switch person" stands at the top already.
        if session.person?.session.isStaff == false { LeaveButton(session: session) }
    }
}

/// Asks before it signs the phone out.
struct SignOutButton: View {
    let session: Session
    @State private var isAsking = false

    var body: some View {
        // The app's own red, which stays readable on white. The system's is too light there.
        Button { isAsking = true } label: { Text("Sign out").fingerRoom() }
            .foregroundStyle(Palette.danger.color)
            .confirmationDialog("Sign out?", isPresented: $isAsking, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await session.signOut() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("To come back you sign in again on this iPhone.")
            }
    }
}
