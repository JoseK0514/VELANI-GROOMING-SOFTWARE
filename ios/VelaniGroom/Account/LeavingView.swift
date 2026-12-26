import SwiftUI

/// Leaving a salon, handing it over, closing it, and deleting the account.
/// Each has its own name and says what it ends.

/// What the only owner of a salon can do with it.
struct Decision: Identifiable, Equatable {
    enum Kind: Hashable {
        case handOver, close
    }

    let kind: Kind
    let salon: DeletionSalon

    var id: String { "\(kind) \(salon.businessId)" }
}

/// One salon and what leaving it means. Its only owner finds the two ways out
/// in place, so nobody is sent elsewhere to look for them.
private struct SalonCard: View {
    let salon: DeletionSalon
    let onDecide: (Decision) -> Void

    var body: some View {
        RowCard {
            VStack(alignment: .leading, spacing: Metrics.space4) {
                Text(verbatim: salon.businessName)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                if salon.isOnlyOwner {
                    Text("You are its only owner. Choose what happens to it first.")
                        .fontWeight(.medium)
                        .foregroundStyle(Palette.caution.color)
                } else {
                    Text("You leave it. The salon carries on.")
                        .foregroundStyle(Palette.secondaryText.color)
                }
                if let visits = AccountWords.namedVisits(salon, now: .now) {
                    Text(verbatim: visits)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .font(.subheadline)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Metrics.space16)
            .accessibilityElement(children: .combine)
            if salon.isOnlyOwner {
                if salon.otherMembers > 0 {
                    EntryDivider()
                    EditRow(title: String(localized: "Make someone else an owner")) { onDecide(Decision(kind: .handOver, salon: salon)) }
                }
                EntryDivider()
                EditRow(title: String(localized: "Close the salon")) { onDecide(Decision(kind: .close, salon: salon)) }
            }
        }
    }
}

private struct DecisionSheet: View {
    let model: LeavingModel
    let decision: Decision

    var body: some View {
        switch decision.kind {
        case .handOver: HandOverSheet(model: model, salon: decision.salon)
        case .close: CloseSheet(model: model, salon: decision.salon)
        }
    }
}

private struct HandOverSheet: View {
    let model: LeavingModel
    let salon: DeletionSalon

    private var chosen: TeamMember? { model.people?.first { $0.id == model.personId } }

    var body: some View {
        ErrandSheet(
            model: model,
            work: [.readingPeople, .makingOwner],
            title: String(localized: "Make someone else an owner"),
            text: String(localized: "They can do everything you can in \(salon.businessName), also after you leave."),
            action: model.people == nil ? String(localized: "Try again") : String(localized: "Make owner"),
            canAct: model.people == nil || chosen != nil,
            done: Notice(head: String(localized: "\(chosen?.name ?? "") is an owner now."), detail: ""),
            onAct: {
                if model.people == nil {
                    await model.readPeople(of: salon.businessId)
                } else {
                    _ = await model.makeOwner(of: salon.businessId)
                }
            }
        ) {
            if let people = model.people {
                if people.isEmpty {
                    AccountText(String(localized: "Nobody else has joined yet. Someone has to accept an invitation first."))
                } else {
                    RowCard {
                        ForEach(people) { person in
                            if person.id != people.first?.id { EntryDivider() }
                            PickRow(title: person.name, isChosen: person.id == model.personId) { model.choose(personId: person.id) }
                        }
                    }
                }
            } else if model.working != nil {
                GhostRows(rows: 2)
            }
        }
        .task { if model.people == nil { await model.readPeople(of: salon.businessId) } }
    }
}

private struct CloseSheet: View {
    let model: LeavingModel
    let salon: DeletionSalon

    var body: some View {
        ErrandSheet(
            model: model,
            work: [.readingClosure, .closing],
            title: String(localized: "Close \(salon.businessName)"),
            text: String(localized: "Everybody loses access at once. You can open it again for 30 days. After that its clients, pets, photos and records are erased."),
            action: model.closure == nil ? String(localized: "Try again") : String(localized: "Close the salon"),
            canAct: model.closure == nil || model.matches(salon.businessName),
            isDestructive: model.closure != nil,
            done: Notice(
                head: String(localized: "\(salon.businessName) is closed"),
                detail: model.closed.map { String(localized: "You can open it again until \(AccountWords.plainDay($0.until, now: .now)).") } ?? ""
            ),
            onAct: {
                if model.closure == nil {
                    await model.readClosure(of: salon.businessId)
                } else {
                    _ = await model.close(salon.businessId, name: salon.businessName)
                }
            }
        ) {
            if let closure = model.closure {
                let lines = AccountWords.closureLines(closure, now: .now)
                if !lines.isEmpty {
                    VStack(alignment: .leading, spacing: Metrics.space8) {
                        ForEach(lines, id: \.self) { AccountText($0) }
                    }
                }
                EntryField(
                    label: "Write \(salon.businessName) to close it",
                    text: Binding(get: { model.typedName }, set: { model.type(name: $0) })
                )
                .autocorrectionDisabled()
            } else if model.working != nil {
                GhostRows(rows: 2)
            }
        }
        .task { if model.closure == nil { await model.readClosure(of: salon.businessId) } }
    }
}

/// Leaving one salon. The account and the other salons stay.
struct LeaveSalonView: View {
    let session: Session
    let salon: Membership
    @State private var model: LeavingModel
    @State private var decision: Decision?
    private let loads: Bool
    @Environment(\.dismiss) private var dismiss

