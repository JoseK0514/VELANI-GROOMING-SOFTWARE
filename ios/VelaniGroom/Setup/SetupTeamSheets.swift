import SwiftUI

private struct ServiceTicks: View {
    let services: [SalonService]
    @Binding var chosen: [String]

    var body: some View {
        FormGroup(title: "Services") {
            if services.isEmpty {
                QuietText(String(localized: "No services yet"))
            } else {
                RowCard {
                    ForEach(services) { service in
                        if service.id != services.first?.id { EntryDivider() }
                        PickRow(title: service.name.text(), isChosen: chosen.contains(service.id)) { chosen.toggle(service.id) }
                    }
                }
            }
        }
    }
}

/// One form that makes a person bookable. For someone who works alone it is the whole step.
struct GroomerSheet: View {
    let model: SetupModel
    let book: SetupBook
    let member: TeamMember
    @State private var draft: GroomerDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, member: TeamMember, location: SetupLocation) {
        self.model = model
        self.book = book
        self.member = member
        _draft = State(initialValue: GroomerDraft(member, book, at: location, newId: freshId))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: member.id == model.salon.memberId
                ? String(localized: "When do you groom?")
                : String(localized: "When does \(member.name) groom?"),
            action: String(localized: "Save"),
            isReady: draft.week.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .groomer,
            about: member.name
        ) {
            LocationPicker(locations: model.locations, chosenId: draft.locationId) { id in
                guard let next = model.location(id) else { return }
                let serviceIds = draft.serviceIds
                draft = GroomerDraft(member, book, at: next, newId: freshId)
                draft.serviceIds = serviceIds
            }
            WeekEditor(week: draft.week, off: "Day off", tried: tried) { draft.week = $0 }
            ServiceTicks(services: SetupPlans.servicesInUse(book), chosen: $draft.serviceIds)
        }
    }
}

struct ShiftsSheet: View {
    let model: SetupModel
    let book: SetupBook
    let member: TeamMember
    @State private var draft: GroomerDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, member: TeamMember, location: SetupLocation) {
        self.model = model
        self.book = book
        self.member = member
        _draft = State(initialValue: GroomerDraft(member, book, at: location, newId: freshId))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Shifts"),
            info: SetupInfo.shifts,
            action: String(localized: "Save shifts"),
            isReady: draft.week.faults.isEmpty,
            tried: $tried,
            plan: model.book.map(draft.shiftsPlan) ?? [],
            work: .shifts,
            about: member.name
        ) {
            LocationPicker(locations: model.locations, chosenId: draft.locationId) { id in
                guard let next = model.location(id) else { return }
                draft = GroomerDraft(member, book, at: next, newId: freshId)
            }
            WeekEditor(week: draft.week, off: "Day off", tried: tried, needsADay: false) { draft.week = $0 }
        }
    }
}

struct PerformsSheet: View {
    let model: SetupModel
    let member: TeamMember
    @State private var draft: GroomerDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, member: TeamMember, location: SetupLocation) {
        self.model = model
        self.member = member
        var draft = GroomerDraft(member, book, at: location, newId: freshId)
        draft.serviceIds = member.serviceIds
        _draft = State(initialValue: draft)
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Services \(member.name) does"),
            action: String(localized: "Save"),
            isReady: true,
            tried: $tried,
            plan: model.book.map(draft.performsPlan) ?? [],
            work: .performs,
            about: member.name
        ) {
            ServiceTicks(services: model.book.map(SetupPlans.servicesInUse) ?? [], chosen: $draft.serviceIds)
        }
    }
}

private struct RoleSwitches: View {
    @Binding var roles: Roles
    let tried: Bool
    /// True for the only owner, who cannot give the role up.
    var keepsOwner = false
    @State private var triedOwner = false

    var body: some View {
        FormGroup(title: "Roles") {
            EntryCard {
                SwitchRow(title: String(localized: "Groomer"), isOn: $roles.groomer)
                EntryDivider()
                SwitchRow(title: String(localized: "Front desk"), isOn: $roles.frontDesk)
                EntryDivider()
                SwitchRow(title: String(localized: "Owner"), isOn: Binding {
                    roles.owner
                } set: { isOn in
                    if keepsOwner { triedOwner = true } else { roles.owner = isOn }
                })
            }
            if triedOwner {
                Missing(String(localized: "The only owner. Make someone else an owner first."))
            }
            if tried, !roles.hasOne {
                Missing(String(localized: "Choose at least one role."))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: triedOwner)
    }
}

/// A person's name and email while they are invited, and what is wrong with them after a try.
private struct NameField: View {
    @Binding var name: String
    var prompt: LocalizedStringKey?
    let tried: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            EntryField(label: "Name", prompt: prompt, text: $name)
                .textContentType(.name)
                .textInputAutocapitalization(.words)
            if tried, name.isBlank {
                Missing(String(localized: "Write their name."))
            }
        }
    }
}

struct InviteSheet: View {
    let model: SetupModel
    let location: SetupLocation
    @State private var draft: InviteDraft
    @State private var tried = false

