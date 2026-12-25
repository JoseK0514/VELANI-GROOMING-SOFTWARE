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
    @Environment(\.dismiss) private var dismiss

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

    var body: some View {
        SheetPage(
            title: title,
            action: action,
            canAct: model.isDone || model.needsAnotherDay || model.canSend,
            working: model.sendingLine,
            notice: model.isDone ? nil : notice,
            closeTitle: booked.isEmpty ? String(localized: "Cancel") : String(localized: "Close"),
            info: model.needsDeposit && !model.isDone ? aboutDeposit : nil,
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
        .motion(Motion.noticeIn, value: model.household?.unpaid)
        .motion(Motion.row, value: model.pets.map { [$0.id, $0.saved?.visit.id] })
        .motion(Motion.noticeIn, value: model.isDone)
        .motion(Motion.noticeIn, value: model.needsDeposit)
        .onChange(of: model.household?.id) { _, id in showing = id == nil ? nil : SheetPart.title }
        .onChange(of: missingPart) { _, part in showing = part }
        // The days take the place of the groomers, so reading goes on there.
        .onChange(of: isWalkIn) { _, _ in showing = "day" }
        .onChange(of: model.isDone) { _, isDone in
            if isDone { showing = SheetPart.title }
        }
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
        return isWalkIn && !model.isForLater ? String(localized: "Book and check in") : String(localized: "New appointment")
    }

    private var action: String? {
        if model.isDone { return String(localized: "Close") }
        guard model.household != nil, model.failure == nil, model.gaps.isEmpty else { return nil }
        if model.needsAnotherDay { return String(localized: "Choose another day") }
        // The same booking can go again after a failure. After a refusal it is a new one.
        let isRefused = model.pets.contains { if case .booking = $0.trouble { true } else { false } }
        return notice != nil && !isRefused ? String(localized: "Try again") : model.sendTitle
    }

    private func act() {
        if model.isDone {
            dismiss()
        } else if model.needsAnotherDay {
            Task { await model.chooseAnotherDay() }
        } else {
            Task { await model.send() }
        }
    }

    /// What was refused and still has to be chosen. It comes into view, with the others left where they are.
    private var missingPart: String? {
        if model.working != nil || model.isDone { return nil }
        if model.needsDeposit && model.depositCents == 0 { return "deposit" }
        return waiting.first { $0.trouble != nil && $0.choice == nil }.map { "times-\($0.id)" }
    }

    private var aboutDeposit: ScreenInfo {
        ScreenInfo(
            title: String(localized: "About the deposit"),
            items: [.init(
                text: String(localized: "This client missed too many visits, so the salon asks for a deposit. An owner can book without one.")
            )]
        )
    }

    // MARK: The page

    @ViewBuilder private var content: some View {
        if model.isDone {
            Confirmed(model: model)
                .transition(.opacity)
        } else if let failure = model.failure {
            if failure == .notFound {
                PartNote(String(localized: "This salon has no location in use. Ask its owner to add one."))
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
                AlreadyBooked(entries: booked, zone: model.zone)
                    .transition(.opacity)
            }
            ClientPart(model: model, onAdd: model.canLeaveHousehold ? { adding = .pet } : nil)
                .transition(.opacity)
            OwesPart(visits: model.household?.unpaid) { unpaidId = $0 }
                .transition(.opacity)
            ForEach(waiting) { entry in
                ServicesPart(model: model, entry: entry)
                    .transition(.opacity)
            }
            if !waiting.isEmpty, !isWalkIn {
                DayPart(model: model)
                    .id("day")
                    .transition(.opacity)
            }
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
            if model.needsDeposit, !waiting.isEmpty {
                DepositPart(model: model)
                    .id("deposit")
                    .transition(.opacity)
            }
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
    let onAdd: (() -> Void)?

    var body: some View {
        if let household = model.household {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center, spacing: Metrics.space12) {
                        lines(household)
                        change
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        lines(household)
                        change
                    }
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space8)
                .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                if let rules = model.rules, let location = model.location, rules.locations.count > 1 {
                    LocationMenu(locations: rules.locations, current: location) { id in
                        Task { await model.chooseLocation(id) }
                    }
                    .disabled(!model.canLeaveHousehold)
                }
                if model.bookable.isEmpty {
                    PartNote(String(localized: "This client has no pet that can be booked."))
                }
                if model.bookable.count > 1 {
                    pets
                }
                if let onAdd { ClientsLink("New pet", action: onAdd) }
            }
        }
    }

    private func lines(_ household: Household) -> some View {
        HouseholdLines(
            name: household.name,
            pets: model.bookable.count == 1 ? model.bookable.first?.name : nil,
            phone: household.phone
        )
    }

    @ViewBuilder private var change: some View {
        if model.canLeaveHousehold {
            Button {
                Task { await model.leaveHousehold() }
            } label: {
                Text("Change client")
                    .font(.body)
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: Metrics.minimumTarget)
                    .contentShape(Rectangle())
            }
            .tint(Palette.accentText.color)
        }
    }

    private var pets: some View {
        let choices = model.bookable.filter { model.entry($0.id)?.saved == nil }
        return VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle("Which pets")
                .padding(.top, Metrics.space8)
            RowCard {
                ForEach(Array(choices.enumerated()), id: \.element.id) { index, pet in
                    if index > 0 { EntryDivider() }
                    PickRow(title: pet.name, isChosen: model.entry(pet.id) != nil) { Task { await model.toggle(pet) } }
                }
            }
        }
    }
}

