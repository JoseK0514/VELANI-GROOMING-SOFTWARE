import SwiftUI

/// A new booking, in a sheet over whatever screen asked for it: who it is
/// for, what each pet comes for, the day, and a time for each pet.
///
///     .sheet(isPresented: $isBooking) {
///         NewBookingView(session: session, salon: salon, start: .init(customerId: id, petId: petId)) { visit in … }
///     }
///
/// It closes itself. `onSaved` runs each time the server has saved a visit.
struct NewBookingView: View {
    private enum Adding: String, Identifiable {
        case client, pet
        var id: String { rawValue }
    }

    private let session: Session
    private let salon: Membership
    /// A booking that was handed in has been started by whoever made it.
    private let isPrepared: Bool
    @State private var model: BookingModel
    @State private var adding: Adding?
    @State private var showing: String?
    /// The unpaid visit that is open over the booking.
    @State private var unpaidId: String?
    /// How tall the day and the times are now, and how tall they have to stay while the services under them change.
    @State private var dayHeight: CGFloat = 0
    @State private var heldDayHeight: CGFloat?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize

    init(
        session: Session,
        salon: Membership,
        start: BookingModel.Start = .init(),
        onSaved: @escaping (DayVisit) -> Void
    ) {
        self.session = session
        self.salon = salon
        isPrepared = false
        _model = State(initialValue: BookingModel(session: session, salon: salon, start: start, onSaved: onSaved))
    }

    /// For a debug scene.
    init(session: Session, salon: Membership, prepared model: BookingModel) {
        self.session = session
        self.salon = salon
        isPrepared = true
        _model = State(initialValue: model)
    }

    private var booked: [PetBooking] { model.pets.filter { $0.saved != nil } }
    private var waiting: [PetBooking] { model.pets.filter { $0.saved == nil } }
    private var isWalkIn: Bool { model.purpose == .walkIn }
    private var notice: Notice? { model.pets.lazy.compactMap(\.notice).first }
    /// Some pets are booked and another one is not. What is left comes first.
    private var isPartial: Bool { !booked.isEmpty && !waiting.isEmpty }
    /// What a person chooses over the services. Once one of them changes, the day may take the height it needs again.
    private var choicesOverServices: [String] {
        waiting.map(\.id) + ["\(model.weeks)", "\(model.anyGroomer)", "\(model.suggestsDates)"]
    }

    var body: some View {
        SheetPage(
            title: title,
            text: bookedNames,
            action: action,
            canAct: model.isDone || model.needsAnotherDay || missing != nil || model.canSend,
            working: model.sendingLine,
            notice: model.isDone ? nil : notice,
            closeTitle: booked.isEmpty ? String(localized: "Cancel") : String(localized: "Close"),
            info: about,
            isSaved: model.isDone,
            showing: showing,
            onAct: act
        ) {
            VStack(alignment: .leading, spacing: Metrics.space24) { content }
                .frame(maxWidth: .infinity, alignment: .leading)
                .disabled(model.working != nil)
                .keepsItsPlace()
                .navigationDestination(item: $unpaidId, destination: unpaidVisit)
        }
        .motion(Motion.noticeIn, value: model.household?.id)
        .motion(Motion.noticeIn, value: model.balance)
        .motion(Motion.row, value: model.pets.map { [$0.id, $0.saved?.visit.id] })
        .motion(Motion.noticeIn, value: model.isDone)
        .motion(Motion.noticeIn, value: model.needsDeposit)
        .motion(Motion.swap, value: model.suggestsDates)
        .onChange(of: model.household?.id) { _, id in showing = id == nil ? nil : SheetPart.title }
        .onChange(of: missingPart) { _, part in
            // At the largest text the page goes to what happened first. The button leads to the part.
            if !typeSize.isAccessibilitySize { showing = part }
        }
        // The days take the place of the groomers, so reading goes on there.
        .onChange(of: isWalkIn) { _, _ in showing = "day" }
        .sensoryFeedback(trigger: model.isDone) { _, isDone in isDone ? .success : nil }
        .sensoryFeedback(trigger: notice) { _, notice in notice == nil ? nil : .error }
        .saysSaved(model.isDone ? Notice(head: title, detail: booked.map(\.pet.name).joined(separator: ", ")) : nil)
        .task {
            if !isPrepared { await model.load() }
        }
        .sheet(item: $adding, content: form)
    }

    @ViewBuilder
    private func form(_ what: Adding) -> some View {
        if what == .client {
            NewClientForm(
                session: session,
                salon: salon,
                search: model.search,
                onCreated: { client, pet in Task { await model.chooseNew(Household(client, pet)) } },
                onUseExisting: { client in Task { await model.choose(Household(client)) } }
            )
        } else if let household = model.household {
            NewPetForm(session: session, salon: salon, clientId: household.id, clientName: household.name) { pet in
                Task { await model.addNew(HouseholdPet(pet)) }
            }
        }
    }

