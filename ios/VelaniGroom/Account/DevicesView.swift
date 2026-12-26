import SwiftUI

/// Where the person is signed in, this phone first.
struct DevicesView: View {
    let session: Session
    @State private var model: DevicesModel
    @State private var isAsking = false
    private let loads: Bool

    init(session: Session, model: DevicesModel? = nil) {
        self.session = session
        self.loads = model == nil
        _model = State(initialValue: model ?? DevicesModel(session: session))
    }

    private var notice: Notice? { model.working == nil ? model.trouble?.notice : nil }

    var body: some View {
        AccountPage(
            title: String(localized: "Your devices"),
            failure: model.failure,
            isRead: model.devices != nil,
            onRetry: { await model.load() },
            notice: notice
        ) {
            RowCard {
                ForEach(sorted) { device in
                    if device != sorted.first { EntryDivider() }
                    row(device)
                }
            }
            result
            if !model.others.isEmpty, !model.isBusy {
                TextAction("Sign out everywhere else", isDestructive: true) { isAsking = true }
                    .confirmationDialog("Sign out everywhere else?", isPresented: $isAsking, titleVisibility: .visible) {
                        Button("Sign out everywhere else", role: .destructive) { Task { await model.signOutOthers() } }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text("Every other phone and computer needs a new sign-in, and so do shared devices where your PIN is open. You stay in here.")
                    }
            }
        }
        .refreshable { await model.load() }
        .task { if loads { await model.load() } }
        .confirmsIdentity(model.gate)
    }

    private var sorted: [SignedInDevice] {
        let all = model.devices ?? []
        return all.filter(\.isCurrent) + all.filter { !$0.isCurrent }
    }

    private func row(_ device: SignedInDevice) -> some View {
        OptionsRow(
            title: device.name,
            lines: lines(device),
            working: model.working == .endingOne && model.endingId == device.id ? String(localized: "Signing out") : nil,
            hasOptions: !device.isCurrent
        ) {
            Button("Sign out", role: .destructive) { Task { await model.signOut(device.id) } }
        }
        .disabled(model.isBusy)
    }

    private func lines(_ device: SignedInDevice) -> [String] {
        var lines = [device.isCurrent ? String(localized: "This device") : AccountWords.lastUsed(device.lastUsedAt, now: .now)]
        if device.isShared { lines.append(String(localized: "With your PIN, on a shared device")) }
        return lines
    }

    @ViewBuilder private var result: some View {
        Group {
            if model.working == .endingOthers {
                WorkingLine("Signing out")
                    .environment(\.linksLead, true)
            } else if let ended = model.ended, model.saved != nil {
                DoneNote(notice: AccountWords.ended(ended))
            } else if let notice {
                let isUnsure = model.trouble?.failure.maybeSaved == true
                VStack(alignment: .leading, spacing: 0) {
                    StatusNote(isUnsure ? .review : .failed, notice: notice)
                    if isUnsure {
                        Button { Task { await model.load() } } label: {
                            Text(model.isLoading ? "Checking" : "Check the list").font(.body.weight(.semibold)).fingerRoom()
                        }
                        .tint(Palette.accentText.color)
                        .disabled(model.isLoading)
                    }
                }
                .comesIntoView(as: EntryPart.notice)
            }
        }
        .padding(.horizontal, Metrics.space4)
    }
}
