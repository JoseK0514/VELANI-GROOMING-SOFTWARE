import SwiftUI

/// One visit: the pet, what staff must know before they handle it, how it is
/// groomed, what was booked, who to call, what has happened so far, and the next
/// step. What sets a visit right waits behind the three dots beside its name.
///
/// The foot of the screen holds the one step the server allows now. A step
/// that needs a decision opens a sheet. The screen changes only after the
/// server confirms.
struct VisitView: View {
    @State private var model: VisitModel
    @State private var sheet: VisitSheet?
    /// True until a sheet has left the screen. A step taken from it reports inside it all that time.
    @State private var isInSheet: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let zone: TimeZone
    let staff: [StaffMember]
    /// Opens the page of the client or the pet. Nil where there is no such page to go to.
    private let onOpen: ((ClientsRoute) -> Void)?
    private let changes: VisitChangesView.Start
    private let price: PriceDraft?
    private let settles: Bool

    /// - Parameters:
    ///   - price: For a debug scene: the price as it is filled in.
    ///   - changes: For a debug scene: how the changes to the booking start.
    ///   - settles: False in a debug scene keeps what was saved on the screen.
    init(
        model: VisitModel,
        zone: TimeZone,
        staff: [StaffMember],
        onOpen: ((ClientsRoute) -> Void)? = nil,
        opening sheet: VisitSheet? = nil,
        price: PriceDraft? = nil,
        changes: VisitChangesView.Start = .init(),
        settles: Bool = true
    ) {
        _model = State(initialValue: model)
        _sheet = State(initialValue: sheet)
        _isInSheet = State(initialValue: sheet != nil)
        self.zone = zone
        self.staff = staff
        self.onOpen = onOpen
        self.price = price
        self.changes = changes
        self.settles = settles
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                let outcome = outcome
                PageOutcome(notice: outcome.notice, noticeIsReview: outcome.isReview, done: outcome.done)
                if let visit = model.visit {
                    top(visit)
                    if !visit.alerts.isEmpty {
                        alerts(visit.alerts.inUrgency)
                    }
                    if let detail = model.detail { groomCard(detail) }
                    if visit.status == .ready, let people = model.detail?.contacts, !people.isEmpty {
                        contacts(people, of: visit)
                    }
                    // It matters until grooming starts.
                    if visit.status == .scheduled || visit.status == .checkedIn,
                       let detail = model.detail, !(detail.missingAgreements.isEmpty && detail.missingDocuments.isEmpty) {
                        missing(detail)
                    }
                    booked(visit)
                    VisitChangesView(visit: model, zone: zone, start: changes)
                    // A completed visit has nothing to change. Its next one takes that place.
                    BookNextVisitRow(session: model.session, salon: model.salon, zone: zone, visit: visit)
                    VisitMoneyView(model: model, staff: staff, zone: zone)
                }
                if let detail = model.detail {
                    if !detail.contacts.isEmpty, detail.visit.status != .ready {
                        contacts(detail.contacts, of: detail.visit)
                    }
                    if !detail.events.isEmpty {
                        history(detail)
                    }
                } else if let failure = model.failure {
                    unread(failure)
                } else {
                    WorkingLine("Getting the rest of the visit")
                }
            }
            .environment(\.linksLead, true)
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.top, Metrics.space8)
            .padding(.bottom, Metrics.space24)
            .frame(maxWidth: .infinity)
        }
        .tellsRoom()
        .bringsOutcome(outcome.notice ?? outcome.done)
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: model.visit?.petName ?? ""))
        .navigationBarTitleDisplayMode(.inline)
        // The name is the first line of the page, so the bar does not repeat it.
        .toolbar {
            ToolbarItem(placement: .principal) {
                Color.clear
                    .frame(width: 1, height: 1)
                    .accessibilityHidden(true)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { foot }
        .sheet(item: $sheet, onDismiss: closed) { sheet in
            Group {
                switch sheet {
                case .price, .lowerPrice:
                    if let detail = model.detail {
                        PriceSheet(model: model, detail: detail, staff: staff, zone: zone, start: price)
                    }
                case .ready: ReadySheet(model: model, zone: zone)
                case .returning: ReturnSheet(model: model, zone: zone)
                case .undoCheckIn: UndoCheckInSheet(model: model, zone: zone)
                case .startAnyway: StartAnywaySheet(model: model, zone: zone)
                }
            }
            // Half height holds a short choice. At the largest text sizes it does not, so the sheet opens full.
            .presentationDetents(sheet == .price || sheet == .lowerPrice || typeSize.isAccessibilitySize ? [.large] : [.medium, .large])
            .presentationDragIndicator(.visible)
        }
        .modifier(MoneySheets(model: model, staff: staff, zone: zone, onVisit: onOpen.map { open in
            { owed in
                if let client = model.visit?.customerId { open(.visit(client: client, visit: owed.id)) }
            }
        }))
        .sensoryFeedback(trigger: model.trouble) { _, trouble in trouble == nil ? nil : .error }
        // What was saved stays long enough to read. A sheet that says it leaves with it.
        .task(id: model.saves) {
            guard settles, model.done != nil else { return }
            try? await Task.sleep(for: .seconds(Motion.confirmationHold))
            guard !Task.isCancelled, model.done != nil else { return }
            if isInSheet {
                sheet = nil
            } else {
                withAnimation(reduceMotion ? nil : Motion.noticeOut.animation) { model.settle() }
            }
        }
        .refreshable { await model.load() }
        .task { await model.load() }
    }

    // MARK: The next step

    /// What the last step came to. A step taken from a sheet reports inside that sheet.
    private var outcome: VisitOutcome {
        let trouble = isInSheet ? nil : model.trouble
        let isBusy = model.isChecking || (!isInSheet && model.saving(pet: "") != nil)
        if let trouble, !isBusy {
            return VisitOutcome(notice: trouble.notice(in: zone), isReview: trouble.isUnconfirmed || trouble.isOvertaken)
        }
        guard trouble == nil, !isBusy, model.mainStep == nil, let visit = model.visit else { return VisitOutcome() }
        return model.payments?.outcome(of: visit, in: zone) ?? VisitOutcome()
    }

    @ViewBuilder private var foot: some View {
        let pet = model.visit?.petName ?? ""
        // A step taken from a sheet reports inside that sheet.
        let saving = isInSheet ? nil : model.saving(pet: pet)
        let trouble = isInSheet ? nil : model.trouble
        let isChecking = !isInSheet && model.isChecking
        let step = model.mainStep
        // Nobody knows yet whether it was saved, so the way on is to look.
        let isLost = trouble?.isUnconfirmed ?? false
        let isRetry = trouble?.isOvertaken == false
        if step != nil || saving != nil || trouble != nil || isChecking {
            ActionBar(
                title: isLost ? trouble?.work.checkTitle : isRetry ? String(localized: "Try again") : step.map(label),
                working: isChecking ? String(localized: "Checking the visit") : nil,
                saving: saving,
                notice: trouble?.notice(in: zone),
                noticeIsReview: isLost || trouble?.isOvertaken ?? false,
                second: isLost ? BarStep(title: String(localized: "Send it again")) { Task { await model.sendAgain() } } : nil
            ) {
                if isLost {
                    Task { await model.check() }
                } else if isRetry, trouble?.work.isPrice == true {
                    open(trouble?.work == .savingPrice ? .price : .lowerPrice)
                } else if isRetry, model.canSendAgain {
                    Task { await model.sendAgain() }
                } else if let step {
                    take(step)
                }
            }
        } else {
            MoneyFoot(model: model, staff: staff, zone: zone)
        }
    }

    private func label(_ step: VisitModel.MainStep) -> String {
        switch step {
        case .checkIn: String(localized: "Check in")
        case .confirmPrice: String(localized: "Confirm price")
        case .start: String(localized: "Start grooming")
        case .startAnyway: String(localized: "Start without these")
        case .markReady: String(localized: "Mark ready")
        }
    }

    private func take(_ step: VisitModel.MainStep) {
        switch step {
        case .checkIn: Task { await model.checkIn() }
        case .start: Task { await model.start() }
        case .confirmPrice: open(.price)
        case .startAnyway: open(.startAnyway)
        case .markReady: open(.ready)
        }
    }

    private func open(_ sheet: VisitSheet) {
        model.settle()
        isInSheet = true
        self.sheet = sheet
    }

    /// A sheet closed without saving takes its failure with it. A change someone else made stays on screen.
    private func closed() {
        isInSheet = false
        model.settle()
        if model.trouble?.isOvertaken == false { model.dismissTrouble() }
    }

    /// What sets a visit right. The main step is the button at the foot.
    @ViewBuilder
    private func corrections(_ visit: DayVisit) -> some View {
        if model.canChangePrice || model.canLowerPrice || model.canReturnToGrooming || model.canUndoCheckIn {
            OptionsMenu(label: String(localized: "Options for \(visit.petName)")) {
                if model.canChangePrice {
                    Button("Change price or services") { open(.price) }
                }
                if model.canLowerPrice {
                    Button("Lower the price") { open(.lowerPrice) }
                }
                if model.canReturnToGrooming {
                    Button("Return to grooming") { open(.returning) }
                }
                if model.canUndoCheckIn {
                    Button("Undo check-in", role: .destructive) { open(.undoCheckIn) }
                }
            }
            .disabled(model.working != nil || model.isChecking)
        }
    }

    // MARK: Who and where it stands

    private func top(_ visit: DayVisit) -> some View {
        let line = visit.statusLine(in: zone)
        return VStack(alignment: .leading, spacing: Metrics.space8) {
            if typeSize.isAccessibilitySize || visit.hasLongWord {
                // The names have the whole width, so none breaks inside a word.
                HStack(alignment: .top, spacing: Metrics.space12) {
                    face(visit)
                    Spacer(minLength: 0)
                    corrections(visit)
                }
                names(visit)
            } else {
                HStack(alignment: .top, spacing: Metrics.space12) {
                    face(visit)
                    names(visit)
                    corrections(visit)
                }
            }
            Text(verbatim: line.text)
                .font(.body)
                .fontWeight(.semibold)
                .foregroundStyle(line.tone == .quiet ? Palette.text.color : line.tone.color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Metrics.space4)
    }

    private func face(_ visit: DayVisit) -> some View {
        PetFace(
            name: visit.petName, photoId: visit.photoId,
            faces: .of(model.session, model.salon.businessId), isLarge: true
        )
    }

    private func names(_ visit: DayVisit) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            name(opens: .pet(client: visit.customerId, pet: visit.petId)) {
                Text(verbatim: visit.petName)
                    .font(.largeTitle)
                    .fontWeight(.bold)
                    .foregroundStyle(Palette.text.color)
                    .accessibilityAddTraits(.isHeader)
            }
            Text(verbatim: visit.kindName)
                .font(.body)
                .foregroundStyle(Palette.secondaryText.color)
            name(opens: .client(visit.customerId)) {
                Text(verbatim: visit.customerName)
                    .font(.body)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// A name that opens its own page. The arrow after it says so.
    @ViewBuilder
    private func name(opens route: ClientsRoute, @ViewBuilder _ label: () -> some View) -> some View {
        if let onOpen {
            Button {
                onOpen(route)
            } label: {
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                    label()
                    RowArrow()
                }
                .multilineTextAlignment(.leading)
                .frame(minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            label()
                .frame(minHeight: Metrics.minimumTarget)
        }
    }

    private func alerts(_ alerts: [PetAlert]) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Handle with care"))
            EntryCard {
                ForEach(Array(alerts.enumerated()), id: \.offset) { index, alert in
                    if index > 0 { EntryDivider() }
                    HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                        Image(systemName: "exclamationmark.triangle")
                            .fontWeight(.medium)
                            .foregroundStyle(Palette.caution.color)
                            .accessibilityLabel("Alert")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: alert.code.name)
                                .font(.body)
                                .fontWeight(.semibold)
                                .foregroundStyle(Palette.text.color)
                            if let note = alert.note(for: .current) {
                                Text(verbatim: note.main)
                                    .font(.subheadline)
                                    .foregroundStyle(Palette.text.color)
                                if let original = note.original {
                                    // As it was written, and as easy to read: it can keep someone from getting hurt.
                                    Text(verbatim: original)
                                        .font(.subheadline)
                                        .foregroundStyle(Palette.text.color)
                                }
                            }
                        }
                    }
                    .padding(.horizontal, Metrics.space16)
                    .padding(.vertical, Metrics.space12)
                    .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    /// How this pet is groomed, whatever the visit, and the way to what the salon keeps about it.
    @ViewBuilder
    private func groomCard(_ detail: VisitDetail) -> some View {
        if detail.groomPreference != nil || onOpen != nil {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                GroupTitle(title: String(localized: "Groom card"))
                RowCard {
                    if let card = detail.groomPreference {
                        let text = PetAlert.note(card.text, written: card.language, translation: card.translation, for: .current)
                        VStack(alignment: .leading, spacing: Metrics.space4) {
                            Text(verbatim: text.main)
                                .font(.body)
                                .foregroundStyle(Palette.text.color)
                            if let original = text.original { quiet(Text(verbatim: original)) }
                            quiet(Text("Written \(DayWords.dayInYear(card.writtenAt, in: zone))"))
                        }
                        .padding(.horizontal, Metrics.space16)
                        .padding(.vertical, Metrics.space12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityElement(children: .combine)
                    }
                    if let onOpen {
                        if detail.groomPreference != nil { EntryDivider() }
                        ClientsRow(onOpen: { onOpen(.pet(client: detail.visit.customerId, pet: detail.visit.petId)) }) {
                            Text("\(detail.visit.petName)'s earlier notes and photos")
                                .font(.body)
                                .foregroundStyle(Palette.text.color)
                        }
                    }
                }
            }
        }
    }

    private func quiet(_ text: Text) -> some View {
        text
            .font(.footnote)
            .foregroundStyle(Palette.secondaryText.color)
    }

    private func missing(_ detail: VisitDetail) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Missing"))
            MissingCard(
                detail: detail,
                // An agreement is signed on the client's page, and a document is added on the pet's.
                onAgreement: onOpen.map { open in { open(.client(detail.visit.customerId)) } },
                onDocument: onOpen.map { open in { open(.pet(client: detail.visit.customerId, pet: detail.visit.petId)) } }
            )
            Text(
                verbatim: model.salon.roles.owner
                    ? String(localized: "Grooming cannot start until the salon has these.")
                    : [
                        String(localized: "Grooming cannot start until the salon has these."),
                        String(localized: "\(staff.ownersText) can start without them, with a reason."),
                    ].joined(separator: " ")
            )
            .font(.footnote)
            .foregroundStyle(Palette.secondaryText.color)
            .padding(.horizontal, Metrics.space4)
        }
    }

    // MARK: What was booked

    private func booked(_ visit: DayVisit) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Visit"))
            EntryCard {
                EntryRow(label: "Services", value: DayWords.services(visit.services))
                EntryDivider()
                if let accepted = model.detail?.acceptedTotalCents {
                    EntryRow(
                        label: "Price accepted",
                        value: DayWords.money(accepted),
                        note: model.detail?.acceptance?.line(visitDay: visit.dropOffFrom, in: zone)
                    )
                } else {
                    EntryRow(label: "Estimate", value: DayWords.price(from: visit.quotedFromCents, to: visit.quotedToCents))
                }
                if visit.isPriceAccepted {
                    EntryDivider()
                    EntryRow(
                        label: "Balance",
                        value: balance(visit)
                    )
                }
                if TodayModel.serviceDate(at: visit.dropOffFrom, in: zone) != TodayModel.serviceDate(at: model.now(), in: zone) {
                    EntryDivider()
                    EntryRow(label: "Day", value: DayWords.dateLine(visit.dropOffFrom, in: zone))
                }
                // What was planned stops mattering once it happened. The history says when it did.
                if visit.status != .completed {
                    EntryDivider()
                    EntryRow(label: "Drop-off", value: DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone))
                }
                if visit.status != .ready, visit.status != .completed {
                    EntryDivider()
                    EntryRow(label: "Pickup, about", value: DayWords.time(visit.expectedPickupAt, in: zone))
                }
                EntryDivider()
                EntryRow(label: "Groomer", value: visit.groomer?.name ?? String(localized: "No groomer"))
                if let bather = visit.bather {
                    EntryDivider()
                    EntryRow(label: "Bather", value: bather.name)
                }
                if visit.status == .scheduled {
                    EntryDivider()
                    EntryRow(
                        label: "Confirmed",
                        value: visit.isConfirmed ? String(localized: "Yes") : String(localized: "Not yet")
                    )
                }
                if let reason = model.detail?.cancellationReason, !reason.isEmpty {
                    EntryDivider()
                    EntryRow(label: "Reason", value: reason)
                }
            }
        }
    }

    private func balance(_ visit: DayVisit) -> Text {
        if visit.dueCents > 0 { return owedText(visit.dueCents) }
        let back = model.payments?.giveBackCents ?? 0
        return back > 0 ? Text("\(DayWords.money(back)) to give back") : Text("Nothing due")
    }

    // MARK: Who to call

    private func contacts(_ contacts: [VisitContact], of visit: DayVisit) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "Contacts"))
            EntryCard {
                ForEach(Array(contacts.enumerated()), id: \.element.id) { index, contact in
                    if index > 0 { EntryDivider() }
                    ContactRow(contact: contact, onEdit: onOpen.map { open in { open(.client(visit.customerId)) } })
                }
            }
        }
    }

    // MARK: What happened

    private func history(_ detail: VisitDetail) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: String(localized: "History"))
            EntryCard {
                ForEach(Array(detail.events.enumerated()), id: \.element.id) { index, event in
                    if index > 0 { EntryDivider() }
                    EntryRow(
                        verbatim: event.title,
                        value: DayWords.moment(event.at, visitDay: detail.visit.dropOffFrom, in: zone),
                        note: note(for: event)
                    )
                }
            }
        }
    }

    /// Who did it, and why when the entry corrects an earlier one.
    private func note(for event: VisitEvent) -> String? {
        var lines: [String] = []
        if let name = staff.first(where: { $0.id == event.actorId })?.name, !name.isEmpty {
            lines.append(name)
        }
        if let reason = event.correctionReason, !reason.isEmpty {
            lines.append(String(localized: "Correction: \(reason)"))
        }
        return lines.isEmpty ? nil : lines.joined(separator: "\n")
    }

    // MARK: When the rest could not be read

    private func unread(_ failure: APIFailure) -> some View {
        let title: LocalizedStringKey
        let detail: String
        switch failure {
        case .offline:
            title = "No connection."
            detail = String(localized: "The rest of this visit opens once the connection is back.")
        case .notFound:
            title = "Not found."
            detail = String(localized: "This visit is no longer in your list.")
        default:
            title = "The server did not answer."
            detail = String(localized: "Try again in a moment.")
        }
        return StatusNote(.failed, title: title, detail: detail, actionTitle: failure == .notFound ? nil : "Try again") {
            Task { await model.load() }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }
}