    /// The visit where the money can be recorded. The booking under it stays as it is.
    private func unpaidVisit(_ id: String) -> some View {
        VisitView(
            model: VisitModel(session: session, salon: salon, visitId: id, onChange: { [model] _ in
                Task { await model.readUnpaid() }
            }),
            zone: model.zone,
            staff: (model.rules?.groomers ?? []).map { StaffMember(id: $0.id, name: $0.name, isGroomer: true) }
        )
    }

    // MARK: The head and the foot

    private var title: String {
        if model.isDone {
            if booked.allSatisfy({ $0.saved?.visit.status != .scheduled }) { return String(localized: "Booked and checked in") }
            return booked.count > 1 ? String(localized: "Appointments booked") : String(localized: "Appointment booked")
        }
        if isWalkIn && !model.isForLater { return String(localized: "Book and check in") }
        return model.startsAgain ? String(localized: "Next visit") : String(localized: "New appointment")
    }

    /// At the largest text one pet fills the screen, so the head names all of them.
    private var bookedNames: String? {
        guard model.isDone, typeSize.isAccessibilitySize, booked.count > 1 else { return nil }
        return booked.map(\.pet.name).formatted(.list(type: .and))
    }

    private var action: String? {
        if model.isDone { return String(localized: "Close") }
        guard model.household != nil, model.failure == nil, model.gaps.isEmpty else { return nil }
        if model.needsAnotherDay { return String(localized: "Choose another day") }
        if let missing { return missing.title }
        // The same booking can go again after a failure. After a refusal it is a new one.
        let isRefused = model.pets.contains { if case .booking = $0.trouble { true } else { false } }
        return notice != nil && !isRefused && !waiting.isEmpty ? String(localized: "Retry booking") : model.sendTitle
    }

    private func act() {
        if model.isDone {
            dismiss()
        } else if model.needsAnotherDay {
            Task { await model.chooseAnotherDay() }
        } else if let missing {
            bring(missing.part)
        } else {
            Task { await model.send() }
        }
    }

    /// What the salon asked for and nobody has chosen yet. The main button says so and leads there, so the page asks once.
    private var missing: (title: String, part: String)? {
        guard model.working == nil, !model.isDone else { return nil }
        if model.needsDeposit && model.depositCents == 0 { return (String(localized: "Add a deposit"), "deposit") }
        guard let refused = waiting.first(where: { $0.trouble != nil && !$0.mayBeSaved && $0.choice == nil }) else { return nil }
        return (String(localized: "Choose a time"), "times-\(refused.id)")
    }

    /// The same, to bring into view with the others left where they are.
    /// Once some pets are booked, what is booked and what is left show together.
    private var missingPart: String? {
        missing.map { isPartial && $0.part != "deposit" ? "standing" : $0.part }
    }

    /// Goes there again when the page was moved since.
    private func bring(_ part: String) {
        showing = nil
        Task { showing = part }
    }

    /// The one (i) of the page. It explains only what is on it.
    private var about: ScreenInfo? {
        guard !model.isDone else { return nil }
        var items: [ScreenInfo.Item] = []
        if model.suggestsDates, let lastDay = model.lastDay {
            items.append(.init(
                head: String(localized: "Dates"),
                text: String(localized: "The weeks count from the last visit, \(ClientWords.day(lastDay)). Every date here has room for these services. The place is taken once you book.")
            ))
        }
        if model.needsDeposit {
            items.append(.init(
                head: String(localized: "Deposit"),
                text: String(localized: "This client missed too many visits, so the salon asks for a deposit. An owner can book without one.")
            ))
        }
        if waiting.contains(where: { $0.quote.map { $0.price.fromCents != $0.price.toCents } ?? false }) {
            items.append(.init(
                head: String(localized: "Estimate"),
                text: String(localized: "The client agrees to the exact price before grooming starts.")
            ))
        }
        return items.isEmpty ? nil : ScreenInfo(title: String(localized: "About this appointment"), items: items)
    }

    // MARK: The page

