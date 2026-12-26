import SwiftUI

/// How a sheet opens in a picture: after a try that was missing something, or with its (i) open.
enum SheetStart: Equatable, Sendable {
    case missing, info
}

/// The form that is open over a setup page.
enum SetupSheet: Equatable, Identifiable {
    case opening(locationId: String)
    case hours(locationId: String)
    case arrival(locationId: String)
    case service(id: String)
    case newService(ServiceIdea?, start: SheetStart? = nil)
    case charge(id: String)
    case newCharge(TwoNames?)
    case agreement(id: String)
    case newAgreement
    case invite
    case groomer(memberId: String)
    case roles(memberId: String)
    case shifts(memberId: String)
    case performs(memberId: String)
    case pay(memberId: String)
    case timeOff(memberId: String)

    var id: String { String(describing: self) }
}

/// Draws the form that is open.
struct OpenSheet: View {
    let sheet: SetupSheet
    let model: SetupModel

    var body: some View {
        if let book = model.book, model.has(sheet) {
            form(book)
        } else {
            // Someone else took it away between the last reading and the tap.
            ClientsSheet(
                title: String(localized: "Already changed"),
                text: String(localized: "Someone else changed this first. This screen shows what the salon has now."),
                isShort: true
            ) {}
        }
    }

    @ViewBuilder
    private func form(_ book: SetupBook) -> some View {
        switch sheet {
        case .opening(let id):
            if let location = model.location(id) { OpeningSheet(model: model, book: book, location: location) }
        case .hours(let id):
            if let location = model.location(id) { HoursSheet(model: model, book: book, location: location) }
        case .arrival(let id):
            if let location = model.location(id) { ArrivalSheet(model: model, book: book, location: location) }
        case .service(let id):
            if let service = book.services.first(where: { $0.id == id }) {
                ServiceSheet(model: model, book: book, service: service)
            }
        case .newService(let idea, let start):
            ServiceSheet(model: model, book: book, idea: idea, start: start)
        case .charge(let id):
            if let charge = book.charges.first(where: { $0.id == id }) { ChargeSheet(model: model, charge: charge) }
        case .newCharge(let idea):
            ChargeSheet(model: model, idea: idea)
        case .agreement(let id):
            if let agreement = book.agreements.first(where: { $0.id == id }) { AgreementSheet(model: model, agreement: agreement) }
        case .newAgreement:
            AgreementSheet(model: model)
        case .invite:
            if let location = model.locations.first { InviteSheet(model: model, location: location) }
        case .groomer(let id):
            if let member = model.member(id), let location = model.locations.first {
                GroomerSheet(model: model, book: book, member: member, location: location)
            }
        case .roles(let id):
            if let member = model.member(id) { RolesSheet(model: model, member: member) }
        case .shifts(let id):
            if let member = model.member(id), let location = model.locations.first {
                ShiftsSheet(model: model, book: book, member: member, location: location)
            }
        case .performs(let id):
            if let member = model.member(id), let location = model.locations.first {
                PerformsSheet(model: model, book: book, member: member, location: location)
            }
        case .pay(let id):
            if let member = model.member(id) { PaySheet(model: model, member: member) }
        case .timeOff(let id):
            if let member = model.member(id) { TimeOffSheet(model: model, member: member) }
        }
    }
}

extension SetupModel {
    func location(_ id: String) -> SetupLocation? { locations.first { $0.id == id } }
    func member(_ id: String) -> TeamMember? { book?.members.first { $0.id == id } }

    /// Whether what a form is about is still in the salon.
    func has(_ sheet: SetupSheet) -> Bool {
        switch sheet {
        case .opening(let id), .hours(let id), .arrival(let id): location(id) != nil
        case .service(let id): book?.services.contains { $0.id == id } == true
        case .charge(let id): book?.charges.contains { $0.id == id } == true
        case .agreement(let id): book?.agreements.contains { $0.id == id } == true
        case .newService, .newCharge, .newAgreement: book != nil
        case .invite: !locations.isEmpty
        case .groomer(let id), .shifts(let id), .performs(let id): member(id) != nil && !locations.isEmpty
        case .roles(let id), .pay(let id), .timeOff(let id): member(id) != nil
        }
    }
}

// MARK: Hours and arrivals

