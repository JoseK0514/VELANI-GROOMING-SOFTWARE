import SwiftUI

/// For a person who works in more than one salon.
struct SalonPickerView: View {
    let session: Session
    let salons: [Membership]

    var body: some View {
        NavigationStack {
            EntryPage(
                title: Text("Choose a salon"),
                text: session.closedName.map { Text("\($0) is closed") },
                welcomes: session
            ) {
                RowCard {
                    ForEach(salons) { salon in
                        if salon != salons.first { EntryDivider() }
                        EditRow(title: salon.businessName, lines: [salon.roles.text]) { session.choose(salon) }
                    }
                }
                ClosedSalons(session: session)
                VStack(alignment: .leading, spacing: 0) {
                    NavigationLink {
                        AccountView(session: session)
                    } label: {
                        Text("Your account").fingerRoom()
                    }
                    .font(.body)
                    .tint(Palette.accentText.color)
                    .foregroundStyle(Palette.accentText.color)
                    .padding(.horizontal, Metrics.space4)
                    LeaveButton(session: session)
                }
            }
            .toolbar(.hidden, for: .navigationBar)
        }
    }
}

/// The way out: to the names on a phone the staff share, and signing out on any other.
struct LeaveButton: View {
    let session: Session

    var body: some View {
        if session.isShared {
            TextAction("Switch person") { Task { await session.switchPerson() } }
        } else {
            SignOutButton(session: session)
                .padding(.horizontal, Metrics.space4)
        }
    }
}
