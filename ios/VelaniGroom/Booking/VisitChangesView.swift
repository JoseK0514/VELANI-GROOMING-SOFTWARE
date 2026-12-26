import SwiftUI

/// What can still change about a booked visit, under what the visit says about itself.
struct VisitChangesView: View {
    enum Sheet: String, Identifiable {
        case move, services, reassign, cancel, noShow
        var id: String { rawValue }
    }

    /// What a debug scene opens with.
    struct Start {
        var changes = ChangesModel.Start()
        var opening: Sheet?
    }

    let visit: VisitModel
    let zone: TimeZone
    @State private var model: ChangesModel
    @State private var sheet: Sheet?
    @Environment(\.dynamicTypeSize) private var typeSize

    init(visit: VisitModel, zone: TimeZone, start: Start = .init()) {
        self.visit = visit
        self.zone = zone
        _model = State(initialValue: ChangesModel(visit, start: start.changes))
        _sheet = State(initialValue: start.opening)
    }

    var body: some View {
        if let shown = visit.visit, model.offersAny || model.saved != nil || model.trouble != nil {
            let trouble = sheet == nil ? model.trouble : nil
            let saved = sheet == nil && trouble == nil ? model.saved : nil
            let notice = trouble?.notice(pet: shown.petName, in: zone)
            VStack(alignment: .leading, spacing: Metrics.space16) {
                if let trouble, let notice {
                    StatusNote(trouble.isOvertaken ? .review : .failed, notice: notice)
                        .padding(.horizontal, Metrics.space4)
                        .transition(.arriving)
                }
                if let saved {
                    DoneNote(notice: saved.savedNotice(shown, in: zone))
                        .padding(.horizontal, Metrics.space4)
                        .id(saved)
                        .transition(.arriving)
                }
                if model.offersAny { steps(shown) }
            }
            .motion(Motion.noticeIn, value: saved)
            .motion(Motion.noticeIn, value: trouble)
            .announces(notice)
            .saysSaved(saved?.savedNotice(shown, in: zone))
            .sensoryFeedback(trigger: saved) { _, saved in saved == nil ? nil : .success }
            .sensoryFeedback(trigger: model.trouble) { _, trouble in trouble == nil ? nil : .error }
            .sheet(item: $sheet, onDismiss: closed) { sheet in
                page(sheet, shown)
                    .presentationDetents(sheet == .move || sheet == .services || typeSize.isAccessibilitySize ? [.large] : [.medium, .large])
                    .presentationDragIndicator(.visible)
            }
        }
    }

    private func isToday(_ shown: DayVisit) -> Bool {
        TodayModel.serviceDate(at: shown.dropOffFrom, in: zone) == TodayModel.serviceDate(at: visit.now(), in: zone)
    }

    private func steps(_ shown: DayVisit) -> some View {
        HStack(spacing: Metrics.space12) {
            Group {
                if model.working == .confirm {
                    HStack(spacing: Metrics.space12) {
                        PawProgress(size: 22)
                        Text(verbatim: ChangesModel.Work.confirm.line(pet: shown.petName))
                    }
                    .foregroundStyle(Palette.secondaryText.color)
                    .accessibilityElement(children: .combine)
                } else {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Change the appointment")
                            .foregroundStyle(Palette.text.color)
                        if model.canMove, !isToday(shown) {
                            Text("Only an appointment for today can be checked in.")
                                .font(.subheadline)
                                .foregroundStyle(Palette.secondaryText.color)
                        }
                    }
                }
            }
            .font(.body)
            .multilineTextAlignment(.leading)
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .transition(.opacity)
            OptionsMenu(label: String(localized: "Options for \(shown.petName)"), options: options)
                .disabled(model.working != nil || visit.working != nil)
        }
        .padding(.leading, Metrics.space16)
        .padding(.trailing, Metrics.space4)
        .padding(.vertical, Metrics.space4)
        .frame(minHeight: Metrics.controlHeight)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
        .motion(Motion.swap, value: model.working)
    }

    private var options: [MenuOption] {
        let options: [MenuOption?] = [
            model.canConfirm ? MenuOption(id: "confirm", title: "Mark as confirmed") { Task { await model.confirm() } } : nil,
            model.canMove ? MenuOption(id: "move", title: "Move") { open(.move) } : nil,
            model.canChangeServices && visit.detail != nil ? MenuOption(id: "services", title: "Change the services") { open(.services) } : nil,
            model.canReassign ? MenuOption(id: "reassign", title: "Change the groomer") { open(.reassign) } : nil,
            model.canCancel ? MenuOption(id: "cancel", title: "Cancel the appointment", isDestructive: true) { open(.cancel) } : nil,
            model.canMarkNoShow ? MenuOption(id: "noShow", title: "Mark as no-show", isDestructive: true) { open(.noShow) } : nil,
        ]
        return options.compactMap(\.self)
    }

    private func open(_ other: Sheet) {
        model.dismissTrouble()
        sheet = other
    }

    /// A sheet closed without saving takes its failure with it. A change someone else made stays on screen.
    private func closed() {
        if model.trouble?.isOvertaken == false { model.dismissTrouble() }
    }

    /// Closes the sheet once the server has answered with where the visit stands.
    private func settle(_ work: @escaping @MainActor () async -> VisitModel.Outcome) {
        Task {
            if await work() != .notSaved { sheet = nil }
        }
    }

    @ViewBuilder
    private func page(_ sheet: Sheet, _ shown: DayVisit) -> some View {
        switch sheet {
        case .move:
            MoveSheet(model: model, visit: shown, zone: zone) { settle { await model.move() } }
        case .services:
            if let detail = visit.detail {
                ServicesSheet(model: model, booked: visit, detail: detail, zone: zone) { ids in settle { await model.changeServices(ids) } }
            }
        case .reassign:
            ReassignSheet(model: model, visit: shown, zone: zone) { id in settle { await model.reassign(to: id) } }
        case .cancel:
            CancelSheet(model: model, visit: shown, zone: zone) { reason in settle { await model.cancel(reason: reason) } }
        case .noShow:
            NoShowSheet(model: model, visit: shown, zone: zone) { settle { await model.markNoShow() } }
        }
    }
}