    @ViewBuilder private var content: some View {
        if model.isDone {
            Confirmed(model: model)
                .transition(.opacity)
        } else if let failure = model.failure {
            if failure == .notFound {
                PartNote(
                    model.location == nil
                        ? String(localized: "This salon has no location in use. Ask its owner to add one.")
                        : String(localized: "The salon no longer has this record.")
                )
            } else {
                UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.load() } }
            }
        } else if !model.gaps.isEmpty {
            MissingSetup(gaps: model.gaps, isOwner: salon.roles.owner)
        } else if model.household == nil {
            Finder(model: model, onAdd: { adding = .client })
                .transition(.opacity)
        } else {
            if !booked.isEmpty {
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    Standing(model: model)
                    if isPartial { PartNote(String(localized: "What is booked stays booked if you close this.")) }
                }
                    .id("standing")
                    .transition(.opacity)
            }
            if isPartial {
                when
                services
                who
            } else if model.startsAgain {
                // A next visit is about its date, so the services come after it.
                who
                if hasDay {
                    VStack(alignment: .leading, spacing: Metrics.space24) { when }
                        // What is pressed under it stays where it is while the dates are looked for again.
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(minHeight: heldDayHeight, alignment: .top)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { dayHeight = $0 }
                        .onChange(of: choicesOverServices) { _, _ in heldDayHeight = nil }
                        .onChange(of: model.chosenDate) { _, date in
                            if date != nil { heldDayHeight = nil }
                        }
                }
                services
            } else {
                who
                services
                when
            }
        }
    }

    @ViewBuilder private var who: some View {
        ClientPart(model: model, onAdd: { adding = .pet })
            .transition(.opacity)
        OwesPart(visits: model.household?.unpaid) { unpaidId = $0 }
            .transition(.opacity)
    }

    private var services: some View {
        ForEach(waiting) { entry in
            ServicesPart(model: model, entry: entry) { heldDayHeight = dayHeight }
                .transition(.opacity)
        }
    }

    /// False when the last visit could not be read, so there is nothing to look for a day with.
    private var hasDay: Bool {
        !waiting.isEmpty && !(waiting.allSatisfy { $0.file == nil } && waiting.contains { $0.readFailure != nil })
    }

    @ViewBuilder private var when: some View {
        if model.startsAgain {
            ForEach(waiting) { BookedBefore(entry: $0, zone: model.zone) }
        }
        if !waiting.isEmpty, !isWalkIn, !model.startsAgain || hasDay {
            Group {
                if model.startsAgain, waiting.allSatisfy({ $0.file == nil }) {
                    // Until the last visit is read, nobody knows whether dates or days belong here.
                    HeldDay(pets: waiting.count)
                } else if model.suggestsDates {
                    DatesPart(model: model, waiting: waiting)
                } else {
                    DayPart(model: model)
                }
            }
            .id("day")
            .transition(.opacity)
        }
        if model.startsAgain {
            ForEach(waiting) { KeptBefore(model: model, entry: $0) }
        }
        if !model.suggestsDates || model.showsTimes {
            ForEach(waiting.filter { !$0.services.isEmpty }) { entry in
                Group {
                    if isWalkIn {
                        FreeNowPart(model: model, entry: entry)
                    } else {
                        TimesPart(model: model, entry: entry)
                    }
                }
                .id("times-\(entry.id)")
                .transition(.opacity)
            }
        }
        if model.needsDeposit, !waiting.isEmpty {
            DepositPart(model: model)
                .id("deposit")
                .transition(.opacity)
        }
    }
}

// MARK: Who it is for

