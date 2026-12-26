import SwiftUI

/// The pages of the salon's setup, by the names they have in More.
enum SetupPlace: Hashable, CaseIterable {
    case salon, hours, services, charges, team, agreements, rules

    var title: String {
        switch self {
        case .salon: String(localized: "Salon")
        case .hours: String(localized: "Hours")
        case .services: String(localized: "Services and prices")
        case .charges: String(localized: "Extra charges")
        case .team: String(localized: "Team")
        case .agreements: String(localized: "Agreements")
        case .rules: String(localized: "Rules")
        }
    }

    /// What stands on the right of its row in More: how many there are, or that there is nothing yet.
    @MainActor
    func side(_ model: SetupModel) -> String? {
        guard let book = model.book else { return nil }
        func count(_ number: Int) -> String {
            number == 0 ? String(localized: "None yet") : number.formatted()
        }
        switch self {
        case .salon, .rules: return nil
        case .hours: return model.locations.contains { !$0.hours.isEmpty } ? nil : String(localized: "Not set")
        case .services: return count(SetupPlans.servicesInUse(book).count)
        case .charges: return count(book.charges.count { !$0.isRetired })
        case .team: return count(model.team.count)
        case .agreements: return count(book.agreements.count { !$0.isRetired })
        }
    }
}

/// One page of the setup.
struct SetupPlaceView: View {
    let model: SetupModel
    let place: SetupPlace
    /// A form that is open from the start, for a picture.
    var opening: SetupSheet?

    var body: some View {
        switch place {
        case .salon: SalonPage(model: model)
        case .hours: HoursPage(model: model, sheet: opening)
        case .services: ServicesPage(model: model, sheet: opening)
        case .charges: ChargesPage(model: model, sheet: opening)
        case .team: TeamPage(model: model, sheet: opening)
        case .agreements: AgreementsPage(model: model, sheet: opening)
        case .rules: RulesPage(model: model)
        }
    }
}

// MARK: The salon

private struct SalonPage: View {
    let model: SetupModel
    @State private var locationId: String?

    private var location: SetupLocation? { locationId.flatMap(model.location) ?? model.locations.first }

    var body: some View {
        if model.canEdit, let book = model.book, let location {
            SalonFormPage(model: model, book: book, location: location) { locationId = $0 }
        } else {
            SetupPage(model: model, title: SetupPlace.salon.title, sheet: .constant(nil)) {
                if let location {
                    LocationPicker(locations: model.locations, chosenId: location.id) { locationId = $0 }
                    EntryCard {
                        EntryRow(label: "Name", value: location.name)
                        if let address = location.address {
                            EntryDivider()
                            EntryRow(label: "Address", value: address)
                        }
                        if let phone = location.phone {
                            EntryDivider()
                            EntryRow(label: "Phone", value: DayWords.phone(phone))
                        }
                        EntryDivider()
                        EntryRow(label: "Pets at one time", value: location.places.formatted())
                        EntryDivider()
                        EntryRow(label: "Time zone", value: SetupWords.zone(location.timeZoneId))
                    }
                }
            }
        }
    }
}

private struct SalonFormPage: View {
    let model: SetupModel
    let book: SetupBook
    let location: SetupLocation
    let onLocation: (String) -> Void
    @State private var form: SalonForm
    @State private var tries = 0

    private var tried: Bool { tries > 0 }

    init(model: SetupModel, book: SetupBook, location: SetupLocation, onLocation: @escaping (String) -> Void) {
        self.model = model
        self.book = book
        self.location = location
        self.onLocation = onLocation
        _form = State(initialValue: SalonForm(book, at: location))
    }

