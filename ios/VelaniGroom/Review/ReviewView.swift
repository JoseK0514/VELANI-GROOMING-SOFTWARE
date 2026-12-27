import SwiftUI

/// The way in from More, with how many wait.
struct ReviewRow: View {
    let session: Session
    let salon: Membership
    @State private var model: ReviewModel
    @Environment(\.scenePhase) private var scenePhase

    init(session: Session, salon: Membership) {
        self.session = session
        self.salon = salon
        _model = State(initialValue: ReviewModel(session: session, salon: salon))
    }

    var body: some View {
        RowCard {
            NavigationLink {
                ReviewView(model: ReviewModel(session: session, salon: salon))
            } label: {
                SetupRow(title: String(localized: "Changes to review"), side: ReviewWords.count(model))
            }
            .buttonStyle(RowPressStyle())
        }
        // Someone may have reviewed them meanwhile, or the connection may be back.
        .task { await model.count() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await model.count() } }
        }
    }
}

/// Every step that was not applied because the visit had changed first.
struct ReviewView: View {
    /// How a debug scene starts.
    struct Start {
        /// The change whose sheet is open.
        var opens: String?
        var note = ""
        var isDone = false
        var visitId: String?
    }

    @State private var model: ReviewModel
    @State private var open: ReviewEntry?
    /// The visit to open once the sheet it was asked from is gone.
    @State private var asked: String?
    @State private var visitId: String?
    /// The client or the pet opened from that visit.
    @State private var person: ClientsRoute?
    @State private var clients: ClientsShelf
    @Environment(\.scenePhase) private var scenePhase
    private let start: Start
    /// A visit was changed here.
    private let onChange: (DayVisit) -> Void

    init(model: ReviewModel, start: Start = Start(), onChange: @escaping (DayVisit) -> Void = { _ in }) {
        _model = State(initialValue: model)
        _clients = State(initialValue: ClientsShelf(session: model.session, salon: model.salon, start: nil))
        self.start = start
        self.onChange = onChange
    }