private struct Finder: View {
    let model: BookingModel
    let onAdd: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            ClientsField(label: "Client or pet", text: Binding(
                get: { model.search },
                set: { text in
                    guard text != model.search else { return }
                    model.search = text
                    Task { await model.find(model.search) }
                }
            ), prompt: String(localized: "Name or phone"))
            .autocorrectionDisabled()
            .submitLabel(.search)
            ClientsLink("New client", action: onAdd)
            found
        }
    }

    @ViewBuilder private var found: some View {
        let search = model.search.trimmingCharacters(in: .whitespacesAndNewlines)
        if let failure = model.searchFailure {
            UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.find(model.search) } }
        } else if let households = model.households {
            if households.isEmpty {
                PartNote(search.isEmpty ? String(localized: "This salon has no clients yet.") : String(localized: "No client matches “\(search)”"))
            } else {
                RowCard {
                    ForEach(Array(households.enumerated()), id: \.element.id) { index, household in
                        if index > 0 { EntryDivider() }
                        Button { Task { await model.choose(household) } } label: { row(household) }
                            .buttonStyle(RowPressStyle())
                    }
                }
                .opacity(model.isSearching ? 0.45 : 1)
                .motion(Motion.swap, value: model.isSearching)
                if model.hasMore {
                    PartNote(String(localized: "Showing the first \(households.count)"))
                }
            }
        } else {
            WaitingCard(title: "Getting the clients")
        }
    }

    private func row(_ household: Household) -> some View {
        let pets = household.pets.filter(\.isActive).map(\.name).joined(separator: ", ")
        return HStack(spacing: Metrics.space12) {
            HouseholdLines(name: household.name, pets: pets.isEmpty ? String(localized: "No pets") : pets, phone: household.phone)
            RowArrow()
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(minHeight: 60)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A household's name, with its pets and phone under it.
private struct HouseholdLines: View {
    let name: String
    let pets: String?
    let phone: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name)
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Group {
                if let pets { Text(verbatim: pets) }
                if let phone {
                    // The number stays on one line, a little smaller where the largest text would break it.
                    Text(verbatim: DayWords.phone(phone))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
            }
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct ClientPart: View {
    let model: BookingModel
    let onAdd: () -> Void

    var body: some View {
        if let household = model.household {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                if model.startsAgain, model.bookable.count > 1 {
                    // The pets stand in the client's card, so the dates come into view.
                    RowCard {
                        client(household)
                        EntryDivider()
                        VStack(spacing: 0) { petRows }
                            .accessibilityElement(children: .contain)
                            .accessibilityLabel("Which pets")
                    }
                } else {
                    client(household)
                        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                }
                if let rules = model.rules, let location = model.location, rules.locations.count > 1 {
                    LocationMenu(locations: rules.locations, current: location) { id in
                        Task { await model.chooseLocation(id) }
                    }
                    .disabled(!model.canLeaveHousehold)
                }
                if model.bookable.isEmpty {
                    PartNote(String(localized: "This client has no pet that can be booked."))
                    if model.canLeaveHousehold { ClientsLink("New pet", action: onAdd) }
                }
                if model.bookable.count > 1, !model.startsAgain {
                    VStack(alignment: .leading, spacing: Metrics.space8) {
                        FieldTitle("Which pets")
                            .padding(.top, Metrics.space8)
                        RowCard { petRows }
                    }
                }
            }
        }
    }

    /// A next visit is for this client and these pets, and so is a booking that has begun to be saved.
    private var hasOptions: Bool {
        !model.startsAgain && !model.pets.contains { $0.saved != nil }
    }

    private func client(_ household: Household) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: Metrics.space12) {
                HouseholdLines(
                    name: household.name,
                    pets: model.bookable.count == 1 ? model.bookable.first?.name : nil,
                    // Whoever books a next visit comes from this client, and is here for a date.
                    phone: model.startsAgain ? nil : household.phone
                )
                if hasOptions {
                    OptionsMenu(label: String(localized: "Options for \(household.name)")) {
                        if !model.bookable.isEmpty { Button("New pet", action: onAdd) }
                        Button("Change client") { Task { await model.leaveHousehold() } }
                    }
                    .disabled(!model.canLeaveHousehold)
                }
            }
            BalanceLine(model: model)
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, hasOptions ? Metrics.space4 : Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    }

    @ViewBuilder private var petRows: some View {
        let choices = model.bookable.filter { model.entry($0.id)?.saved == nil }
        ForEach(Array(choices.enumerated()), id: \.element.id) { index, pet in
            if index > 0 { EntryDivider() }
            PickRow(title: pet.name, picksSeveral: true, isChosen: model.entry(pet.id) != nil) { Task { await model.toggle(pet) } }
        }
    }
}

/// Whether the client owes something from before. What it owes has a card of its own.
private struct BalanceLine: View {
    let model: BookingModel

    var body: some View {
        switch model.balance {
        case .hidden, .owed:
            EmptyView()
        case .checking:
            line("Checking balance")
        case .clear:
            line("No balance due")
        case .unread:
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Metrics.space12) { unread }
                VStack(alignment: .leading, spacing: 0) { unread }
            }
        }
    }

    private func line(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
            .transition(.opacity)
    }

    @ViewBuilder private var unread: some View {
        line("Couldn't check earlier visits")
        Button { Task { await model.readUnpaid(again: true) } } label: { Text("Try again").fingerRoom() }
            // The room for a finger reaches over the lines beside it, so the line is as tall as with no button and nothing under it moves.
            .padding(.vertical, -Metrics.space12)
            .font(.subheadline.weight(.semibold))
            .multilineTextAlignment(.leading)
            .tint(Palette.accentText.color)
    }
}

/// Where each pet of this booking stands once the server saved some of them.
private struct Standing: View {
    let model: BookingModel

    var body: some View {
        EntryCard {
            ForEach(Array(model.pets.enumerated()), id: \.element.id) { index, entry in
                if index > 0 { EntryDivider() }
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                    Image(systemName: entry.saved == nil ? "circle" : "checkmark.circle.fill")
                        .font(.title3)
                        .foregroundStyle(entry.saved == nil ? Palette.secondaryText.color : Palette.positive.color)
                        .accessibilityHidden(true)
                    lines(entry)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func lines(_ entry: PetBooking) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: entry.standing)
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Group {
                if let visit = entry.saved?.visit {
                    Text(verbatim: BookingWords.whenAndWho(visit, in: model.zone))
                } else if let choice = entry.choice, let day = model.day {
                    Text(verbatim: "\(BookingWords.dayTitle(day)), \(BookingWords.place(choice, in: model.zone))")
                }
                if entry.wasSavedBefore {
                    Text("The first try had been saved, so this is the time it has.")
                }
            }
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
        }
        .multilineTextAlignment(.leading)
    }
}

