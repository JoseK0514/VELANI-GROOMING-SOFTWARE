import SwiftUI

struct TeamPage: View {
    let model: SetupModel
    @State var sheet: SetupSheet? = nil

    /// The person signed in, when one question about them is the whole step: nobody else grooms, and they cannot be booked yet.
    private func soloist(_ book: SetupBook) -> TeamMember? {
        guard model.canEdit, let me = model.me else { return nil }
        let groomers = SetupPlans.groomers(book)
        if groomers.isEmpty { return me }
        let gap = SetupProgress(book).team
        return gap != nil && gap != .waitsForServices && groomers.allSatisfy { $0.id == me.id } ? me : nil
    }

    var body: some View {
        SetupPage(model: model, title: SetupPlace.team.title, sheet: $sheet) {
            if let book = model.book {
                if let me = soloist(book) {
                    SetupGroup(title: String(localized: "Who grooms here?")) {
                        Button("I groom") { sheet = .groomer(memberId: me.id) }
                            .buttonStyle(.primary)
                    }
                }
                SetupGroup {
                    RowCard {
                        ForEach(model.team) { member in
                            if member.id != model.team.first?.id { EntryDivider() }
                            NavigationLink {
                                MemberPage(model: model, memberId: member.id)
                            } label: {
                                MemberRow(member: member)
                            }
                            .buttonStyle(RowPressStyle())
                        }
                    }
                    if model.canEdit {
                        TextAction("Invite someone") { sheet = .invite }
                    }
                }
            }
        }
    }
}

private extension TeamMember {
    /// What keeps a groomer from being booked, for the line under their name.
    var gap: String? {
        guard roles.groomer else { return nil }
        if shifts.isEmpty { return String(localized: "No shifts yet") }
        return serviceIds.isEmpty ? String(localized: "No services yet") : nil
    }
}