    var body: some View {
        SetupPage(model: model, title: SetupPlace.salon.title, sheet: .constant(nil), hasFoot: true, tries: tries) {
            LocationPicker(locations: model.locations, chosenId: location.id, onChoose: onLocation)
            field("Salon name", $form.salonName, isMissing: form.salonName.isBlank, String(localized: "Write the salon's name."))
            if !form.namesFollow {
                field("Location name", $form.locationName, isMissing: form.locationName.isBlank, String(localized: "Write the location's name."))
            }
            EntryField(label: "Address", text: $form.address)
                .textContentType(.fullStreetAddress)
            field("Phone", $form.phone, isMissing: !form.phoneIsReady, String(localized: "Write a phone number with its area code."))
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
            EntryCard {
                AmountStepper(
                    title: String(localized: "Pets at one time"),
                    value: form.places.formatted(),
                    canLower: form.places > 1,
                    canRaise: form.places < 1000,
                    lower: { form.places -= 1 },
                    raise: { form.places += 1 }
                )
                EntryDivider()
                EntryRow(label: "Time zone", value: SetupWords.zone(location.timeZoneId))
            }
        } foot: {
            SaveBar(
                title: String(localized: "Save"),
                model: model,
                isEnabled: !form.isReady || !form.plan(book).isEmpty,
                work: .salon
            ) {
                guard form.isReady else {
                    tries += 1
                    return
                }
                saveOnPage(model) { await model.save(form.plan(model.book ?? book), as: .salon) }
            }
        }
        // A new version on the server starts the form over, so it never shows what someone else replaced.
        .onChange(of: [location.id, "\(location.version)", "\(book.salon.version)"]) {
            form = SalonForm(book, at: location)
            tries = 0
        }
    }

    private func field(_ label: LocalizedStringKey, _ text: Binding<String>, isMissing: Bool, _ reason: String) -> some View {
        Noted(tried && isMissing ? reason : nil) {
            EntryField(label: label, text: text)
        }
    }
}

// MARK: Hours

private struct HoursPage: View {
    let model: SetupModel
    @State var sheet: SetupSheet? = nil
    @State private var locationId: String?

    var body: some View {
        SetupPage(model: model, title: SetupPlace.hours.title, sheet: $sheet) {
            if let salon = model.book?.salon, let location = locationId.flatMap(model.location) ?? model.locations.first {
                LocationPicker(locations: model.locations, chosenId: location.id) { locationId = $0 }
                if location.hours.isEmpty {
                    QuietText(String(localized: "No hours yet"))
                    if model.canEdit {
                        Button("Set your hours") { sheet = .opening(locationId: location.id) }
                            .buttonStyle(.primary)
                    }
                } else {
                    opening(location)
                    arrival(location, salon)
                }
            }
        }
    }

    private func opening(_ location: SetupLocation) -> some View {
        SetupGroup(title: String(localized: "Opening hours")) {
            EntryCard {
                ForEach(Array(SetupWords.hours(location.hours).enumerated()), id: \.element.id) { index, line in
                    if index > 0 { EntryDivider() }
                    EntryRow(verbatim: line.days, value: line.times)
                }
            }
            if model.canEdit {
                TextAction("Change hours") { sheet = .hours(locationId: location.id) }
            }
        }
    }

    /// One way clients arrive, with what to know about it.
    private struct Way {
        let text: String
        var note: String?
        var isWarning = false
    }

    private func arrival(_ location: SetupLocation, _ salon: SalonSettings) -> some View {
        let hasNoWindows = salon.offersWindows && location.windows.isEmpty
        var ways: [Way] = []
        if hasNoWindows { ways.append(Way(text: String(localized: "Drop-off windows, but none are set"), isWarning: true)) }
        if salon.offersWindows {
            ways += location.windows.map {
                Way(
                    text: SetupWords.times($0.opensAt, $0.closesAt),
                    note: SetupWords.windowNote($0, location.hours),
                    isWarning: !$0.isOffered(location.hours)
                )
            }
        }
        if salon.offersExactTimes { ways.append(Way(text: String(localized: "Exact times"))) }
        return SetupGroup(title: String(localized: "How clients arrive")) {
            EntryCard {
                ForEach(Array(ways.enumerated()), id: \.offset) { index, way in
                    if index > 0 { EntryDivider() }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: way.text)
                            .monospacedDigit()
                            .foregroundStyle(way.isWarning && way.note == nil ? Palette.caution.color : Palette.text.color)
                        if let note = way.note {
                            Text(verbatim: note)
                                .font(.subheadline)
                                .fontWeight(way.isWarning ? .medium : .regular)
                                .foregroundStyle(way.isWarning ? Palette.caution.color : Palette.secondaryText.color)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.horizontal, Metrics.space16)
                    .padding(.vertical, Metrics.space12)
                    .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                    .accessibilityElement(children: .combine)
                }
            }
            if model.canEdit {
                TextAction("Change how clients arrive") { sheet = .arrival(locationId: location.id) }
            }
        }
    }
}