// MARK: What each pet comes for, and when

extension BookingModel {
    /// In a next visit, a groomer who cannot do what was just chosen is named under the services, where the person is.
    fileprivate func saysGroomerByServices(_ entry: PetBooking) -> Bool {
        startsAgain && suggestsDates && !isSameAsLast(entry) && groomerOfLast(entry)?.problem == .otherServices
    }

    /// The services of the last visit come first in a next one, so the others open under them and nothing that was pressed moves.
    fileprivate func offers(for entry: PetBooking) -> [Offer] {
        let all = services(for: entry.id)
        guard startsAgain, let last = entry.last else { return all }
        let before = Set(last.detail.services.map(\.id))
        return all.filter { before.contains($0.id) } + all.filter { !before.contains($0.id) }
    }
}

/// A try from before that nobody saw an answer to turned out to be booked.
private struct BookedBefore: View {
    let entry: PetBooking
    let zone: TimeZone

    var body: some View {
        if let visit = entry.bookedBefore {
            StatusNote(.review, notice: Notice(
                head: String(localized: "\(entry.pet.name) was already booked."),
                detail: BookingWords.whenAndWho(visit, in: zone)
            ))
            .padding(.horizontal, Metrics.space4)
        }
    }
}

/// What was left unfinished for this pet, with a way to go on with it.
private struct KeptBefore: View {
    let model: BookingModel
    let entry: PetBooking

    var body: some View {
        if let kept = BookingWords.kept(entry, in: model) {
            StatusNote(.review, notice: kept, link: NoticeLink(title: "Continue with it") {
                Task { await model.useKept(entry.id) }
            })
            .tint(Palette.accentText.color)
            .padding(.horizontal, Metrics.space4)
        }
    }
}

/// What is not as it was at the last visit, in one sentence each.
private struct SinceLastNotes: View {
    let model: BookingModel
    let entries: [PetBooking]

    var body: some View {
        ForEach(entries) { entry in
            ForEach(Array(model.sinceLast(entry).enumerated()), id: \.offset) { _, change in
                let text = BookingWords.sinceLast(change)
                PartNote(entries.count > 1 ? String(localized: "\(entry.pet.name): \(text)") : text)
            }
        }
    }
}

private struct ServicesPart: View {
    let model: BookingModel
    let entry: PetBooking
    /// Runs before a service changes.
    let onTouch: () -> Void
    @State private var showsAll = false

    var body: some View {
        let offers = model.offers(for: entry)
        let changes = model.sinceLast(entry)
        // A next visit is about its date. The other services wait behind a link, unless one has to be replaced.
        let isShort = model.startsAgain && !showsAll && model.isSameAsLast(entry) && !entry.services.isEmpty && changes.allSatisfy(\.isPrice)
        let shown = isShort ? offers.filter { entry.services.contains($0.id) } : offers
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: model.pets.count > 1 ? String(localized: "Services for \(entry.pet.name)") : String(localized: "Services"))
            if !model.startsAgain {
                BookedBefore(entry: entry, zone: model.zone)
                KeptBefore(model: model, entry: entry)
            }
            if entry.file == nil {
                if let failure = entry.readFailure {
                    UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.readTimes(entry.id) } }
                } else {
                    HeldChoices(count: model.rules?.services.count ?? 3, label: "Getting the services")
                }
            } else if offers.isEmpty {
                PartNote(String(localized: "No service has a price for a pet this size. An owner adds the prices."))
            } else {
                card(shown)
            }
            if !model.startsAgain {
                SinceLastNotes(model: model, entries: [entry])
            }
            if model.saysGroomerByServices(entry), let groomer = model.groomerOfLast(entry), let cannot = BookingWords.lastGroomer(groomer) {
                PartNote(cannot)
            }
            if shown.count < offers.count {
                ClientsLink("Other services") { showsAll = true }
                    .endsPart()
            }
        }
        .motion(Motion.row, value: shown.map(\.id))
    }

    /// Once something changed, the other services stay open.
    private func touch() {
        onTouch()
        showsAll = true
    }

    private func card(_ shown: [BookingModel.Offer]) -> some View {
        RowCard {
            if let last = entry.last {
                PickRow(
                    title: String(localized: "Same as last time"),
                    picksSeveral: true,
                    value: ClientWords.day(last.serviceDate),
                    isChosen: model.isSameAsLast(entry)
                ) {
                    touch()
                    Task { await model.toggleAgain(entry.id) }
                }
                EntryDivider()
            }
            ForEach(Array(shown.enumerated()), id: \.element.id) { index, offer in
                if index > 0 { EntryDivider() }
                PickRow(
                    title: offer.service.name.text(in: .current),
                    picksSeveral: true,
                    value: DayWords.price(from: offer.price.fromCents, to: offer.price.toCents),
                    isChosen: entry.services.contains(offer.id)
                ) {
                    touch()
                    Task { await model.toggleService(offer.id, for: entry.id) }
                }
            }
            if !entry.services.isEmpty, entry.readFailure == nil {
                EntryDivider()
                TotalRow(quote: entry.quote, isReading: entry.isReading || (model.suggestsDates && model.isFindingDays))
            }
        }
    }
}

