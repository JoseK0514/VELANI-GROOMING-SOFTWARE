import SwiftUI

/// The Calendar tab: a week or a month, and the chosen day's visits under it.
struct CalendarView: View {
    private enum Route: Hashable {
        case visit(String)
        case setup(SetupPlace)
        case client(ClientsRoute)
    }

    let session: Session
    let salon: Membership
    /// Tells Today that a visit was booked or changed here.
    let onChange: (DayVisit) -> Void

    @State private var model: CalendarModel
    @State private var path: [Route] = []
    /// The client and pet pages opened from a visit.
    @State private var clients: ClientsShelf
    @State private var isBooking = false
    /// When the pet booked last comes in. The calendar goes to that day once the booking closes.
    @State private var lastBooked: Date?
    @Environment(\.scenePhase) private var scenePhase

    /// - Parameter model: A prepared calendar, for a debug scene. The app makes its own.
    init(session: Session, salon: Membership, model: CalendarModel? = nil, onChange: @escaping (DayVisit) -> Void = { _ in }) {
        self.session = session
        self.salon = salon
        self.onChange = onChange
        _model = State(initialValue: model ?? CalendarModel(session: session, salon: salon))
        _clients = State(initialValue: ClientsShelf(session: session, salon: salon, start: nil))
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    content
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16)
                .padding(.top, Metrics.space8)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
                .motion(Motion.row, value: model.booked.map(\.id))
                .motion(Motion.row, value: model.notComing.map(\.id))
                .motion(Motion.noticeIn, value: model.failure)
                .motion(Motion.noticeIn, value: model.span)
            }
            .background(Palette.screen.color)
            .refreshable { await model.load() }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if model.canBook, model.location != nil, model.gaps.isEmpty {
                    ActionBar(title: String(localized: "New appointment")) {
                        lastBooked = nil
                        isBooking = true
                    }
                }
            }
            .navigationTitle("Calendar")
            .toolbar {
                // In the bar it comes and goes without moving the day under the grid.
                if model.day != nil, !model.showsToday {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Go to today") { Task { await model.choose(model.today) } }
                            .tint(Palette.accentText.color)
                    }
                }
                if model.location != nil {
                    ToolbarItem(placement: .primaryAction) { InfoButton(about) }
                }
            }
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .visit(let id): visit(id)
                case .setup(let place): SetupPlaceView(model: .shared(session, salon), place: place)
                case .client(let page): ClientsDestination(shelf: clients, route: page) { path.append(.client($0)) }
                }
            }
        }
        .sheet(isPresented: $isBooking, onDismiss: booked) {
            NewBookingView(session: session, salon: salon, start: .init(locationId: model.location?.id, day: model.day)) { visit in
                lastBooked = visit.dropOffFrom
                onChange(visit)
            }
        }
        .task {
            await model.refresh()
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if !Task.isCancelled { await model.load() }
            }
        }
        .onChange(of: path) { _, path in
            // What an owner set up on the page that just closed counts at once.
            if path.isEmpty, !model.gaps.isEmpty { Task { await model.load() } }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await model.refresh() }
            }
        }
    }

    private func booked() {
        Task {
            if let lastBooked {
                await model.saved(at: lastBooked)
            } else {
                await model.load()
            }
        }
    }

    private func visit(_ id: String) -> some View {
        VisitView(
            model: VisitModel(
                session: session,
                salon: salon,
                visitId: id,
                known: model.visits?.first { $0.visit.id == id }?.visit,
                onChange: { [model, onChange] visit in
                    onChange(visit)
                    Task { await model.load() }
                }
            ),
            zone: model.zone,
            staff: (model.rules?.groomers ?? []).map { StaffMember(id: $0.id, name: $0.name, isGroomer: true) },
            onOpen: { path.append(.client($0)) }
        )
    }

    private var about: ScreenInfo {
        var items = [ScreenInfo.Item(head: String(localized: "The number under a day"), text: String(localized: "How many pets are booked."))]
        if model.places != nil {
            items.append(.init(
                head: String(localized: "The busiest time"),
                text: String(localized: "The moment of the day with the most pets booked at once.")
            ))
        }
        return ScreenInfo(title: String(localized: "About the calendar"), items: items)
    }

    // MARK: The page

    @ViewBuilder private var content: some View {
        if let rules = model.rules, let location = model.location, let day = model.day {
            if rules.locations.count > 1 {
                LocationMenu(locations: rules.locations, current: location) { id in
                    Task { await model.chooseLocation(id) }
                }
            }
            if !model.gaps.isEmpty {
                MissingSetup(gaps: model.gaps, isOwner: salon.roles.owner) { place in
                    path = [.setup(place)]
                }
            }
            if model.gaps.isEmpty || model.visits?.isEmpty == false {
                days(day)
                if let failure = model.failure {
                    UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.load() } }
                        .transition(.opacity)
                }
                visits(day)
            }
        } else if case .refused = model.failure, let failure = model.failure {
            UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.load() } }
        } else if let failure = model.failure {
            nothing(failure)
        } else {
            reading
        }
    }

    private func days(_ day: String) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Picker("How much to show", selection: Binding(
                get: { model.span },
                set: { span in Task { await model.show(span) } }
            )) {
                Text("Week").tag(CalendarModel.Span.week)
                Text("Month").tag(CalendarModel.Span.month)
            }
            .pickerStyle(.segmented)
            DaysGrid(
                days: model.days,
                day: day,
                today: model.today,
                isClosed: { model.isClosed($0) },
                count: { model.count(on: $0) },
                onChoose: { one in Task { await model.choose(one) } },
                onMove: { step in Task { await model.move(by: step) } }
            )
        }
    }

    @ViewBuilder
    private func visits(_ day: String) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            GroupTitle(title: BookingWords.dayTitle(day))
            // The line keeps its place while it is read, in a language that needs two of them too.
            let line = BookingWords.dayLine(isClosed: model.isClosed(day), places: model.places)
            PartNote(line ?? String(localized: "Places taken at the busiest time: \(0) of \(0)"))
                .opacity(line == nil ? 0 : 1)
                .accessibilityHidden(line == nil)
            if model.visits == nil {
                if model.failure == nil { WaitingCard(title: "Getting the appointments") }
            } else if model.booked.isEmpty {
                if !model.isClosed(day) {
                    PartNote(
                        model.canBook
                            ? String(localized: "No appointments this day.")
                            : String(localized: "No appointments for you this day.")
                    )
                }
            } else {
                rows(model.booked)
            }
        }
        .id(day)
        .transition(.opacity)
        if !model.notComing.isEmpty {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                GroupTitle(title: String(localized: "Cancelled and no-shows"))
                rows(model.notComing)
            }
            .transition(.opacity)
        }
    }

    private func rows(_ visits: [DayVisit]) -> some View {
        RowCard {
            ForEach(Array(visits.enumerated()), id: \.element.id) { index, visit in
                VStack(spacing: 0) {
                    if index > 0 { EntryDivider() }
                    NavigationLink(value: Route.visit(visit.id)) {
                        DayRow(visit: visit, zone: model.zone, showsGroomer: model.showsGroomers)
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
        }
    }

    private var reading: some View {
        VStack(spacing: Metrics.space12) {
            PawProgress(size: 28)
            Text("Getting the calendar")
                .font(.body)
        }
        .foregroundStyle(Palette.secondaryText.color)
        .frame(maxWidth: .infinity)
        .padding(.top, 96)
        .accessibilityElement(children: .combine)
    }

    /// The calendar could not be read even once.
    private func nothing(_ failure: APIFailure) -> some View {
        ContentUnavailableView {
            switch failure {
            case .offline: Label("No connection", systemImage: "wifi.slash")
            case .notFound: Label("No location in use", systemImage: "mappin.slash")
            default: Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            switch failure {
            case .offline: Text("The calendar needs a connection to read the appointments.")
            case .notFound: Text("This salon has no location in use. Ask its owner to add one.")
            default: Text("Try again in a moment.")
            }
        } actions: {
            if failure != .notFound {
                Button("Try again") { Task { await model.load() } }
                    .font(.body.weight(.semibold))
                    .frame(minHeight: Metrics.minimumTarget)
            }
        }
        .padding(.top, Metrics.space24)
    }
}
