import SwiftUI

/// Chooses the screen from who is signed in and where they work.
struct SessionView: View {
    let session: Session

    var body: some View {
        Group {
            switch session.phase {
            case .starting:
                StartingView()
            case .unreachable(let failure):
                UnreachableView(session: session, failure: failure)
            case .signedOut:
                SignInView(session: session)
            case .signedIn:
                switch session.place {
                case .invitation(let invitation)?:
                    InvitationView(session: session, invitation: invitation)
                        .id(invitation.id)
                case .chooseSalon(let salons)?:
                    SalonPickerView(session: session, salons: salons)
                case .salon(let salon)?:
                    MainTabs(session: session, salon: salon)
                        .id(salon.businessId)
                case .noSalon?, .none:
                    NoSalonView(session: session)
                }
            }
        }
        .task { await session.start() }
    }
}

/// While the app asks the server who the stored token belongs to.
struct StartingView: View {
    var body: some View {
        VStack(spacing: Metrics.space24) {
            Wordmark()
            PawProgress(size: 28)
                .foregroundStyle(Palette.secondaryText.color)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.screen.color)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Opening VELANI Groom")
    }
}

/// The phone holds a token and the server could not be asked about it.
struct UnreachableView: View {
    let session: Session
    let failure: APIFailure

    var body: some View {
        ContentUnavailableView {
            if failure == .offline {
                Label("No connection", systemImage: "wifi.slash")
            } else {
                Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            if failure == .offline {
                Text("VELANI Groom needs a connection to open your salon. You are still signed in on this phone.")
            } else {
                Text("You are still signed in on this phone. Try again in a moment.")
            }
        } actions: {
            Button("Try again") { Task { await session.start() } }
                .font(.body.weight(.semibold))
                .frame(minHeight: Metrics.minimumTarget)
            SignOutButton(session: session)
                .frame(minHeight: Metrics.minimumTarget)
        }
        .background(Palette.screen.color)
    }
}