extension View {
    /// For a link that ends a part of the page. The room for a finger under its words
    /// is part of the gap to the next one, so every part is as far from the next.
    fileprivate func endsPart() -> some View {
        padding(.bottom, -Metrics.space12)
    }
}

/// What the chosen services come to, and how long they take. It keeps its place while the server works it out.
private struct TotalRow: View {
    let quote: SuitableDays.Quote?
    let isReading: Bool

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                name
                Spacer(minLength: 0)
                amount(.trailing)
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name
                amount(.leading)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .opacity(isReading ? 0.45 : 1)
        .motion(Motion.swap, value: isReading)
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        Text("Estimate")
            .font(.headline)
            .foregroundStyle(Palette.text.color)
    }

    private func amount(_ side: HorizontalAlignment) -> some View {
        VStack(alignment: side, spacing: 2) {
            Text(verbatim: quote.map { DayWords.price(from: $0.price.fromCents, to: $0.price.toCents) } ?? " ")
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Text(verbatim: quote.map { BookingWords.duration($0.minutes) } ?? " ")
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
        }
        .monospacedDigit()
        .multilineTextAlignment(side == .leading ? .leading : .trailing)
    }
}

/// The next dates that have room for every pet, some weeks after the last visit.
private struct DatesPart: View {
    let model: BookingModel
    let waiting: [PetBooking]

    var body: some View {
        if !waiting.contains(where: { $0.file == nil && $0.readFailure != nil }) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                HStack(spacing: Metrics.space8) {
                    GroupTitle(title: String(localized: "Day"))
                    Spacer(minLength: 0)
                    OptionsMenu(label: String(localized: "Options for the date")) { options }
                }
                .frame(minHeight: Metrics.minimumTarget)
                if model.weekChoices.count > 1 { weeks }
                ForEach(gone, id: \.self) { PartNote($0) }
                if model.startsAgain { SinceLastNotes(model: model, entries: waiting) }
                dates
            }
        }
    }

    private var groomers: [LastGroomer] { waiting.compactMap(model.groomerOfLast) }

    /// Why a date cannot be with the groomer of the last visit, once for each of them.
    private var gone: [String] {
        var lines: [String] = []
        let groomers = waiting.filter { !model.saysGroomerByServices($0) }.compactMap(model.groomerOfLast)
        for line in groomers.compactMap(BookingWords.lastGroomer) where !lines.contains(line) { lines.append(line) }
        return lines
    }

    private var canChangeGroomer: Bool {
        groomers.contains { $0.problem == nil } && (model.rules?.groomers.count ?? 0) > 1
    }

    /// With no date to choose, the way on stands next to the reason instead of in the menu.
    private var asksForOthers: Bool {
        canChangeGroomer && !model.anyGroomer && model.daysFailure == nil && model.suitable?.days.isEmpty == true
    }

    @ViewBuilder private var options: some View {
        if model.chosenDate != nil, !model.showsTimes {
            Button("Other times that day") { Task { await model.showTimes() } }
        }
        Button("Another date") { Task { await model.lookForDay() } }
        if canChangeGroomer, !asksForOthers {
            Button(model.anyGroomer ? "Same groomer as last time" : "Any groomer") { Task { await model.chooseAnyGroomer(!model.anyGroomer) } }
        }
    }

    private var weeks: some View {
        Picker("Weeks after the last visit", selection: Binding(
            get: { model.weeks },
            set: { choice in Task { await model.chooseWeeks(choice) } }
        )) {
            ForEach(model.weekChoices, id: \.self) { choice in
                Text(verbatim: BookingWords.weeks(choice)).tag(choice)
            }
        }
        .pickerStyle(.segmented)
    }

    private var isLooking: Bool { model.isFindingDays || waiting.contains { $0.file == nil } }

    @ViewBuilder private var dates: some View {
        if let failure = model.daysFailure {
            InPlaceOfDates(pets: waiting.count) {
                UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.tryDaysAgain() } }
            }
        } else if waiting.contains(where: { $0.file != nil && $0.services.isEmpty }) {
            InPlaceOfDates(pets: waiting.count) {
                CardLine(String(localized: "Choose the services to see the dates."))
            }
        } else if let suitable = model.suitable {
            Group {
                if suitable.days.isEmpty {
                    InPlaceOfDates(pets: waiting.count) {
                        CardLine(BookingWords.noDates(model))
                        if asksForOthers {
                            Button { Task { await model.chooseAnyGroomer(true) } } label: { Text("Any groomer").fingerRoom() }
                                .font(.body.weight(.semibold))
                                .tint(Palette.accentText.color)
                                .padding(.horizontal, Metrics.space16)
                                .padding(.bottom, Metrics.space4)
                        }
                    }
                } else {
                    RowCard {
                        ForEach(Array(suitable.days.enumerated()), id: \.element.serviceDate) { index, day in
                            if index > 0 { EntryDivider() }
                            PickRow(title: BookingWords.dayTitle(day.serviceDate), lines: lines(day), isChosen: day.serviceDate == model.chosenDate) {
                                Task { await model.chooseDate(day.serviceDate) }
                            }
                        }
                    }
                }
            }
            .opacity(isLooking ? 0.45 : 1)
            .disabled(isLooking)
            .motion(Motion.swap, value: isLooking)
        } else {
            HeldDates(pets: waiting.count)
        }
    }

    private func lines(_ day: SuitableDay) -> [String] {
        waiting.compactMap { entry in
            guard let place = model.place(on: day, of: entry.id) else { return nil }
            let text = BookingWords.place(place, in: model.zone)
            return waiting.count > 1 ? String(localized: "\(entry.pet.name): \(text)") : text
        }
    }
}