private extension ChangesModel {
    /// What a sheet shows about its own change: the line while it saves, or why it was not saved.
    func progress(of work: Work, pet: String, in zone: TimeZone) -> (working: String?, notice: Notice?) {
        if working == work { return (work.line(pet: pet), nil) }
        guard let trouble, trouble.work == work, !trouble.isOvertaken else { return (nil, nil) }
        return (nil, trouble.notice(pet: pet, in: zone))
    }
}

private struct MoveSheet: View {
    let model: ChangesModel
    let visit: DayVisit
    let zone: TimeZone
    let onMove: () -> Void

    var body: some View {
        let progress = model.progress(of: .move, pet: visit.petName, in: zone)
        SheetPage(
            title: String(localized: "Move \(visit.petName)"),
            text: String(localized: "Now \(BookingWords.whenAndWho(visit, in: zone))"),
            action: String(localized: "Move"),
            canAct: model.choice != nil && !model.staysAsItIs && !model.isReading,
            working: progress.working,
            notice: progress.notice,
            info: visit.isConfirmed ? about : nil,
            onAct: onMove
        ) {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                if let day = model.day {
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
                } else if model.readFailure == nil {
                    WaitingCard(title: "Getting the open times", minHeight: 130)
                }
                if let failure = model.readFailure {
                    UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.read() } }
                } else if let day = model.day {
                    TimesList(
                        open: model.open,
                        zone: zone,
                        usualId: visit.groomer?.id,
                        usualNote: "Groomer now",
                        choice: model.choice,
                        isReading: model.isReading,
                        empty: model.isClosed(day)
                            ? String(localized: "The salon is closed that day. Choose another day.")
                            : String(localized: "No groomer has an open time this day. Choose another day."),
                        onChoose: { model.chooseTime($0) }
                    )
                }
            }
            .keepsItsPlace()
            .disabled(model.working != nil)
        }
        .task { await model.startOver() }
    }

    private var about: ScreenInfo {
        ScreenInfo(
            title: String(localized: "About moving"),
            items: [.init(text: String(localized: "If the time changes, the client has to confirm again."))]
        )
    }
}

private struct ServicesSheet: View {
    let model: ChangesModel
    let booked: VisitModel
    let zone: TimeZone
    let onChange: ([String]) -> Void
    @State private var draft: PriceDraft

    init(model: ChangesModel, booked: VisitModel, detail: VisitDetail, zone: TimeZone, onChange: @escaping ([String]) -> Void) {
        self.model = model
        self.booked = booked
        self.zone = zone
        self.onChange = onChange
        _draft = State(initialValue: PriceDraft(detail))
    }