// MARK: Services and extra charges

private struct ServicesPage: View {
    let model: SetupModel
    @State var sheet: SetupSheet? = nil

    var body: some View {
        SetupPage(model: model, title: SetupPlace.services.title, sheet: $sheet) {
            if let book = model.book {
                let offered = SetupPlans.servicesInUse(book)
                group(String(localized: "Services"), offered.filter { $0.kind == .main })
                group(String(localized: "Add-ons"), offered.filter { $0.kind == .addOn })
                group(String(localized: "Not offered now"), book.services.filter(\.isRetired))
                if model.canEdit {
                    ideas(book)
                } else if book.services.isEmpty {
                    QuietText(String(localized: "The salon has no services yet."))
                }
            }
        }
    }

    @ViewBuilder
    private func group(_ title: String, _ services: [SalonService]) -> some View {
        if !services.isEmpty {
            SetupGroup(title: title) {
                RowCard {
                    ForEach(services) { service in
                        if service.id != services.first?.id { EntryDivider() }
                        EditRow(
                            title: service.name.text(),
                            lines: [SetupWords.priceRange(service), SetupWords.minutes(service)],
                            action: model.canEdit ? { sheet = .service(id: service.id) } : nil
                        )
                    }
                }
            }
        }
    }

    private func ideas(_ book: SetupBook) -> some View {
        SetupGroup(title: book.services.isEmpty ? String(localized: "What do you offer?") : String(localized: "Add another")) {
            RowCard {
                ForEach(ServiceIdea.left(book)) { idea in
                    EditRow(title: idea.name.text(), side: idea.kind == .addOn ? String(localized: "Add-on") : nil) {
                        sheet = .newService(idea)
                    }
                    EntryDivider()
                }
                EditRow(title: String(localized: "Write your own")) { sheet = .newService(nil) }
            }
        }
    }
}

private struct ChargesPage: View {
    let model: SetupModel
    @State var sheet: SetupSheet? = nil

    var body: some View {
        SetupPage(model: model, title: SetupPlace.charges.title, sheet: $sheet) {
            if let book = model.book {
                group(nil, book.charges.filter { !$0.isRetired })
                group(String(localized: "Not offered now"), book.charges.filter(\.isRetired))
                if model.canEdit {
                    SetupGroup(title: String(localized: "Add one")) {
                        RowCard {
                            ForEach(ChargeDraft.ideasLeft(book), id: \.en) { idea in
                                EditRow(title: idea.text()) { sheet = .newCharge(idea) }
                                EntryDivider()
                            }
                            EditRow(title: String(localized: "Write your own")) { sheet = .newCharge(nil) }
                        }
                    }
                } else if book.charges.isEmpty {
                    QuietText(String(localized: "The salon has no extra charges."))
                }
            }
        }
    }

    @ViewBuilder
    private func group(_ title: String?, _ charges: [ExtraCharge]) -> some View {
        if !charges.isEmpty {
            SetupGroup(title: title) {
                RowCard {
                    ForEach(charges) { charge in
                        if charge.id != charges.first?.id { EntryDivider() }
                        EditRow(
                            title: charge.name.text(),
                            lines: [DayWords.money(charge.amountCents)],
                            action: model.canEdit ? { sheet = .charge(id: charge.id) } : nil
                        )
                    }
                }
            }
        }
    }
}

// MARK: Agreements

private struct AgreementsPage: View {
    let model: SetupModel
    @State var sheet: SetupSheet? = nil

    var body: some View {
        SetupPage(model: model, title: SetupPlace.agreements.title, info: SetupInfo.agreement, sheet: $sheet) {
            if let book = model.book {
                if book.agreements.isEmpty {
                    QuietText(String(localized: "No agreements yet"))
                }
                group(nil, book.agreements.filter { !$0.isRetired })
                group(String(localized: "Not in use"), book.agreements.filter(\.isRetired))
                if model.canEdit {
                    Button("Add agreement") { sheet = .newAgreement }
                        .buttonStyle(.primary)
                }
            }
        }
    }