    var body: some View {
        ClientsPage(title: String(localized: "Changes to review"), info: ReviewWords.info) {
            ClientsHead(title: String(localized: "Changes to review"), lines: [])
            if let entries = model.entries {
                if let failure = model.failure {
                    ClientsUnread(failure: failure) { await model.load() }
                }
                if entries.isEmpty, model.failure == nil, !model.hasMore {
                    nothing
                } else {
                    days
                }
            } else if let failure = model.failure {
                unread(failure)
            } else {
                ClientsHeldRows(count: 3, label: "Getting the changes to review", lines: 3)
            }
        }
        .motion(Motion.noticeIn, value: model.failure)
        .motion(Motion.row, value: model.entries?.map(\.id))
        .refreshable { await model.load() }
        .task {
            // Coming back from a visit keeps the list where it was.
            guard model.entries == nil else { return }
            await model.load()
        }
        .onChange(of: model.entries == nil) { _, isWaiting in
            // A debug scene opens its sheet or its visit once the list is read.
            guard !isWaiting else { return }
            open = model.entries?.first { $0.id == start.opens }
            visitId = start.visitId
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await model.load() } }
        }
        .sheet(item: $open, onDismiss: {
            visitId = asked
            asked = nil
            Task { await model.settle() }
        }) { entry in
            ReviewSheet(model: model, entry: entry, note: start.note, isDone: start.isDone) { visit in
                asked = visit
                open = nil
            }
        }
        .navigationDestination(item: $visitId) { id in
            VisitView(
                model: VisitModel(
                    session: model.session,
                    salon: model.salon,
                    visitId: id,
                    known: model.entries?.first { $0.detail?.visit.id == id }?.detail?.visit,
                    now: model.now,
                    onChange: { [model, onChange] visit in
                        model.took(visit)
                        onChange(visit)
                    }
                ),
                zone: model.zone,
                staff: model.staff,
                onOpen: { person = $0 }
            )
            .navigationDestination(item: $person) { ClientsTrail(shelf: clients, route: $0) }
        }
    }

    @ViewBuilder private var days: some View {
        ForEach(model.days) { day in
            VStack(alignment: .leading, spacing: Metrics.space8) {
                GroupTitle(title: ReviewWords.dayTitle(day.entries[0], now: model.now(), in: model.zone))
                ClientsRows(day.entries) { entry in
                    Button { open = entry } label: {
                        SetupRow(
                            title: ReviewWords.notApplied(entry),
                            lines: [ReviewWords.attempted(entry, in: model.zone), ReviewWords.whyNot(entry)]
                        )
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
            .transition(.opacity)
        }
        if let failure = model.moreFailure {
            ClientsUnread(failure: failure) { await model.loadMore() }
        } else if model.hasMore {
            ClientsLink(model.isLoadingMore ? "Getting older changes" : "Show older changes") {
                Task { await model.loadMore() }
            }
            .disabled(model.isLoadingMore)
        }
    }

    private var nothing: some View {
        VStack(spacing: Metrics.space12) {
            VeloArrives(plays: false)
                .padding(.bottom, Metrics.space4)
            Text("Nothing to review")
                .font(.title2)
                .fontWeight(.bold)
                .foregroundStyle(Palette.text.color)
                .accessibilityAddTraits(.isHeader)
            Text("Every step your team took is on its visit.")
                .font(.body)
                .foregroundStyle(Palette.secondaryText.color)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space24)
        .transition(.opacity)
    }

    private func unread(_ failure: APIFailure) -> some View {
        let isOffline = failure == .offline
        return ContentUnavailableView {
            if isOffline {
                Label("No connection", systemImage: "wifi.slash")
            } else {
                Label("The server did not answer", systemImage: "exclamationmark.icloud")
            }
        } description: {
            Text(isOffline ? "The changes show here once the connection is back." : "Try again in a moment.")
        } actions: {
            Button { Task { await model.load() } } label: { Text("Try again").fingerRoom(.center) }
                .font(.body.weight(.semibold))
                .disabled(model.isLoading)
        }
    }
}

/// One change in full, the way to its visit, and the note that goes with the review.
private struct ReviewSheet: View {
    let model: ReviewModel
    let entry: ReviewEntry
    let onVisit: (String) -> Void
    @State private var note: String
    @State private var isDone: Bool

    init(model: ReviewModel, entry: ReviewEntry, note: String, isDone: Bool, onVisit: @escaping (String) -> Void) {
        self.model = model
        self.entry = entry
        self.onVisit = onVisit
        _note = State(initialValue: note)
        _isDone = State(initialValue: isDone)
    }

    var body: some View {
        let progress = model.sender.progress(.reviewing)
        let facts = ReviewWords.facts(entry, staff: model.staff, in: model.zone)
        ClientsSheet(
            title: ReviewWords.notApplied(entry),
            text: ReviewWords.attempted(entry, in: model.zone) + "\n" + ReviewWords.whyNot(entry),
            action: String(localized: "Mark as reviewed"),
            progress: progress,
            warning: isDone || progress.notice != nil ? nil : String(localized: "This does not change the visit."),
            done: isDone ? String(localized: "Marked as reviewed") : nil,
            onAct: { isDone = await model.finish(entry.id, note: note) },
            onDone: { Task { await model.leave(entry.id) } }
        ) {
            if let visit = entry.detail?.visit {
                RowCard {
                    Button { onVisit(visit.id) } label: {
                        SetupRow(title: String(localized: "Open the visit"))
                    }
                    .buttonStyle(RowPressStyle())
                }
                .disabled(progress.working != nil || isDone)
            }
            if !facts.isEmpty {
                EntryCard {
                    ForEach(Array(facts.enumerated()), id: \.offset) { index, fact in
                        if index > 0 { EntryDivider() }
                        EntryRow(verbatim: fact.label, value: fact.value, note: fact.note)
                    }
                }
            }
            ClientsField(
                label: "Review note (optional)",
                kind: .lines,
                text: $note,
                prompt: String(localized: "What you found or fixed"),
                maxLength: 500
            )
        }
    }
}
