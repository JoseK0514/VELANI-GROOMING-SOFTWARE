import SwiftUI

extension TwoNames {
    /// The name in the language the phone shows.
    func text() -> String { text(in: .current) }
}

extension Array where Element: Equatable {
    /// Adds the element when it is not there, and takes it out when it is.
    mutating func toggle(_ element: Element) {
        if let index = firstIndex(of: element) { remove(at: index) } else { append(element) }
    }
}

struct ServiceSheet: View {
    let model: SetupModel
    let service: SalonService?
    let idea: ServiceIdea?
    let start: SheetStart?
    @State private var draft: ServiceDraft
    @State private var tried: Bool

    init(model: SetupModel, book: SetupBook, service: SalonService? = nil, idea: ServiceIdea? = nil, start: SheetStart? = nil) {
        self.model = model
        self.service = service
        self.idea = idea
        self.start = start
        _draft = State(initialValue: service.map { ServiceDraft($0, book) } ?? ServiceDraft(book, idea: idea, newId: freshId))
        _tried = State(initialValue: start == .missing)
    }

    private var second: SecondSave? {
        service.map { service in
            SecondSave(
                title: service.isRetired ? String(localized: "Offer it again") : String(localized: "Stop offering it"),
                isDestructive: !service.isRetired
            ) {
                var now = model.book?.services.first { $0.id == service.id } ?? service
                now.isRetired = !service.isRetired
                return await model.save([.service(now)], as: now.isRetired ? .serviceRetired : .serviceBack, about: service.name.text())
            }
        }
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: service?.name.text() ?? idea?.name.text() ?? String(localized: "New service"),
            info: SetupInfo.service(isNew: service == nil),
            infoIsOpen: start == .info,
            action: service == nil ? String(localized: "Add service") : String(localized: "Save"),
            isReady: draft.gap == nil,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .service,
            about: draft.name.text(),
            second: second
        ) {
            NamesCard(en: $draft.nameEn, es: $draft.nameEs, tried: tried)
            prices
            FormGroup(title: draft.minutesAreAStart ? "Suggested time" : "Time") {
                Noted(tried && draft.minutesAreMissing ? String(localized: "Say how many minutes it takes.") : nil) {
                    EntryCard {
                        LineField(label: "Bath", text: $draft.bath, unit: String(localized: "min"))
                        EntryDivider()
                        LineField(label: "Grooming", text: $draft.finish, unit: String(localized: "min"))
                    }
                }
            }
            FormGroup(title: "Kind") {
                PickCard(options: ServiceKind.allCases.map { ($0, $0.name) }, chosen: draft.kind) { draft.kind = $0 }
            }
            let groomers = model.book.map(SetupPlans.groomers) ?? []
            if !groomers.isEmpty {
                FormGroup(title: "Who does it") {
                    RowCard {
                        ForEach(groomers) { member in
                            if member.id != groomers.first?.id { EntryDivider() }
                            PickRow(title: member.name, picksSeveral: true, isChosen: draft.doers.contains(member.id)) { draft.doers.toggle(member.id) }
                        }
                    }
                }
            }
        }
    }

    private var prices: some View {
        FormGroup(title: "Price for each size") {
            Noted(tried && draft.prices.allSatisfy(\.isEmpty) ? String(localized: "Set the price of at least one size.") : nil) {
                EntryCard {
                    ForEach($draft.prices) { $line in
                        if line.size != PetSize.allCases.first { EntryDivider() }
                        PriceRow(line: $line, tried: tried)
                    }
                }
            }
        }
    }
}

/// The price of a service for one size: one amount, or the two ends of a range.
private struct PriceRow: View {
    @Binding var line: PriceLine
    let tried: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    private var fault: String? {
        line.fault.map {
            $0 == .endsLower
                ? String(localized: "The second price must be the higher one.")
                : String(localized: "Write an amount, such as 45 or 45.50.")
        }
    }

    var body: some View {
        let size = line.size.name
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space8))
            : AnyLayout(HStackLayout(spacing: Metrics.space8))
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(verbatim: size)
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityHidden(true)
            Noted(tried ? fault : nil, isInCard: true) {
                layout {
                    MoneyField(label: String(localized: "\(size), from"), prompt: "From", text: $line.from)
                    MoneyField(label: String(localized: "\(size), up to"), prompt: "Up to", text: $line.to)
                }
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ChargeSheet: View {
    let model: SetupModel
    let charge: ExtraCharge?
    @State private var draft: ChargeDraft
    @State private var tried = false

    init(model: SetupModel, charge: ExtraCharge? = nil, idea: TwoNames? = nil) {
        self.model = model
        self.charge = charge
        _draft = State(initialValue: charge.map { ChargeDraft($0) } ?? ChargeDraft(idea: idea, newId: freshId))
    }

    private var title: String {
        if let charge { return charge.name.text() }
        let name = draft.name.text()
        return name.isEmpty ? String(localized: "New extra charge") : name
    }

    private var second: SecondSave? {
        charge.map { charge in
            SecondSave(
                title: charge.isRetired ? String(localized: "Offer it again") : String(localized: "Stop offering it"),
                isDestructive: !charge.isRetired
            ) {
                var now = model.book?.charges.first { $0.id == charge.id } ?? charge
                now.isRetired = !charge.isRetired
                return await model.save([.charge(now)], as: now.isRetired ? .chargeRetired : .chargeBack, about: charge.name.text())
            }
        }
    }

    var body: some View {
        SetupSheetPage(
            model: model,
            title: title,
            info: SetupInfo.charge(isNew: charge == nil),
            action: charge == nil ? String(localized: "Add extra charge") : String(localized: "Save"),
            isReady: draft.isReady,
            tried: $tried,
            plan: model.book.map(draft.plan) ?? [],
            work: .charge,
            about: draft.name.text(),
            second: second
        ) {
            NamesCard(en: $draft.nameEn, es: $draft.nameEs, tried: tried)
            FormGroup(title: "Amount") {
                Noted(tried && !draft.hasAmount ? String(localized: "Write an amount, such as 45 or 45.50.") : nil) {
                    MoneyField(label: String(localized: "Amount"), ground: Palette.card, text: $draft.amount)
                }
            }
        }
    }
}
