import SwiftUI

/// Signed in, with no salon and no invitation.
struct NoSalonView: View {
    let session: Session

    private enum Check: Equatable {
        case idle
        case working
        case nothing
        case failed(APIFailure)
    }

    @State private var check = Check.idle

    var body: some View {
        NavigationStack {
            EntryPage(title: Text("No salon yet"), text: text, welcomes: session, notice: notice) {
                if let notice {
                    StatusNote(.failed, notice: notice)
                        .comesIntoView(as: EntryPart.notice)
                }
                VStack(spacing: Metrics.space8) {
                    NavigationLink("Create a new salon") {
                        CreateSalonView(session: session)
                    }
                    .buttonStyle(.primary)

                    if check == .working {
                        WorkingLine("Checking")
                    } else {
                        LinkButton("Check for an invitation") { Task { await look() } }
                    }
                    if check == .nothing {
                        Text("No invitation for this email yet.")
                            .font(.footnote)
                            .foregroundStyle(Palette.secondaryText.color)
                    }
                    LinkButton("Sign out") { Task { await session.signOut() } }
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .announces(notice)
        }
    }

    private var text: Text {
        if let declined = session.declined {
            Text("You declined the invitation from \(declined.businessName). If that was a mistake, ask \(declined.inviterName) to invite you again.")
        } else {
            Text("No salon has invited \(email). If your salon already uses VELANI Groom, ask its owner to invite this email.")
        }
    }

    private var email: String {
        session.person?.email ?? ""
    }

    private var notice: Notice? {
        guard case .failed(let failure) = check else { return nil }
        let head = String(localized: "Not checked.")
        if failure == .offline {
            return Notice(head: head, detail: String(localized: "Checking needs a connection."))
        }
        return Notice(head: head, detail: String(localized: "The server did not answer. Try again."))
    }

    private func look() async {
        check = .working
        do {
            let person = try await session.account.me()
            check = person.invitations.isEmpty && person.salons.isEmpty ? .nothing : .idle
            session.update(person)
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                check = .failed(error)
            }
        }
    }
}