/// Hours and how clients arrive in one go, for a salon that has said neither.
private struct OpeningSheet: View {
    let model: SetupModel
    @State private var draft: OpeningDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, location: SetupLocation) {
        self.model = model
        _draft = State(initialValue: OpeningDraft(book, at: location, newId: freshId))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "When are you open?"),
            info: SetupInfo.arrival,
            action: String(localized: "Save hours"),
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .hours,
            shape: AnyHashable([AnyHashable(draft.hours.week.days.map(\.isOn)), draft.arrival.shape])
        ) {
            WeekEditor(week: draft.hours.week, off: "Closed", tried: tried) { draft.setWeek($0, newId: freshId) }
            ArrivalFields(draft: $draft.arrival, hours: draft.hours.week.hours, tried: tried)
        }
    }
}

private struct HoursSheet: View {
    let model: SetupModel
    let location: SetupLocation
    let offersWindows: Bool
    @State private var draft: HoursDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, location: SetupLocation) {
        self.model = model
        self.location = location
        offersWindows = book.salon.offersWindows
        _draft = State(initialValue: HoursDraft(book, at: location, newId: freshId))
    }

    /// The windows that would fit no day any more, by their times.
    private var lost: [String] {
        guard offersWindows, draft.week.isReady else { return [] }
        let hours = draft.week.hours
        return location.windows.filter { !$0.isOffered(hours) }.map { SetupWords.times($0.opensAt, $0.closesAt) }
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "Opening hours"),
            info: SetupInfo.hours,
            action: String(localized: "Save hours"),
            isReady: draft.week.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .hours,
            shape: AnyHashable(draft.week.days.map(\.isOn) + [draft.followers.isEmpty])
        ) {
            WeekEditor(
                week: draft.week,
                off: "Closed",
                tried: tried,
                note: lost.isEmpty ? nil : String(localized: "Not offered with these hours: \(SetupWords.names(lost)).")
            ) { draft.week = $0 }
            if !draft.followers.isEmpty {
                EntryCard {
                    SwitchRow(
                        title: String(localized: "Change the shifts of \(SetupWords.names(draft.followers.map(\.name))) too"),
                        isOn: $draft.movesShifts
                    )
                }
                .transition(.room)
            }
        }
    }
}

private extension ArrivalDraft {
    /// Which rows are open.
    var shape: AnyHashable { AnyHashable([way == .exact ? "" : "windows"] + windows.map(\.id)) }
}

private struct ArrivalSheet: View {
    let model: SetupModel
    let location: SetupLocation
    @State private var draft: ArrivalDraft
    @State private var tried = false

    init(model: SetupModel, book: SetupBook, location: SetupLocation) {
        self.model = model
        self.location = location
        _draft = State(initialValue: ArrivalDraft(book, at: location, newId: freshId))
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: String(localized: "How clients arrive"),
            info: SetupInfo.arrival,
            action: String(localized: "Save"),
            isReady: draft.isReady(location.hours),
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .arrival,
            shape: draft.shape
        ) {
            ArrivalFields(draft: $draft, hours: location.hours, tried: tried, isNamed: false)
        }
    }
}