/// The pets of this booking the server already saved, while another one still needs something.
private struct AlreadyBooked: View {
    let entries: [PetBooking]
    let zone: TimeZone

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Already booked"))
            EntryCard {
                ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                    if index > 0 { EntryDivider() }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: entry.pet.name)
                            .font(.headline)
                            .foregroundStyle(Palette.text.color)
                        Group {
                            if let visit = entry.saved?.visit {
                                Text(verbatim: BookingWords.whenAndWho(visit, in: zone))
                            }
                            if entry.wasSavedBefore {
                                Text("The first try had been saved, so this is the time it has.")
                            }
                        }
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Metrics.space16)
                    .padding(.vertical, Metrics.space12)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

// MARK: What each pet comes for, and when

private struct ServicesPart: View {
    let model: BookingModel
    let entry: PetBooking

    var body: some View {
        let offers = model.services(for: entry.id)
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: model.pets.count > 1 ? String(localized: "Services for \(entry.pet.name)") : String(localized: "Services"))
            if entry.file == nil {
                if let failure = entry.readFailure {
                    UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.readTimes(entry.id) } }
                } else {
                    HeldChoices(count: model.rules?.services.count ?? 3, label: "Getting the services")
                }
            } else if offers.isEmpty {
                PartNote(String(localized: "No service has a price for a pet this size. An owner adds the prices."))
            } else {
                RowCard {
                    ForEach(Array(offers.enumerated()), id: \.element.id) { index, offer in
                        if index > 0 { EntryDivider() }
                        PickRow(
                            title: offer.service.name.text(in: .current),
                            value: DayWords.price(from: offer.price.fromCents, to: offer.price.toCents),
                            isChosen: entry.services.contains(offer.id)
                        ) {
                            Task { await model.toggleService(offer.id, for: entry.id) }
                        }
                    }
                    if !entry.services.isEmpty, entry.readFailure == nil {
                        EntryDivider()
                        TotalRow(open: entry.open, isReading: entry.isReading)
                    }
                }
            }
        }
    }
}

/// What the chosen services come to, and how long they take. It keeps its place while the server works it out.
private struct TotalRow: View {
    let open: OpenTimes?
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
        Text("Total")
            .font(.headline)
            .foregroundStyle(Palette.text.color)
    }

    private func amount(_ side: HorizontalAlignment) -> some View {
        VStack(alignment: side, spacing: 2) {
            Text(verbatim: open.map { DayWords.price(from: $0.price.fromCents, to: $0.price.toCents) } ?? " ")
                .font(.headline)
                .foregroundStyle(Palette.text.color)
            Text(verbatim: open.map { BookingWords.duration($0.minutes) } ?? " ")
                .font(.subheadline)
                .foregroundStyle(Palette.secondaryText.color)
        }
        .monospacedDigit()
        .multilineTextAlignment(side == .leading ? .leading : .trailing)
    }
}

private struct DayPart: View {
    let model: BookingModel

    var body: some View {
        let day = model.day ?? model.today
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Day"))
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
        }
    }
}

private struct TimesPart: View {
    let model: BookingModel
    let entry: PetBooking

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: model.pets.count > 1 ? String(localized: "Drop-off for \(entry.pet.name)") : String(localized: "Drop-off"))
            if let failure = entry.readFailure {
                UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.readTimes(entry.id) } }
            } else {
                TimesList(
                    open: entry.open,
                    zone: model.zone,
                    usualId: entry.file?.usualGroomerId,
                    usualNote: "Usual groomer",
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

/// Everything the server saved, one card for each pet.
private struct Confirmed: View {
    let model: BookingModel

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space24) {
            ForEach(model.pets) { entry in
                if let visit = entry.saved?.visit {
                    VStack(alignment: .leading, spacing: Metrics.space8) {
                        GroupTitle(title: entry.pet.name)
                        card(visit, saysArrival: someStayed)
                        if entry.wasSavedBefore {
                            PartNote(String(localized: "The first try had been saved, so this is the time it has."))
                        }
                    }
                }
            }
        }
    }

    /// The title says it for all of them, unless only some stayed.
    private var someStayed: Bool { Set(model.pets.map(\.isHere)).count > 1 }

    private func card(_ visit: DayVisit, saysArrival: Bool) -> some View {
        EntryCard {
            if saysArrival, visit.status != .scheduled {
                EntryRow(label: "Checked in", value: DayWords.time(visit.statusSince, in: model.zone))
                EntryDivider()
            }
            EntryRow(label: "Day", value: DayWords.dateLine(visit.dropOffFrom, in: model.zone))
            EntryDivider()
            EntryRow(label: "Drop-off", value: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: model.zone))
            EntryDivider()
            EntryRow(label: "Groomer", value: visit.groomer?.name ?? String(localized: "No groomer"))
            EntryDivider()
            EntryRow(label: "Services", value: DayWords.services(visit.services))
            EntryDivider()
            EntryRow(label: "Estimate", value: DayWords.price(from: visit.quotedFromCents, to: visit.quotedToCents))
            if model.needsDeposit, model.depositCents > 0 {
                EntryDivider()
                EntryRow(label: "Deposit to collect", value: DayWords.money(model.depositCents))
            }
        }
    }
}
