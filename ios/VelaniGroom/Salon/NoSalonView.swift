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
            EntryPage(title: title, text: text, welcomes: session, notice: notice) {
                if let notice {
                    StatusNote(.failed, notice: notice)
                        .comesIntoView(as: EntryPart.notice)
                }
                ClosedSalons(session: session)
                RowCard {
                    NavigationLink {
                        CreateSalonView(session: session)
                    } label: {
                        SetupRow(title: String(localized: "Create a new salon"))
                    }
                    .buttonStyle(RowPressStyle())
                    if session.person?.session.isStaff == false {
                        EntryDivider()
                        NavigationLink {
                            AccountView(session: session)
                        } label: {
                            SetupRow(title: String(localized: "Your account"))
                        }
                        .buttonStyle(RowPressStyle())
                    }
                }
                VStack(alignment: .leading, spacing: 0) {
                    if check == .working {
                        WorkingLine("Checking")
                            .environment(\.linksLead, true)
                    } else {
                        TextAction("Check for an invitation") { Task { await look() } }
                    }
                    if check == .nothing {
                        Text("No invitation for this email yet.")
                            .font(.footnote)
                            .foregroundStyle(Palette.secondaryText.color)
                            .padding(.horizontal, Metrics.space4)
                    }
                    LeaveButton(session: session)
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .announces(notice)
        }
    }

    /// Whoever just lost their salon reads that first, not that nobody ever invited them.
    private var closedName: String? {
        session.closedName ?? (session.declined == nil ? session.person?.closedSalons.last?.businessName : nil)
    }

    private var title: Text {
        closedName.map { Text("\($0) is closed") } ?? Text("No salon yet")
    }

    private var text: Text? {
        if closedName != nil {
            nil
        } else if let declined = session.declined {
            Text("You declined the invitation from \(declined.businessName). If that was a mistake, ask \(declined.inviterName) to invite you again.")
        } else {
            Text("No salon has invited \(email). If your salon already uses PomBop, ask its owner to invite this email.")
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
            if check == .nothing {
                AccessibilityNotification.Announcement(String(localized: "No invitation for this email yet.")).post()
            }
        } catch {
            if error == .signedOut {
                session.expire()
            } else {
                check = .failed(error)
            }
        }
    }
}