    @ViewBuilder
    private func group(_ title: String?, _ agreements: [SalonAgreement]) -> some View {
        if !agreements.isEmpty {
            SetupGroup(title: title) {
                RowCard {
                    ForEach(agreements) { agreement in
                        if agreement.id != agreements.first?.id { EntryDivider() }
                        EditRow(
                            title: agreement.name.text(),
                            lines: [
                                agreement.isRequired ? String(localized: "Required before grooming starts") : String(localized: "Not required"),
                                String(localized: "Version \(agreement.number)")
                            ],
                            action: model.canEdit ? { sheet = .agreement(id: agreement.id) } : nil
                        )
                    }
                }
            }
        }
    }
}

// MARK: The rules

private struct RulesPage: View {
    let model: SetupModel

    var body: some View {
        if let salon = model.book?.salon {
            RulesForm(model: model, before: salon)
        } else {
            SetupPage(model: model, title: SetupPlace.rules.title, sheet: .constant(nil)) { EmptyView() }
        }
    }
}

private struct RulesForm: View {
    let model: SetupModel
    /// The rules as the server has them.
    let before: SalonSettings
    @State private var salon: SalonSettings
    @State private var tries = 0

    init(model: SetupModel, before: SalonSettings) {
        self.model = model
        self.before = before
        _salon = State(initialValue: before)
    }

    private var hasLimit: Binding<Bool> {
        Binding { salon.noShowLimit != nil } set: { salon.noShowLimit = $0 ? before.noShowLimit ?? 2 : nil }
    }

    private var needsWindows: Bool {
        salon.offersWindows && !model.locations.contains(where: \.hasWindows)
    }

    var body: some View {
        SetupPage(
            model: model,
            title: SetupPlace.rules.title,
            info: SetupInfo.rules(canEdit: model.canEdit || model.needsOwnSignIn),
            sheet: .constant(nil),
            hasFoot: model.canEdit,
            tries: tries
        ) {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                bookings
                SetupGroup(title: String(localized: "Missed visits")) {
                    EntryCard {
                        SwitchRow(title: String(localized: "Limit after missed visits"), isOn: hasLimit)
                        if let limit = salon.noShowLimit {
                            EntryDivider()
                            AmountStepper(
                                title: String(localized: "Missed visits allowed"),
                                value: limit.formatted(),
                                canLower: model.canEdit && limit > 1,
                                canRaise: model.canEdit && limit < 1000,
                                lower: { salon.noShowLimit = limit - 1 },
                                raise: { salon.noShowLimit = limit + 1 }
                            )
                            .transition(.room)
                        }
                    }
                }
                SetupGroup(title: String(localized: "Before grooming")) {
                    EntryCard {
                        SwitchRow(title: String(localized: "Vaccination record required"), isOn: $salon.requiresVaccinationRecord)
                    }
                }
                SetupGroup(title: String(localized: "Commission")) {
                    EntryCard {
                        SwitchRow(title: String(localized: "Commission after discounts"), isOn: $salon.commissionAfterDiscounts)
                    }
                }
            }
            .disabled(!model.canEdit)
            .rests(model.working != nil)
            .motion(Motion.row, value: salon.noShowLimit == nil)
        } foot: {
            SaveBar(
                title: String(localized: "Save rules"),
                model: model,
                isEnabled: salon != before,
                work: .rules
            ) {
                guard salon.keepsAWayToArrive else {
                    tries += 1
                    return
                }
                saveOnPage(model) { await model.save(model.book.map { SetupPlans.settings(salon, $0) } ?? [], as: .rules) }
            }
        }
        // A new version on the server starts the form over, so it never shows what someone else replaced.
        .onChange(of: before.version) {
            salon = before
            tries = 0
        }
    }

    /// Windows that are on but not set, or, after a try, no way to arrive at all. It is never both.
    private var note: String? {
        if needsWindows { return String(localized: "The salon has no windows to offer. Set them in Hours.") }
        return tries > 0 && !salon.keepsAWayToArrive ? String(localized: "Keep windows, exact times or both.") : nil
    }

    private var bookings: some View {
        SetupGroup(title: String(localized: "Bookings")) {
            Noted(note, tone: needsWindows ? .warning : .bad) {
                EntryCard {
                    SwitchRow(title: String(localized: "Drop-off windows"), isOn: $salon.offersWindows)
                    EntryDivider()
                    SwitchRow(title: String(localized: "Exact times"), isOn: $salon.offersExactTimes)
                    EntryDivider()
                    SwitchRow(title: String(localized: "Large dogs count double"), isOn: $salon.largeDogsCountDouble)
                }
            }
        }
    }
}