private struct MemberRow: View {
    let member: TeamMember

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: member.name)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                Text(verbatim: member.roles.text)
                    .font(.subheadline)
                    .foregroundStyle(Palette.secondaryText.color)
                if member.status == .invited {
                    Text("Invited")
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
                if let gap = member.gap {
                    Text(verbatim: gap)
                        .font(.subheadline)
                        .fontWeight(.medium)
                        .foregroundStyle(Palette.caution.color)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            RowArrow()
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// One person on the team: what they may do, when they work, what they do and what they earn.
struct MemberPage: View {
    let model: SetupModel
    let memberId: String
    @State var sheet: SetupSheet? = nil
    @State private var isAsking = false
    @State private var endingId: String?
    @Environment(\.dismiss) private var dismiss

    private var member: TeamMember? { model.member(memberId) }

    var body: some View {
        SetupPage(
            model: model,
            title: model.isOffice ? SetupPlace.team.title : String(localized: "Your work"),
            info: member.flatMap { $0.status == .invited ? SetupInfo.invited($0.name, $0.email) : nil },
            sheet: $sheet
        ) {
            if let book = model.book, let member, member.status != .removed {
                details(member, book)
            } else if let saved = model.saved, saved.work == .removal {
                SavedLine(saved: saved, alignment: .leading)
            } else {
                QuietText(String(localized: "This person is not on the team."))
            }
        }
        // While a form is open it confirms its own save.
        .confirms(sheet == nil ? model.saved : nil)
        .announces(sheet == nil && model.trouble?.isOvertaken == false ? model.trouble?.notice : nil)
        .confirmationDialog(
            Text("Remove \(member?.name ?? "")?"),
            isPresented: $isAsking,
            titleVisibility: .visible,
            presenting: member
        ) { member in
            Button("Remove", role: .destructive) {
                // Once it is confirmed and read, there is nothing left to do here.
                saveOnPage(model) { await model.remove(member) } then: { dismiss() }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("They can no longer open this salon or be booked. Past visits keep their name.")
        }
    }

    private func edit(_ sheet: SetupSheet) -> (() -> Void)? {
        model.canEdit ? { self.sheet = sheet } : nil
    }

    @ViewBuilder
    private func details(_ member: TeamMember, _ book: SetupBook) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            Text(verbatim: member.name)
                .font(.title2)
                .fontWeight(.bold)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Metrics.space4)
                .accessibilityAddTraits(.isHeader)
            if member.status == .invited { invitation(member) }
        }
        RowCard {
            EditRow(
                title: String(localized: "Name and roles"),
                lines: [member.roles.text, SetupWords.wrapping(member.email)],
                action: edit(.roles(memberId: member.id))
            )
            if member.roles.groomer {
                EntryDivider()
                shifts(member)
                EntryDivider()
                services(member, book)
            }
            EntryDivider()
            EditRow(
                title: String(localized: "Commission and limits"),
                lines: SetupWords.pay(member),
                action: edit(.pay(memberId: member.id))
            )
        }
        daysOff(member, book)
        if model.canEdit, !SetupPlans.isLastOwner(member, book) {
            removal(member)
        }
    }

    /// Where an invited person stands, and the email about it, which an owner can send again.
    private func invitation(_ member: TeamMember) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            QuietText(SetupWords.invitation(member, in: model.zone))
            if model.working == .invitation {
                working(.invitation, member)
            } else if let saved = model.saved, saved.work == .invitation {
                SavedLine(saved: saved, alignment: .leading)
                    .padding(.horizontal, Metrics.space4)
            } else if model.canEdit {
                TextAction(member.invitationSentAt == nil ? "Send the email" : "Send the email again") {
                    saveOnPage(model) { await model.save([.invitation(memberId: member.id)], as: .invitation, about: member.name) }
                }
                .disabled(model.working != nil)
            }
            if let trouble = model.trouble, trouble.work == .invitation, !trouble.isOvertaken, sheet == nil {
                StatusNote(.failed, notice: trouble.notice)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.trouble)
    }

    private func working(_ work: SetupModel.Work, _ member: TeamMember) -> some View {
        HStack(spacing: Metrics.space8) {
            PawProgress(size: 22)
            Text(verbatim: work.line(member.name))
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.body)
        .foregroundStyle(Palette.secondaryText.color)
        .frame(minHeight: Metrics.minimumTarget)
        .padding(.horizontal, Metrics.space4)
        .accessibilityElement(children: .combine)
    }

    private func shifts(_ member: TeamMember) -> some View {
        let isNew = member.shifts.isEmpty
        return EditRow(
            title: String(localized: "Shifts"),
            lines: isNew ? [String(localized: "No shifts yet")] : SetupWords.shifts(of: member, at: model.locations),
            tone: isNew ? .warning : .quiet,
            action: edit(isNew && member.serviceIds.isEmpty ? .groomer(memberId: member.id) : .shifts(memberId: member.id))
        )
    }

    private func services(_ member: TeamMember, _ book: SetupBook) -> some View {
        let names = SetupWords.services(of: member, in: SetupPlans.servicesInUse(book))
        return EditRow(
            title: String(localized: "Services"),
            lines: [names.isEmpty ? String(localized: "No services yet") : names],
            tone: names.isEmpty ? .warning : .quiet,
            action: edit(.performs(memberId: member.id))
        )
    }

    // MARK: Days off

    private func daysOff(_ member: TeamMember, _ book: SetupBook) -> some View {
        let planned = book.timeOff.filter { $0.memberId == member.id }
        return SetupGroup(title: String(localized: "Days off")) {
            if planned.isEmpty {
                QuietText(String(localized: "None planned."))
            } else {
                EntryCard {
                    ForEach(planned) { timeOff in
                        if timeOff.id != planned.first?.id { EntryDivider() }
                        dayOff(timeOff, member)
                    }
                }
            }
            if let trouble = model.trouble, trouble.work == .timeOffEnded, !trouble.isOvertaken {
                StatusNote(.failed, notice: trouble.notice)
                    .padding(.horizontal, Metrics.space4)
            }
            if let saved = model.saved, saved.work == .timeOffEnded {
                SavedLine(saved: saved, alignment: .leading)
                    .padding(.horizontal, Metrics.space4)
            }
            if model.isOffice {
                TextAction("Add days off") { sheet = .timeOff(memberId: member.id) }
            }
        }
    }

    private func dayOff(_ timeOff: TimeOff, _ member: TeamMember) -> some View {
        let days = SetupWords.daysOff(timeOff)
        let isEnding = model.working == .timeOffEnded && endingId == timeOff.id
        return HStack(alignment: .center, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: days)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                if let note = timeOff.note {
                    Text(verbatim: note)
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if model.isOffice {
                Button {
                    endingId = timeOff.id
                    saveOnPage(model) { await model.save([.endTimeOff(id: timeOff.id)], as: .timeOffEnded, about: member.name) }
                } label: {
                    // The word keeps its place while the paw stands in for it.
                    Text("Remove")
                        .opacity(isEnding ? 0 : 1)
                        .overlay { if isEnding { PawProgress(size: 22) } }
                        .frame(minHeight: Metrics.minimumTarget)
                        .contentShape(Rectangle())
                }
                .tint(Palette.accentText.color)
                .disabled(model.working != nil)
                .accessibilityLabel(Text(verbatim: "\(days): \(String(localized: "Remove"))"))
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    }

    // MARK: Leaving the team

    private func removal(_ member: TeamMember) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            if model.working == .removal {
                working(.removal, member)
            } else {
                TextAction("Remove from the team", isDestructive: true) { isAsking = true }
                    .disabled(model.working != nil)
            }
            if let trouble = model.trouble, trouble.work == .removal, !trouble.isOvertaken, sheet == nil {
                StatusNote(trouble.visits == nil ? .failed : .review, notice: trouble.notice)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView()
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.trouble)
    }
}