/// A person the salon may reach about this pet. What can be done waits behind the three dots.
struct ContactRow: View {
    let contact: VisitContact
    /// Opens the client, where their contacts are kept.
    var onEdit: (() -> Void)?

    @Environment(\.openURL) private var openURL

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: contact.name)
                    .font(.body)
                    .fontWeight(.semibold)
                    .foregroundStyle(Palette.text.color)
                if let role { quiet(role) }
                if let phone { quiet(DayWords.phone(phone)).monospacedDigit() }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if phone != nil || onEdit != nil {
                OptionsMenu(label: String(localized: "Options for \(contact.name)")) {
                    if let phone {
                        Button("Call \(DayWords.phone(phone))") { reach("tel", phone) }
                        Button("Send a text message") { reach("sms", phone) }
                    }
                    if let onEdit {
                        if phone != nil { Divider() }
                        Button("Edit", action: onEdit)
                    }
                }
            }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space4)
        .padding(.vertical, Metrics.space8)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
    }

    private func quiet(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.footnote)
            .foregroundStyle(Palette.secondaryText.color)
    }

    private var phone: String? { contact.phone.flatMap { $0.isEmpty ? nil : $0 } }

    private func reach(_ way: String, _ phone: String) {
        if let link = URL(string: "\(way):\(phone.filter { $0.isNumber || $0 == "+" })") { openURL(link) }
    }

    private var role: String? {
        if contact.isPrimary { return String(localized: "Main contact") }
        if contact.mayPickUp { return String(localized: "May pick up") }
        return nil
    }
}