private struct ArrivalFields: View {
    @Binding var draft: ArrivalDraft
    let hours: [DayHours]
    let tried: Bool
    /// The sheet that is only about this has the name as its title.
    var isNamed = true

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space24) {
            if isNamed {
                FormGroup(title: "How clients arrive") { ways }
            } else {
                ways
            }
            if draft.way != .exact {
                FormGroup(title: draft.isSuggestion ? "Suggested windows" : "Windows") {
                    Noted(tried && draft.windows.isEmpty ? String(localized: "Add at least one window.") : nil) {
                        RowCard {
                            ForEach(Array(draft.windows.enumerated()), id: \.element.id) { index, window in
                                if index > 0 { EntryDivider() }
                                row(window, String(localized: "Window \(index + 1)"), number: index + 1)
                            }
                            if !draft.windows.isEmpty { EntryDivider() }
                            Button { draft.addWindow(newId: freshId) } label: {
                                Text("Add a window")
                                    .font(.body)
                                    .foregroundStyle(Palette.accentText.color)
                                    .padding(.horizontal, Metrics.space16)
                                    .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(RowPressStyle())
                        }
                    }
                }
                .transition(.room)
            }
        }
    }

    private var ways: some View {
        PickCard(options: ArrivalWay.allCases.map { ($0, $0.name) }, chosen: draft.way) { draft.way = $0 }
    }

    /// What is wrong with a window, or the days it is offered when that is not all of them.
    private func note(_ window: DropOffWindow) -> (text: String, tone: LineTone)? {
        if window.closesAt <= window.opensAt {
            return tried ? (String(localized: "The end must come after the start."), .bad) : nil
        }
        // A week that is still being written has no hours to compare with.
        guard !hours.isEmpty, let note = SetupWords.windowNote(window, hours) else { return nil }
        return (note, window.isOffered(hours) ? .quiet : .bad)
    }

    private func row(_ window: DropOffWindow, _ name: String, number: Int) -> some View {
        let note = self.note(window)
        return Noted(note?.text, tone: note?.tone ?? .bad, isInCard: true) {
            // At the largest text on a small phone, the button goes under the times.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Metrics.space8) {
                    times(window, name, isStacked: false)
                    Spacer(minLength: 0)
                    remove(window, number: number)
                }
                HStack(spacing: Metrics.space8) {
                    times(window, name, isStacked: true)
                    Spacer(minLength: 0)
                    remove(window, number: number)
                }
                VStack(alignment: .leading, spacing: Metrics.space4) {
                    times(window, name, isStacked: true)
                    remove(window, number: number)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space8)
        .padding(.vertical, Metrics.space8)
        .transition(.room)
    }

    private func times(_ window: DropOffWindow, _ name: String, isStacked: Bool) -> some View {
        TimeSpan(name: name, from: window.opensAt, to: window.closesAt, isStacked: isStacked) {
            draft.set(window.id, opensAt: $0)
        } onTo: {
            draft.set(window.id, closesAt: $0)
        }
    }

    private func remove(_ window: DropOffWindow, number: Int) -> some View {
        Button { draft.remove(window.id) } label: {
            Image(systemName: "minus.circle")
                .font(.title3)
                .foregroundStyle(Palette.danger.color)
                .frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Remove window \(number)")
    }
}

// MARK: Agreements

private struct AgreementSheet: View {
    let model: SetupModel
    let agreement: SalonAgreement?
    @State private var draft: AgreementDraft
    @State private var tried = false

    init(model: SetupModel, agreement: SalonAgreement? = nil) {
        self.model = model
        self.agreement = agreement
        _draft = State(initialValue: agreement.map { AgreementDraft($0, newId: freshId) } ?? AgreementDraft(newId: freshId))
    }

    private var action: String {
        guard agreement != nil else { return String(localized: "Add agreement") }
        return model.book.map(draft.publishesText) == true ? String(localized: "Publish the new text") : String(localized: "Save")
    }

    private var second: SecondSave? {
        agreement.map { agreement in
            SecondSave(
                title: agreement.isRetired ? String(localized: "Use it again") : String(localized: "Stop using it"),
                isDestructive: !agreement.isRetired
            ) {
                var now = model.book?.agreements.first { $0.id == agreement.id } ?? agreement
                now.isRetired = !agreement.isRetired
                return await model.save([.agreement(now)], as: now.isRetired ? .agreementRetired : .agreementBack, about: agreement.name.text())
            }
        }
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: agreement?.name.text() ?? String(localized: "New agreement"),
            info: SetupInfo.agreement,
            action: action,
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .agreement,
            about: draft.name.text(),
            second: second
        ) {
            if agreement == nil {
                FormGroup(title: "What it is about") {
                    PickCard(options: AgreementKind.allCases.map { ($0, $0.name) }, chosen: draft.kind) { draft.choose($0) }
                }
            }
            NamesCard(en: $draft.nameEn, es: $draft.nameEs, tried: tried)
            LongField(label: "Text in English", prompt: "Write your own text", text: $draft.textEn)
            Noted(tried && !draft.hasText ? String(localized: "Write the text in both languages.") : nil) {
                LongField(label: "Text in Spanish", prompt: "Write your own text", text: $draft.textEs)
            }
            EntryCard {
                SwitchRow(title: String(localized: "Required before grooming starts"), isOn: $draft.isRequired)
            }
        }
    }
}
