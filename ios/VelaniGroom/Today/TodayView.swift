import SwiftUI

/// Where a tap on Today leads.
enum TodayRoute: Hashable {
    case visit(String)
    case attention(AttentionItem.Kind)
}

/// The salon's day: what needs a person first, then every pet by where its
/// visit stands. The list reads itself again every 30 seconds and when the
/// app comes back to the front.
struct TodayView: View {
    let session: Session
    let model: TodayModel

    @State private var path = NavigationPath()
    @Environment(\.scenePhase) private var scenePhase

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
            .refreshable { await model.load() }
            .navigationTitle("Today")
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: TodayRoute.self) { route in
                destination(route)
            }
        }
        .task {
            while !Task.isCancelled {
                await model.load()
                try? await Task.sleep(for: TodayModel.refreshEvery)
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await model.load() }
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
            Text("Today")
                .font(.largeTitle)
                .fontWeight(.bold)
                .foregroundStyle(Palette.text.color)
                .accessibilityAddTraits(.isHeader)
            if model.hasSeveralLocations, let location = model.location {
                locationMenu(location)
            }
            if let day = model.day {
                places(day.occupancy)
                    .padding(.top, Metrics.space4)
            }
            if let location = model.location {
                WalkInButton(session: session, salon: model.salon, locationId: location.id) { visit in
                    model.took(visit)
                } onOpen: { id in
                    path = NavigationPath([TodayRoute.visit(id)])
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Metrics.space4)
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
        if let day = model.day {
            if let failure = model.failure {
                stale(failure)
            }
            if !model.attention.isEmpty {
                attention
            }
            if day.visits.isEmpty {
                emptyDay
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
            RowCard {
                ForEach(Array(section.visits.enumerated()), id: \.element.id) { index, visit in
                    if index > 0 { EntryDivider() }
                    NavigationLink(value: TodayRoute.visit(visit.id)) {
                        DayRow(visit: visit, zone: zone, showsGroomer: model.showsGroomers)
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
        }
    }

    // MARK: What needs a person

    private var attention: some View {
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
                ForEach(Array(model.attention.enumerated()), id: \.element.id) { index, item in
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
        } else if item.visits.count > 1 {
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

    private var emptyDay: some View {
        ContentUnavailableView {
            Label {
                if model.salon.roles.owner || model.salon.roles.frontDesk {
                    Text("No appointments today")
                } else {
                    Text("No appointments for you today")
                }
            } icon: {
                Image(systemName: "pawprint")
            }
        } description: {
            Text("New ones show here as soon as someone books them.")
        }
        .padding(.top, Metrics.space24)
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
            Button("Try again") { Task { await model.load() } }
                .font(.body.weight(.semibold))
                .frame(minHeight: Metrics.minimumTarget)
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
                staff: model.staff
            )
        case .attention(let kind):
            AttentionListView(model: model, kind: kind)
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
                    Text("Reviewing these is not built on the phone yet.")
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
            if item.count > 1 {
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

    private var visits: [DayVisit] {
        model.attention.first { $0.kind == kind }?.visits ?? []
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
                    RowCard {
                        ForEach(Array(visits.enumerated()), id: \.element.id) { index, visit in
                            if index > 0 { EntryDivider() }
                            NavigationLink(value: TodayRoute.visit(visit.id)) {
                                DayRow(
                                    visit: visit,
                                    zone: model.location?.timeZone ?? .current,
                                    showsGroomer: model.showsGroomers
                                )
                            }
                            .buttonStyle(RowPressStyle())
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