    init(model: SetupModel, location: SetupLocation) {
        self.model = model
        self.location = location
        _draft = State(initialValue: InviteDraft(at: location, newId: freshId))
    }

    private var plan: [SetupChange] { model.book.map(draft.plan) ?? [] }
    /// Once the person is invited, only what is left can still be sent.
    private var isInvited: Bool { model.member(draft.id) != nil }
    private var isEmailLeft: Bool { isInvited && plan.allSatisfy { $0.kind == .invitation } }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Invite someone"),
            info: SetupInfo.invite,
            action: isEmailLeft ? String(localized: "Send the email") : String(localized: "Invite"),
            isReady: model.book.map(draft.isReady) ?? false,
            tried: $tried,
            plan: plan,
            work: isEmailLeft ? .invitation : .invite,
            about: draft.name.trimmingCharacters(in: .whitespacesAndNewlines),
            isFixed: isInvited && model.saved?.work != .invite
        ) {
            NameField(name: $draft.name, prompt: "First and last name", tried: tried)
            VStack(alignment: .leading, spacing: Metrics.space8) {
                EntryField(label: "Email", text: $draft.email)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if tried, let mate = model.book.flatMap(draft.emailTaken) {
                    Missing(String(localized: "\(mate.name) already uses this email."))
                } else if tried, !Written.isWholeEmail(draft.email) {
                    Missing(String(localized: "Write the whole email address."))
                }
            }
            RoleSwitches(roles: $draft.roles, tried: tried)
            if draft.roles.groomer {
                FormGroup(title: "To book them right away") {
                    RowCard {
                        if !location.hours.isEmpty {
                            PickRow(title: String(localized: "Works the salon's hours"), isChosen: draft.worksSalonHours) {
                                draft.worksSalonHours.toggle()
                            }
                            EntryDivider()
                        }
                        PickRow(title: String(localized: "Does every service"), isChosen: draft.doesEveryService) {
                            draft.doesEveryService.toggle()
                        }
                    }
                }
                .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: draft.roles)
    }
}

struct RolesSheet: View {
    let model: SetupModel
    let member: TeamMember
    @State private var draft: RolesDraft
    @State private var tried = false

    init(model: SetupModel, member: TeamMember) {
        self.model = model
        self.member = member
        _draft = State(initialValue: RolesDraft(member))
    }

    /// The person signed in is about to give up the role that lets them change any of this.
    private var losesOwnRole: Bool {
        member.id == model.salon.memberId && member.roles.owner && !draft.roles.owner
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Name and roles"),
            info: SetupInfo.roles,
            action: String(localized: "Save"),
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .roles,
            about: draft.name.trimmingCharacters(in: .whitespacesAndNewlines)
        ) {
            NameField(name: $draft.name, tried: tried)
            VStack(alignment: .leading, spacing: Metrics.space8) {
                RoleSwitches(
                    roles: $draft.roles,
                    tried: tried,
                    keepsOwner: model.book.map { SetupPlans.isLastOwner(member, $0) } ?? false
                )
                if losesOwnRole {
                    QuietText(String(localized: "You will no longer be able to change these settings."), tone: .warning)
                        .transition(.opacity)
                }
            }
        }
        .animation(.easeInOut(duration: 0.2), value: losesOwnRole)
    }
}

struct PaySheet: View {
    let model: SetupModel
    let member: TeamMember
    @State private var draft: PayDraft
    @State private var tried = false

    init(model: SetupModel, member: TeamMember) {
        self.model = model
        self.member = member
        _draft = State(initialValue: PayDraft(member))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Commission and limits"),
            action: String(localized: "Save"),
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .pay,
            about: member.name
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                EntryCard {
                    LineField(label: "Commission", text: $draft.commission, unit: "%", prompt: "None", isDecimal: true)
                    EntryDivider()
                    LineField(label: "Most pets in a day", text: $draft.perDay, prompt: "No limit")
                    EntryDivider()
                    LineField(label: "Most pets at one time", text: $draft.atOnce, prompt: "No limit")
                }
                if tried, !draft.isReady {
                    Missing(String(localized: "Commission goes from 0 to 100. Limits are whole numbers."))
                }
            }
        }
    }
}

struct TimeOffSheet: View {
    let model: SetupModel
    let member: TeamMember
    @State private var draft: TimeOffDraft
    @State private var tried = false

    init(model: SetupModel, member: TeamMember) {
        self.model = model
        self.member = member
        _draft = State(initialValue: TimeOffDraft(member.id, today: model.today, newId: freshId))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Days off"),
            info: SetupInfo.timeOff(member.name),
            action: String(localized: "Add days off"),
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .timeOff,
            about: member.name
        ) {
            EntryCard {
                DayField(label: "First day", day: draft.firstDay, least: model.today) { draft.start(on: $0) }
                EntryDivider()
                DayField(label: "Last day", day: draft.lastDay, least: draft.firstDay) { draft.lastDay = $0 }
            }
            EntryField(label: "Note", prompt: "Optional", text: $draft.note)
        }
    }
}