/// Words where the dates would be. They take the room of three dates, so the services under them stay where they are.
private struct InPlaceOfDates<Content: View>: View {
    let pets: Int
    @ViewBuilder let content: Content

    var body: some View {
        EntryCard {
            ZStack(alignment: .topLeading) {
                HeldDates(pets: pets)
                    .hidden()
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 0) { content }
            }
        }
    }
}

/// The day while the last visit is read, as tall as what comes.
private struct HeldDay: View {
    let pets: Int

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Day"))
                .frame(minHeight: Metrics.minimumTarget)
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(Palette.fill.color)
                .frame(height: 32)
                .accessibilityHidden(true)
            HeldDates(pets: pets)
        }
    }
}

/// Gray rows as tall as the dates on their way.
private struct HeldDates: View {
    let pets: Int
    @ScaledMetric(relativeTo: .body) private var barHeight: CGFloat = 14

    var body: some View {
        EntryCard {
            ForEach(0..<3, id: \.self) { index in
                if index > 0 { EntryDivider() }
                PickRow(title: " ", lines: Array(repeating: " ", count: pets), isChosen: false) {}
                    .hidden()
                    .overlay(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 4, style: .continuous)
                            .fill(Palette.fill.color)
                            .frame(maxWidth: 180)
                            .frame(height: barHeight)
                            .padding(.horizontal, Metrics.space16)
                    }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Looking for dates with room")
    }
}

private struct DayPart: View {
    let model: BookingModel

    var body: some View {
        let day = model.day ?? model.today
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Day"))
            if model.startsAgain { SinceLastNotes(model: model, entries: model.pets.filter { $0.saved == nil }) }
            DaysGrid(
                days: BookingDates.week(of: day),
                day: day,
                today: model.today,
                isClosed: { model.isClosed($0) },
                notBefore: model.today,
                onChoose: { one in Task { await model.chooseDay(one) } },
                onMove: { step in
                    Task { await model.chooseDay(max(BookingDates.adding(days: 7 * step, to: day), model.today)) }
                }
            )
            if model.isReturning {
                ClientsLink("Show the suggested dates") { Task { await model.showDates() } }
                    .endsPart()
            }
        }
    }
}

private struct TimesPart: View {
    let model: BookingModel
    let entry: PetBooking

    var body: some View {
        let first = model.firstGroomer(of: entry)
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: model.pets.count > 1 ? String(localized: "Drop-off for \(entry.pet.name)") : String(localized: "Drop-off"))
            if let failure = entry.readFailure {
                UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.readTimes(entry.id) } }
            } else {
                TimesList(
                    open: entry.open,
                    zone: model.zone,
                    usualId: first?.id,
                    usualNote: first?.isUsual == false ? "Last time" : "Usual groomer",
                    choice: entry.choice,
                    isReading: entry.isReading,
                    empty: model.isClosedDay
                        ? String(localized: "The salon is closed that day. Choose another day.")
                        : String(localized: "No groomer has an open time this day. Choose another day."),
                    onChoose: { model.chooseTime($0, for: entry.id) }
                )
            }
        }
    }
}