    var body: some View {
        let pet = booked.visit?.petName ?? ""
        let progress = model.progress(of: .services, pet: pet, in: zone)
        SheetPage(
            title: String(localized: "Services for \(pet)"),
            action: String(localized: "Change the services"),
            canAct: draft.changesServices,
            working: progress.working,
            notice: progress.notice,
            onAct: { onChange(draft.services.map(\.id)) }
        ) {
            Group {
                ServiceChoices(visit: booked, draft: $draft)
                EntryCard {
                    AgreedLine(
                        title: String(localized: "Estimate"),
                        amount: DayWords.price(
                            from: draft.services.reduce(0) { $0 + $1.service.fromCents },
                            to: draft.services.reduce(0) { $0 + $1.service.toCents }
                        ),
                        isTotal: true
                    )
                }
            }
            .disabled(model.working != nil)
        }
        .task { await booked.loadOffers() }
        .offering(booked, to: $draft)
        .onChange(of: draft.services) { model.dismissTrouble() }
    }
}

private struct ReassignSheet: View {
    let model: ChangesModel
    let visit: DayVisit
    let zone: TimeZone
    let onChoose: (String) -> Void
    @State private var chosen: String?

    var body: some View {
        let progress = model.progress(of: .reassign, pet: visit.petName, in: zone)
        let others = model.otherGroomers
        SheetPage(
            title: String(localized: "Another groomer for \(visit.petName)"),
            text: visit.groomer.map { String(localized: "Now \($0.name)") },
            action: String(localized: "Change the groomer"),
            canAct: others.free.contains { $0.id == chosen },
            working: progress.working,
            notice: progress.notice,
            info: others.full.isEmpty ? nil : about(others.full),
            onAct: { if let chosen { onChoose(chosen) } }
        ) {
            Group {
                if let failure = model.readFailure {
                    UnreadPart(notice: BookingWords.readTrouble(failure)) { Task { await model.read() } }
                } else if model.open == nil {
                    WaitingCard(title: "Getting the groomers")
                } else if others.free.isEmpty {
                    PartNote(String(localized: "Nobody else who works that day can take this visit."))
                } else {
                    RowCard {
                        ForEach(Array(others.free.enumerated()), id: \.element.id) { index, groomer in
                            if index > 0 { EntryDivider() }
                            PickRow(title: groomer.name, isChosen: groomer.id == chosen) { chosen = groomer.id }
                        }
                    }
                }
            }
            .disabled(model.working != nil)
        }
        .task { await model.startOver() }
    }

    private func about(_ full: [PersonRef]) -> ScreenInfo {
        let time = DayWords.window(from: visit.dropOffFrom, to: visit.dropOffTo, in: zone)
        return ScreenInfo(
            title: String(localized: "Who is not on the list"),
            items: [.init(head: String(localized: "No place at \(time)"), text: full.map(\.name).joined(separator: ", "))]
        )
    }
}

private struct CancelSheet: View {
    let model: ChangesModel
    let visit: DayVisit
    let zone: TimeZone
    let onCancel: (String) -> Void
    @State private var reason: CancelReason?

    var body: some View {
        let progress = model.progress(of: .cancel, pet: visit.petName, in: zone)
        SheetPage(
            title: String(localized: "Cancel the appointment of \(visit.petName)?"),
            text: BookingWords.whenAndWho(visit, in: zone),
            action: String(localized: "Cancel the appointment"),
            canAct: reason != nil,
            working: progress.working,
            notice: progress.notice,
            closeTitle: String(localized: "Keep it"),
            onAct: { if let reason { onCancel(reason.text) } }
        ) {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                FieldTitle("Reason")
                RowCard {
                    ForEach(Array(CancelReason.allCases.enumerated()), id: \.element) { index, one in
                        if index > 0 { EntryDivider() }
                        PickRow(title: one.text, isChosen: one == reason) { reason = one }
                    }
                }
                .disabled(model.working != nil)
                PartNote(String(localized: "A cancelled appointment cannot be brought back."))
            }
        }
    }
}

private struct NoShowSheet: View {
    let model: ChangesModel
    let visit: DayVisit
    let zone: TimeZone
    let onMark: () -> Void

    var body: some View {
        let progress = model.progress(of: .noShow, pet: visit.petName, in: zone)
        SheetPage(
            title: String(localized: "Mark \(visit.petName) as a no-show?"),
            text: BookingWords.whenAndWho(visit, in: zone),
            action: String(localized: "Mark as no-show"),
            working: progress.working,
            notice: progress.notice,
            onAct: onMark
        ) {
            PartNote(String(localized: "The no-show stays on the client's record. It cannot be undone."))
        }
    }
}
