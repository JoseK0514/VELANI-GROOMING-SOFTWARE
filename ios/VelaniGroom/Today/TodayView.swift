import SwiftUI

/// Where a tap on Today leads.
enum TodayRoute: Hashable {
    case visit(String)
    case attention(AttentionItem.Kind)
    case money
}

/// The salon's day: what needs a person first, then every pet by where its
/// visit stands. The list reads itself again every 30 seconds and when the
/// app comes back to the front.
struct TodayView: View {
    let session: Session
    let model: TodayModel

    /// How soon a debug scene goes back to the list from the visit it opened on.
    private let returnsAfter: Duration?
    /// Goes to the tab with every client. Nil where there is none, such as a debug scene.
    private let onClients: (() -> Void)?

    @State private var path: NavigationPath
    /// The client and pet pages opened from a visit.
    @State private var clients: ClientsShelf
    @Namespace private var rows
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// - Parameters:
    ///   - route: For a debug scene: what is open over the list at the start.
    ///   - returnsAfter: For a debug scene: when it goes back to the list.
    init(
        session: Session, model: TodayModel, opening route: TodayRoute? = nil, returnsAfter: Duration? = nil,
        onClients: (() -> Void)? = nil
    ) {
        self.session = session
        self.model = model
        self.returnsAfter = returnsAfter
        self.onClients = onClients
        _clients = State(initialValue: ClientsShelf(session: session, salon: model.salon, start: nil))
        _path = State(initialValue: route.map { NavigationPath([$0]) } ?? NavigationPath())
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    SetupSteps(session: session, salon: model.salon) { header }
                    content
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.top, Metrics.space8)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
            }
            .background(Palette.screen.color)
            // Keeps the list from passing behind the clock and the battery.
            .safeAreaInset(edge: .top, spacing: 0) {
                Color.clear
                    .frame(height: 0)
                    .background(Palette.screen.color)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await model.load() }
            // A row travels in front of the person: only while the list is on the screen,
            // and not before they have seen where it was.
            .task(id: reduceMotion) {
                try? await Task.sleep(for: .seconds(0.5))
                guard !Task.isCancelled else { return }
                model.uncover { [reduceMotion] change in Motion.moveRows(reduceMotion: reduceMotion, change) }
            }
            .onDisappear { model.cover() }
            // The row travels, then its line is combed.
            .task(id: model.justReady) {
                guard !model.justReady.isEmpty else { return }
                try? await Task.sleep(for: .seconds(Motion.row.seconds + Motion.Length.combedLine + 1))
                if !Task.isCancelled { model.endCombing() }
            }
            .navigationTitle("Today")
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: TodayRoute.self) { route in
                destination(route)
            }
            .navigationDestination(for: ClientsRoute.self) { route in
                ClientsDestination(shelf: clients, route: route) { path.append($0) }
            }
        }
        .task {
            await model.refresh()
            while !Task.isCancelled {
                try? await Task.sleep(for: TodayModel.refreshEvery)
                if !Task.isCancelled { await model.load() }
            }
        }
        .onChange(of: path.isEmpty) { _, isEmpty in
            // What an owner set up on the page that just closed counts at once.
            if isEmpty { Task { await model.refresh() } }
        }
        .task {
            guard let returnsAfter else { return }
            try? await Task.sleep(for: returnsAfter)
            path = NavigationPath()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await model.refresh() }
            }
        }
    }

    private var zone: TimeZone {
        model.location?.timeZone ?? .current
    }

    // MARK: The top of the screen

    private var header: some View {
        VStack(alignment: .leading, spacing: Metrics.space4) {
            Text(verbatim: DayWords.dateLine(model.shownDate, in: zone))
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(Palette.secondaryText.color)
            if typeSize.isAccessibilitySize {
                title
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    // The title keeps its width and the button gets all the rest, so its words stay on one line.
                    title
                        .fixedSize()
                    Spacer(minLength: Metrics.space16)
                    walkIn
                        .layoutPriority(1)
                        .multilineTextAlignment(.trailing)
                }
            }
            if model.hasSeveralLocations, let location = model.location {
                locationMenu(location)
            }
            if let day = model.shown {
                if day.everyoneHasGone {
                    goneHome(day.serviceDate)
                } else {
                    places(day.occupancy)
                }
            } else if model.failure == nil {
                // Holds the line's place, so nothing under it moves when the day arrives.
                Text(verbatim: " ")
                    .font(.subheadline)
                    .accessibilityHidden(true)
            }
            if model.salon.isOffice {
                NavigationLink(value: TodayRoute.money) {
                    Text("Day's money")
                        .font(.body)
                        .frame(minHeight: Metrics.minimumTarget)
                        .contentShape(Rectangle())
                }
                .tint(Palette.accentText.color)
            }
            if typeSize.isAccessibilitySize {
                walkIn
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Metrics.space4)
    }

    private var title: some View {
        Text("Today")
            .font(.largeTitle)
            .fontWeight(.bold)
            .foregroundStyle(Palette.text.color)
            .accessibilityAddTraits(.isHeader)
    }

    /// Beside the title, or under the places when the text is too large for one line.
    @ViewBuilder private var walkIn: some View {
        if let location = model.location {
            WalkInButton(session: session, salon: model.salon, locationId: location.id) { visit in
                model.took(visit)
            } onOpen: { id in
                path = NavigationPath([TodayRoute.visit(id)])
            }
        } else if model.failure == nil, model.salon.roles.owner || model.salon.roles.frontDesk {
            // Holds the place of the button, which waits for the location.
            Text(verbatim: " ")
                .font(.body)
                .frame(minHeight: Metrics.minimumTarget)
                .accessibilityHidden(true)
        }
    }

    private func locationMenu(_ current: SalonLocation) -> some View {
        Menu {
            Picker("Location", selection: Binding(
                get: { current.id },
                set: { id in
                    guard let chosen = model.locations.first(where: { $0.id == id }) else { return }
                    Task { await model.choose(chosen) }
                }
            )) {
                ForEach(model.locations) { location in
                    Text(verbatim: location.name).tag(location.id)
                }
            }
        } label: {
            HStack(spacing: Metrics.space4) {
                Text(verbatim: current.name)
                    .font(.body)
                    .fontWeight(.medium)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.footnote.weight(.semibold))
                    .accessibilityHidden(true)
            }
            .frame(minHeight: Metrics.minimumTarget)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Location")
        .accessibilityValue(Text(verbatim: current.name))
    }

    private func places(_ occupancy: Occupancy) -> some View {
        let tone: LineTone = switch occupancy.level {
        case .room: .quiet
        case .full: .warning
        case .over: .bad
        }
        return Text(verbatim: DayWords.places(occupancy))
            .font(.subheadline)
            .fontWeight(tone == .quiet ? .regular : .semibold)
            .monospacedDigit()
            .foregroundStyle(tone.color)
    }

    // MARK: The day

    @ViewBuilder private var content: some View {
        if let day = model.shown {
            if let failure = model.failure {
                stale(failure)
            }
            if !day.visits.isEmpty { DaySearch(model: model) }
            if !model.isSearching, !model.attention(in: day).isEmpty {
                attention(model.attention(in: day))
            }
            if day.visits.isEmpty {
                emptyDay(day.serviceDate)
            } else if model.isSearching, model.sections.isEmpty {
                notToday
            } else {
                ForEach(model.sections) { section in
                    group(section)
                }
            }
        } else if let failure = model.failure {
            unread(failure)
        } else {
            reading
        }
    }

    private func group(_ section: TodayModel.Section) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: section.group.title, count: section.visits.count)
            // The card does not clip: a row on its way to another group is outside of it for a moment.
            EntryCard {
                ForEach(Array(section.visits.enumerated()), id: \.element.id) { index, visit in
                    if index > 0 { EntryDivider() }
                    NavigationLink(value: TodayRoute.visit(visit.id)) {
                        DayRow(visit: visit, zone: zone, showsGroomer: model.showsGroomers, isUnderItsTitle: true, faces: faces)
                    }
                    .buttonStyle(RowPressStyle(isFirst: index == 0, isLast: index == section.visits.count - 1))
                    .movesBetweenGroups(visit.id, in: rows)
                    .combed(when: model.justReady.contains(visit.id))
                }
            }
        }
    }

    private var faces: PetFaces { .of(session, model.salon.businessId) }

    /// Nobody on the day has that name. The pet may still be a client of the salon.
    private var notToday: some View {
        let search = model.search.trimmingCharacters(in: .whitespacesAndNewlines)
        return VStack(spacing: Metrics.space12) {
            Text("“\(search)” is not on today")
                .font(.title2)
                .fontWeight(.bold)
                .foregroundStyle(Palette.text.color)
                .accessibilityAddTraits(.isHeader)
            Text("Only today's visits are searched here. Every client and pet is in Clients.")
                .font(.body)
                .foregroundStyle(Palette.secondaryText.color)
            if let onClients {
                LinkButton("Look in Clients", action: onClients)
            }
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space24)
        .task(id: search) {
            // Once the person stops typing, and not at each letter.
            try? await Task.sleep(for: .seconds(0.7))
            guard !Task.isCancelled else { return }
            AccessibilityNotification.Announcement(String(localized: "“\(search)” is not on today")).post()
        }
    }

    // MARK: What needs a person

    private func attention(_ items: [TodayModel.Attention]) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                Image(systemName: "exclamationmark.circle")
                    .font(.title3.weight(.medium))
                    .foregroundStyle(Palette.caution.color)
                    .accessibilityHidden(true)
                Text("Needs attention")
                    .font(.title3)
                    .fontWeight(.semibold)
                    .foregroundStyle(Palette.text.color)
            }
            .padding(.horizontal, Metrics.space4)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)

            RowCard {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    if index > 0 { EntryDivider() }
                    attentionRow(item)
                }
            }
        }
    }

    @ViewBuilder
    private func attentionRow(_ item: TodayModel.Attention) -> some View {
        if item.visits.count == 1 {
            NavigationLink(value: TodayRoute.visit(item.visits[0].id)) {
                AttentionRow(item: item, opens: true)
            }
            .buttonStyle(RowPressStyle())
        } else if item.visits.count > 1 || item.kind == .changeToReview {
            NavigationLink(value: TodayRoute.attention(item.kind)) {
                AttentionRow(item: item, opens: true)
            }
            .buttonStyle(RowPressStyle())
        } else {
            AttentionRow(item: item, opens: false)
        }
    }

    // MARK: States without a list

    private var reading: some View {
        VStack(spacing: Metrics.space12) {
            PawProgress(size: 28)
            Text("Getting today's appointments")
                .font(.body)
        }
        .foregroundStyle(Palette.secondaryText.color)
        .frame(maxWidth: .infinity)
        .padding(.top, 96)
        .accessibilityElement(children: .combine)
    }

    /// Velo trots in on the first look at an empty day. After that Velo is there from the start.
    private func emptyDay(_ date: String) -> some View {
        VStack(spacing: Metrics.space12) {
            PlayedOnce(.emptyDay, whose: "\(session.person?.id ?? "").\(model.salon.businessId)", when: date, in: session.defaults) { plays in
                VeloArrives(plays: plays)
            }
            .padding(.bottom, Metrics.space4)
            Group {
                if model.salon.roles.owner || model.salon.roles.frontDesk {
                    Text("No appointments today")
                } else {
                    Text("No appointments for you today")
                }
            }
            .font(.title2)
            .fontWeight(.bold)
            .foregroundStyle(Palette.text.color)
            .accessibilityAddTraits(.isHeader)
            Text("New ones show here as soon as someone books them.")
                .font(.body)
                .foregroundStyle(Palette.secondaryText.color)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space24)
    }

    /// Said once the day's last pet has left, where the places were counted. Velo
    /// trots out beside it only for a person who saw it happen.
    @ViewBuilder
    private func goneHome(_ date: String) -> some View {
        let words = Text("Everyone has gone home.")
            .font(.subheadline)
            .foregroundStyle(Palette.secondaryText.color)
        if typeSize.isAccessibilitySize {
            words
            lastPet(date)
                .frame(maxWidth: .infinity, alignment: .trailing)
        } else {
            HStack(spacing: Metrics.space12) {
                words
                    .frame(maxWidth: .infinity, alignment: .leading)
                // It takes no height, so the list under it does not move.
                lastPet(date)
                    .frame(height: 0)
            }
        }
    }

    @ViewBuilder
    private func lastPet(_ date: String) -> some View {
        if model.sawLastLeave, let location = model.location {
            PlayedOnce(.goneHome, whose: location.id, when: date, in: session.defaults) { plays in
                VeloLeaves(plays: plays)
            }
        }
    }

    private func stale(_ failure: APIFailure) -> some View {
        let read = model.loadedAt.map { String(localized: "Last read at \(DayWords.time($0, in: zone)).") }
        return StatusNote(
            .review,
            title: failure == .offline ? "No connection." : "The server did not answer.",
            detail: read,
            actionTitle: "Try again"
        ) {
            Task { await model.load() }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space8)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }

    private func unread(_ failure: APIFailure) -> some View {
        ContentUnavailableView {
            switch failure {
            case .offline: Label("No connection", systemImage: "wifi.slash")
            case .notFound: Label("No location in use", systemImage: "mappin.slash")
            default: Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            switch failure {
            case .offline: Text("Today needs a connection to read the day's appointments.")
            case .notFound: Text("This salon has no location in use. Ask its owner to add one.")
            default: Text("Try again in a moment.")
            }
        } actions: {
            Button {
                Task { await model.load() }
            } label: {
                Text("Try again")
                    .font(.body.weight(.semibold))
                    .fingerRoom(.center)
            }
        }
        .padding(.top, Metrics.space24)
    }

    // MARK: Where a row leads

    @ViewBuilder
    private func destination(_ route: TodayRoute) -> some View {
        switch route {
        case .visit(let id):
            VisitView(
                model: VisitModel(
                    session: session,
                    salon: model.salon,
                    visitId: id,
                    known: model.day?.visits.first { $0.id == id },
                    onChange: { [model] visit in model.took(visit) }
                ),
                zone: zone,
                staff: model.staff,
                onOpen: { path.append($0) }
            )
        case .attention(.changeToReview) where model.salon.isOffice:
            ReviewView(model: ReviewModel(session: session, salon: model.salon)) { [model] visit in model.took(visit) }
        case .attention(let kind):
            AttentionListView(model: model, kind: kind, faces: faces)
        case .money:
            DayMoneyView(session: session, salon: model.salon)
        }
    }
}