    init(session: Session, salon: Membership, model: LeavingModel? = nil) {
        self.session = session
        self.salon = salon
        self.loads = model == nil
        _model = State(initialValue: model ?? LeavingModel(session: session))
    }

    private var shown: DeletionSalon? { model.salons?.first { $0.businessId == salon.businessId } }
    private var notice: Notice? { model.working == nil && model.trouble?.work == .leaving ? model.trouble?.notice : nil }

    var body: some View {
        AccountPage(
            title: String(localized: "Leave \(salon.businessName)"),
            failure: model.failure,
            isRead: model.salons != nil,
            onRetry: { await model.load() },
            notice: notice
        ) {
            if let shown {
                if shown.isOnlyOwner {
                    SalonCard(salon: shown) { decision = $0 }
                } else {
                    AccountText(String(localized: "You lose access to this salon. Your account and your other salons stay. To come back, an owner has to invite you."))
                    if let visits = AccountWords.namedVisits(shown, now: .now) { AccountText(visits) }
                    if let notice {
                        StatusNote(.failed, notice: notice)
                            .padding(.horizontal, Metrics.space4)
                            .comesIntoView(as: EntryPart.notice)
                    }
                    if model.working == .leaving {
                        WorkingLine("Leaving the salon")
                    } else {
                        Button("Leave the salon") {
                            Task { if await model.leave(salon.businessId) { dismiss() } }
                        }
                        .buttonStyle(.primaryDestructive)
                    }
                }
            }
        }
        .task { if loads { await model.load() } }
        .sheet(item: $decision) {
            model.reset()
            guard model.salons != nil, shown == nil else { return }
            // It closed in the sheet, so there is nothing left here.
            dismiss()
            Task { await model.refreshPerson() }
        } content: { DecisionSheet(model: model, decision: $0) }
        .confirmsIdentity(model.gate, isOn: decision == nil)
    }
}

/// What deleting the account means for each salon.
struct DeleteAccountView: View {
    let session: Session
    @State private var model: LeavingModel
    @State private var decision: Decision?
    private let loads: Bool

    init(session: Session, model: LeavingModel? = nil, decision: Decision? = nil) {
        self.session = session
        self.loads = model == nil
        _model = State(initialValue: model ?? LeavingModel(session: session))
        _decision = State(initialValue: decision)
    }

    var body: some View {
        AccountPage(
            title: String(localized: "Delete account"),
            failure: model.failure,
            isRead: model.salons != nil,
            onRetry: { await model.load() }
        ) {
            AccountText(String(localized: "This is for good. To stop working at one salon, leave that salon and keep your account."))
            ForEach(model.salons ?? []) { salon in
                SalonCard(salon: salon) { decision = $0 }
            }
            NavigationLink {
                LastPageView(session: session, model: model)
            } label: {
                Text("Continue")
            }
            .buttonStyle(.primary)
            .disabled(!model.canDelete)
        }
        .task { if loads { await model.load() } }
        .sheet(item: $decision) {
            let hasClosed = model.closed != nil
            model.reset()
            if hasClosed { Task { await model.refreshPerson() } }
        } content: { DecisionSheet(model: model, decision: $0) }
    }
}

/// The last page: exactly what is erased, and what the salon keeps.
struct LastPageView: View {
    let session: Session
    let model: LeavingModel

    private var notice: Notice? { model.working == nil && model.trouble?.work == .deleting ? model.trouble?.notice : nil }

    var body: some View {
        AccountPage(title: String(localized: "Delete your account?"), notice: notice) {
            if let person = session.person {
                part(String(localized: "Erased now")) {
                    Text("Your sign-in with \(SetupWords.wrapping(person.email)), your password, codes and PINs, and every device you are signed in on.")
                    if !person.salons.isEmpty {
                        Text("Your place in \(ListFormatter.localizedString(byJoining: person.salons.map(\.businessName))).")
                    }
                    ForEach(person.closedSalons) { salon in
                        Text("\(salon.businessName) stays closed. Nobody can open it again.")
                            .fontWeight(.medium)
                            .foregroundStyle(Palette.caution.color)
                    }
                }
                part(String(localized: "Kept by the salon")) {
                    Text("The visits, payments and signatures you recorded, with the name the salon wrote for you. They belong to the salon.")
                }
            }
            if let notice {
                StatusNote(.failed, notice: notice)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView(as: EntryPart.notice)
            }
            if model.working == .deleting {
                WorkingLine("Deleting your account")
            } else {
                Button("Delete my account") { Task { await model.deleteAccount() } }
                    .buttonStyle(.primaryDestructive)
                    .disabled(!model.canDelete)
            }
        }
        .onDisappear { if !model.isBusy { model.settle() } }
        .confirmsIdentity(model.gate)
    }

    private func part(_ title: String, @ViewBuilder _ words: () -> some View) -> some View {
        RowCard {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                Text(verbatim: title)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                    .accessibilityAddTraits(.isHeader)
                Group(content: words)
                    .font(.subheadline)
                    .foregroundStyle(Palette.secondaryText.color)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Metrics.space16)
        }
    }
}