/// For a pet that is already here: who can take it now or, when nobody can, the next times today.
private struct FreeNowPart: View {
    let model: BookingModel
    let entry: PetBooking

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: model.pets.count > 1 ? String(localized: "Groomer for \(entry.pet.name)") : String(localized: "Groomer"))
            if let failure = entry.readFailure {
                UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.readTimes(entry.id) } }
            } else if let open = entry.open {
                choices(open)
                    .opacity(entry.isReading ? 0.45 : 1)
                    .disabled(entry.isReading)
                    .motion(Motion.swap, value: entry.isReading)
            } else {
                WaitingCard(title: "Looking for a groomer with a place")
            }
        }
    }

    private func choices(_ open: OpenTimes) -> some View {
        let isClosed = model.isClosed(model.today)
        let free = isClosed ? [] : model.hereNow(open)
        let later = isClosed || !free.isEmpty ? [] : model.laterToday(open)
        return RowCard {
            if isClosed {
                CardLine(String(localized: "The salon is closed today."))
            } else if free.isEmpty {
                CardLine(later.isEmpty ? String(localized: "No one has an open time left today.") : String(localized: "No one is free right now"))
            }
            ForEach(Array(free.enumerated()), id: \.element.groomer.id) { index, choice in
                if index > 0 { EntryDivider() }
                PickRow(
                    title: choice.groomer.name,
                    value: choice.dropOff.isWindow ? BookingWords.time(choice.dropOff, in: model.zone) : nil,
                    isChosen: entry.choice?.groomer.id == choice.groomer.id
                ) {
                    model.chooseTime(choice, for: entry.id)
                }
            }
            ForEach(Array(later.enumerated()), id: \.offset) { _, choice in
                EntryDivider()
                PickRow(
                    title: BookingWords.time(choice.dropOff, in: model.zone),
                    value: choice.groomer.name,
                    isChosen: entry.choice == choice
                ) {
                    model.chooseTime(choice, for: entry.id)
                }
            }
        }
    }
}

private struct DepositPart: View {
    private static let step = 500
    let model: BookingModel

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Deposit"))
            EntryCard {
                AmountStepper(
                    title: model.pets.count > 1 ? String(localized: "For each pet") : model.pets.first?.pet.name ?? "",
                    value: DayWords.money(model.depositCents),
                    canLower: model.depositCents > 0,
                    canRaise: true,
                    lower: { model.setDeposit(model.depositCents - Self.step) },
                    raise: { model.setDeposit(model.depositCents + Self.step) }
                )
            }
        }
    }
}

// MARK: Saved

/// Everything the server saved. One pet has each fact on a row of its own. Of
/// several, each has a few lines in one card, so all of them are in sight at once.
private struct Confirmed: View {
    let model: BookingModel

    var body: some View {
        let saved = model.pets.compactMap { entry in entry.saved.map { (entry: entry, visit: $0.visit) } }
        if saved.count > 1 {
            EntryCard {
                ForEach(Array(saved.enumerated()), id: \.element.entry.id) { index, pet in
                    if index > 0 { EntryDivider() }
                    row(pet.entry, pet.visit)
                }
            }
        } else if let only = saved.first {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                GroupTitle(title: only.entry.pet.name)
                card(only.visit)
                if only.entry.wasSavedBefore { PartNote(savedBefore) }
            }
        }
    }

    private var savedBefore: String { String(localized: "The first try had been saved, so this is the time it has.") }
    /// The title says it for all of them, unless only some stayed.
    private var someStayed: Bool { Set(model.pets.map(\.isHere)).count > 1 }
    private var deposit: Int? { model.needsDeposit && model.depositCents > 0 ? model.depositCents : nil }

    private func row(_ entry: PetBooking, _ visit: DayVisit) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: entry.pet.name)
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Group {
                Text(verbatim: BookingWords.whenAndWho(visit, in: model.zone))
                    .foregroundStyle(Palette.text.color)
                if someStayed, visit.status != .scheduled {
                    Text("Checked in at \(DayWords.time(visit.statusSince, in: model.zone))")
                }
                Text(verbatim: DayWords.services(visit.services))
                Text("Estimate: \(DayWords.price(from: visit.quotedFromCents, to: visit.quotedToCents))")
                if let deposit { Text("Deposit to collect: \(DayWords.money(deposit))") }
                if entry.wasSavedBefore { Text(verbatim: savedBefore) }
            }
            .font(.subheadline)
            .monospacedDigit()
            .foregroundStyle(Palette.secondaryText.color)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .accessibilityElement(children: .combine)
    }

    private func card(_ visit: DayVisit) -> some View {
        EntryCard {
            EntryRow(label: "Day", value: DayWords.dateLine(visit.dropOffFrom, in: model.zone))
            EntryDivider()
            EntryRow(label: "Drop-off", value: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: model.zone))
            EntryDivider()
            EntryRow(label: "Groomer", value: visit.groomer?.name ?? String(localized: "No groomer"))
            EntryDivider()
            EntryRow(label: "Services", value: DayWords.services(visit.services))
            EntryDivider()
            EntryRow(label: "Estimate", value: DayWords.price(from: visit.quotedFromCents, to: visit.quotedToCents))
            if let deposit {
                EntryDivider()
                EntryRow(label: "Deposit to collect", value: DayWords.money(deposit))
            }
        }
    }
}