/// One kind of thing that needs a person, with the pets it is about.
struct AttentionRow: View {
    let item: TodayModel.Attention
    let opens: Bool

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: item.kind.title)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                if item.visits.isEmpty {
                    Text("Not saved, because the visit had already changed.")
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                } else {
                    Text(verbatim: item.visits.map(\.petName).joined(separator: ", "))
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            if item.showsCount {
                Text(verbatim: item.count.formatted())
                    .font(.body)
                    .monospacedDigit()
                    .foregroundStyle(Palette.secondaryText.color)
            }
            if opens {
                RowArrow()
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// Every visit one kind of attention is about.
struct AttentionListView: View {
    let model: TodayModel
    let kind: AttentionItem.Kind
    var faces: PetFaces?

    private var visits: [DayVisit] {
        model.attention.first { $0.kind == kind }?.visits ?? []
    }

    private var zone: TimeZone { model.location?.timeZone ?? .current }

    /// Visits that need another groomer can be on later days, so each day says its name.
    private var days: [(name: String, visits: [DayVisit])] {
        guard kind == .groomerLeft else { return [("", visits)] }
        return visits.reduce(into: []) { days, visit in
            let name = DayWords.dateLine(visit.dropOffFrom, in: zone)
            if days.last?.name == name {
                days[days.count - 1].visits.append(visit)
            } else {
                days.append((name, [visit]))
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                if visits.isEmpty {
                    Text("Nothing here needs you now.")
                        .font(.body)
                        .foregroundStyle(Palette.secondaryText.color)
                        .padding(.horizontal, Metrics.space4)
                } else {
                    ForEach(days, id: \.name) { day in
                        VStack(alignment: .leading, spacing: Metrics.space8) {
                            if !day.name.isEmpty { GroupTitle(title: day.name, count: day.visits.count) }
                            RowCard {
                                ForEach(Array(day.visits.enumerated()), id: \.element.id) { index, visit in
                                    if index > 0 { EntryDivider() }
                                    NavigationLink(value: TodayRoute.visit(visit.id)) {
                                        DayRow(
                                            visit: visit,
                                            zone: zone,
                                            showsGroomer: model.showsGroomers || kind == .groomerLeft,
                                            faces: faces
                                        )
                                    }
                                    .buttonStyle(RowPressStyle())
                                }
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity)
        }
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: kind.title))
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Finds a pet or a client among the visits of the day.
private struct DaySearch: View {
    @Bindable var model: TodayModel
    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(spacing: Metrics.space8) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(Palette.secondaryText.color)
                .accessibilityHidden(true)
            TextField("Find a pet or client today", text: $model.search, prompt: Text("Pet or client").foregroundStyle(Palette.secondaryText.color))
                .focused($isFocused)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .foregroundStyle(Palette.text.color)
            if !model.search.isEmpty {
                Button {
                    model.search = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(Palette.secondaryText.color)
                        .frame(width: Metrics.minimumTarget, height: Metrics.minimumTarget)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear the search")
            }
        }
        .font(.body)
        .padding(.leading, Metrics.space12)
        .padding(.trailing, model.search.isEmpty ? Metrics.space12 : 0)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
        .background(Palette.fill.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
    }
}
