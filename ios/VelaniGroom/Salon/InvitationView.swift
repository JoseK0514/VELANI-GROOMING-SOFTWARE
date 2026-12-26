import SwiftUI

/// A salon invited this email. The person joins or declines.
struct InvitationView: View {
    let invitation: Invitation
    @State private var model: InvitationModel
    @State private var isAsking = false

    init(session: Session, invitation: Invitation) {
        self.invitation = invitation
        _model = State(initialValue: InvitationModel(session: session))
    }

    init(model: InvitationModel, invitation: Invitation) {
        self.invitation = invitation
        _model = State(initialValue: model)
    }

    var body: some View {
        EntryPage(
            title: Text("Join \(invitation.businessName)?"),
            text: Text("\(invitation.inviterName) invited you. Accept only if you work there."),
            welcomes: model.session,
            notice: notice
        ) {
            EntryCard {
                EntryRow(label: "Salon", value: invitation.businessName)
                EntryDivider()
                EntryRow(label: "Your role", value: invitation.roles.text)
                EntryDivider()
                EntryRow(label: "Invited by", value: invitation.inviterName, note: invitation.inviterEmail)
            }
            if let notice {
                StatusNote(.failed, notice: notice)
                    .comesIntoView(as: EntryPart.notice)
            }
            VStack(spacing: Metrics.space8) {
                switch model.work {
                case .joining?:
                    WorkingLine(model.isSlow ? "Still waiting for the server" : "Joining")
                case .declining?:
                    WorkingLine(model.isSlow ? "Still waiting for the server" : "Declining")
                case .none:
                    Button("Join \(invitation.businessName)") { Task { await model.accept(invitation) } }
                        .buttonStyle(.primary)
                }
                LinkButton("Decline", isDestructive: true) { isAsking = true }
                    .disabled(model.work != nil)
                    .confirmationDialog("Decline \(invitation.businessName)?", isPresented: $isAsking, titleVisibility: .visible) {
                        Button("Decline", role: .destructive) { Task { await model.decline(invitation) } }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text("To join later, \(invitation.inviterName) would have to invite you again.")
                    }
            }
        }
        .announces(notice)
        .motion(Motion.noticeIn, value: notice)
    }

    private var notice: Notice? {
        guard let problem = model.problem else { return nil }
        let head = model.failed == .declining ? String(localized: "Not declined.") : String(localized: "Not joined.")
        switch problem {
        case .offline:
            return Notice(head: head, detail: String(localized: "Answering an invitation needs a connection."))
        case .noAnswer:
            return Notice(head: String(localized: "Not confirmed."), detail: String(localized: "The server did not answer. Trying again is safe."))
        case .closed:
            return Notice(head: head, detail: String(localized: "That invitation is no longer open."))
        }
    }
}
