import SwiftUI

/// Chooses the screen from who is signed in and where they work.
struct SessionView: View {
    let session: Session
    @State private var lock: AppLock
    @Environment(\.scenePhase) private var scenePhase

    init(session: Session) {
        self.session = session
        _lock = State(initialValue: AppLock(session: session))
    }

    var body: some View {
        SessionScreen(session: session)
            .modifier(LeavesWhenIdle(session: session))
            .environment(lock)
            .background { LockWindow(lock: lock, session: session, isShown: lock.showsCover) }
            .task { await session.start() }
            // Whoever signed out without a connection is told to the server as soon as there is one.
            .task {
                for await _ in Connection.returns() { await session.settleLeaving() }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Task { await session.settleLeaving() } }
            }
    }
}

struct SessionScreen: View {
    let session: Session

    var body: some View {
        switch session.phase {
        case .starting:
            StartingView()
        case .unreachable(let failure, let isLeaving):
            UnreachableView(session: session, failure: failure, isLeaving: isLeaving)
        case .signedOut:
            SignInView(session: session)
        case .choosing(let place):
            ChooserView(session: session, place: place)
        case .goodbye:
            GoodbyeView(session: session)
        case .signedIn(let person):
            switch session.place {
            case .arrival(let arrival)?:
                ArrivalView(session: session, arrival: arrival)
            case .invitation(let invitation)?:
                InvitationView(session: session, invitation: invitation)
                    .id(invitation.id)
            case .chooseSalon(let salons)?:
                SalonPickerView(session: session, salons: salons)
            case .salon(let salon)?:
                // Another person's tabs start new, with nothing of the last one in them.
                MainTabs(session: session, salon: salon)
                    .id([person.session.id, salon.businessId])
            case .noSalon?, .none:
                NoSalonView(session: session)
            }
        }
    }
}

/// While the app asks the server who the stored token belongs to. It is the
/// launch screen, drawn again in the same place, so nothing moves in between.
/// Only when that takes long do words say what is happening.
struct StartingView: View {
    @State private var takesLong: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Only the picture, without words, however long it stands.
    private let isQuiet: Bool

    init(takesLong: Bool = false, isQuiet: Bool = false) {
        self.isQuiet = isQuiet
        _takesLong = State(initialValue: takesLong)
    }

    var body: some View {
        ZStack {
            Surfaces.brand.screen.color
            Image(.launchLogo)
        }
        .ignoresSafeArea()
        .overlay(alignment: .bottom) {
            if takesLong {
                Text("Opening PomBop")
                    .font(.body)
                    .foregroundStyle(Palette.secondaryText.color)
                    .multilineTextAlignment(.center)
                    .padding(Metrics.space24)
                    .transition(.opacity)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Opening PomBop")
        .task {
            guard !isQuiet else { return }
            try? await Task.sleep(for: .seconds(4))
            withAnimation(Motion.noticeIn.animation(reduced: reduceMotion)) { takesLong = true }
        }
    }
}

/// The phone holds a token and the server could not be asked about it.
struct UnreachableView: View {
    let session: Session
    let failure: APIFailure
    /// Whoever was here has left.
    var isLeaving = false

    var body: some View {
        ContentUnavailableView {
            if failure == .offline {
                Label("No connection", systemImage: "wifi.slash")
            } else {
                Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            Group {
                if isLeaving {
                    Text("The last person has left this screen. The next one can sign in once there is a connection.")
                } else if failure == .offline {
                    Text("PomBop needs a connection to open your salon. You are still signed in on this phone.")
                } else {
                    Text("You are still signed in on this phone. Try again in a moment.")
                }
            }
            .foregroundStyle(Palette.secondaryText.color)
        } actions: {
            Button { Task { await session.start() } } label: {
                Text("Try again")
                    .font(.body.weight(.semibold))
                    .fingerRoom()
            }
            if !isLeaving {
                SignOutButton(session: session)
                    .frame(minHeight: Metrics.minimumTarget)
            }
        }
        .background(Surfaces.brand.screen.color)
    }
}
