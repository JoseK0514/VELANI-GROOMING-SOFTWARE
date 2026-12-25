import SwiftUI

/// Where a tap in Clients leads.
enum ClientsRoute: Hashable {
    case client(String)
    case pet(client: String, pet: String)
    case visit(client: String, visit: String)
}

/// What is already open or filled in, for a debug scene.
struct ClientsStart {
    var path: [ClientsRoute] = []
    var list: ClientListModel?
    var form: NewClientModel?
    var clientSheet: ClientSheet?
    var petSheet: PetSheet?
    /// A change that is on its way.
    var working: ClientsWork?
    var done: String?
}

/// The pages that are open share what they read, so a change on a pet's page
/// shows on its client's page and in the list.
@MainActor
final class ClientsShelf {
    let session: Session
    let salon: Membership
    let list: ClientListModel
    let facts: SalonFacts
    private let start: ClientsStart?
    private var clients: [String: ClientModel] = [:]

    init(session: Session, salon: Membership, start: ClientsStart?) {
        self.session = session
        self.salon = salon
        self.start = start
        list = start?.list ?? ClientListModel(session: session, salon: salon)
        facts = SalonFacts(session: session, salon: salon)
    }

    func client(_ id: String) -> ClientModel {
        if let open = clients[id] { return open }
        let model = ClientModel(session: session, salon: salon, clientId: id, facts: facts, onChange: { [list] in
            Task { await list.load() }
        })
        model.sender.working = start?.working
        clients[id] = model
        return model
    }

    func pet(_ id: String, of clientId: String) -> PetModel {
        let client = client(clientId)
        let model = PetModel(
            session: session,
            salon: salon,
            petId: id,
            facts: facts,
            known: client.client?.pets.first { $0.id == id } ?? list.rows?.flatMap(\.pets).first { $0.id == id },
            onChange: { [list] in
                Task {
                    await client.load()
                    await list.load()
                }
            }
        )
        model.sender.working = start?.working
        return model
    }
}

/// Clients: everyone from A to Z, found by owner, pet or phone.
struct ClientsView: View {
    let session: Session
    let salon: Membership

    @State private var shelf: ClientsShelf
    @State private var path: [ClientsRoute]
    @State private var isAdding: Bool
    private let start: ClientsStart?

    /// - Parameter start: What a debug scene opens with. The app leaves it out.
    init(session: Session, salon: Membership, start: ClientsStart? = nil) {
        self.session = session
        self.salon = salon
        self.start = start
        _shelf = State(initialValue: ClientsShelf(session: session, salon: salon, start: start))
        _path = State(initialValue: start?.path ?? [])
        _isAdding = State(initialValue: start?.form != nil)
    }

    var body: some View {
        NavigationStack(path: $path) {
            ClientListView(model: shelf.list, onOpen: { path.append(.client($0)) }, onNew: { isAdding = true })
                .navigationDestination(for: ClientsRoute.self) { destination($0) }
        }
        .onAppear { shelf.facts.renew() }
        .sheet(isPresented: $isAdding) {
            NewClientForm(
                session: session,
                salon: salon,
                search: shelf.list.search,
                model: start?.form,
                done: start?.done,
                onCreated: { client, _ in
                    // The new name takes its place in the list, so an old search does not hide it.
                    shelf.list.search = ""
                    Task { await shelf.list.load() }
                    path = [.client(client.id)]
                },
                onUseExisting: { path = [.client($0.id)] }
            )
        }
    }

    @ViewBuilder
    private func destination(_ route: ClientsRoute) -> some View {
        switch route {
        case .client(let id):
            ClientPage(
                model: shelf.client(id),
                known: shelf.list.rows?.first { $0.id == id },
                opening: start?.clientSheet,
                done: start?.done,
                open: { path.append($0) }
            )
        case .pet(let clientId, let id):
            PetPage(
                model: shelf.pet(id, of: clientId),
                opening: start?.petSheet,
                done: start?.done,
                onVisit: { path.append(.visit(client: clientId, visit: $0)) }
            )
        case .visit(let clientId, let id):
            ClientVisit(client: shelf.client(clientId), visitId: id)
        }
    }
}

private struct ClientListView: View {
    @Bindable var model: ClientListModel
    let onOpen: (String) -> Void
    let onNew: () -> Void

    private var isOffice: Bool { model.salon.isOffice }
    private var isSearching: Bool { model.isLoading && ClientEntry.trimmed(model.search) != model.shownSearch }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Metrics.space24) {
                if let failure = model.failure {
                    ClientsUnread(failure: failure) { await model.load() }
                }
                if let rows = model.rows {
                    if rows.isEmpty { nobody } else { letters }
                } else if model.failure == nil {
                    ClientsHeldRows(count: 6, label: "Getting your clients", lines: 3)
                }
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.top, Metrics.space8)
            .padding(.bottom, Metrics.space24)
            .frame(maxWidth: .infinity)
            // The mark stands at the end of the first letter's line, so nothing moves for it.
            .overlay(alignment: .topTrailing) {
                PawProgress(size: 22)
                    .foregroundStyle(Palette.secondaryText.color)
                    .padding(.trailing, Metrics.space16 + Metrics.space4)
                    .padding(.top, Metrics.space8)
                    .opacity(isSearching && model.failure == nil ? 1 : 0)
                    .motion(Motion.swap, value: isSearching)
            }
            .motion(Motion.noticeIn, value: model.failure)
        }
        .scrollDismissesKeyboard(.immediately)
        .background(Palette.screen.color)
        .navigationTitle("Clients")
        .searchable(text: $model.search, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Owner, pet or phone"))
        .autocorrectionDisabled()
        .toolbar {
            if isOffice {
                ToolbarItem(placement: .primaryAction) {
                    Button(action: onNew) { Label("Add a client", systemImage: "plus") }
                        .tint(Palette.accentText.color)
                }
            }
        }
        .refreshable { await model.load() }
        .task(id: model.search) {
            // The first list is read at once, and a search once the typing rests.
            if model.rows != nil, ClientEntry.trimmed(model.search) != model.shownSearch {
                try? await Task.sleep(for: .milliseconds(250))
                guard !Task.isCancelled else { return }
            }
            await model.load()
        }
    }

    @ViewBuilder private var letters: some View {
        ForEach(model.sections) { section in
            VStack(alignment: .leading, spacing: Metrics.space8) {
                Text(verbatim: section.letter)
                    .font(.headline)
                    .foregroundStyle(Palette.secondaryText.color)
                    .padding(.horizontal, Metrics.space4)
                    .accessibilityAddTraits(.isHeader)
                RowCard {
                    ForEach(Array(section.rows.enumerated()), id: \.element.id) { index, row in
                        if index > 0 { EntryDivider() }
                        ClientsRow(onOpen: { onOpen(row.id) }) { ClientLines(row: row) }
                    }
                }
            }
        }
        if model.hasMore {
            WorkingLine("Getting more clients")
                // Asked again after a new reading, which may have been under way when the end came into view.
                .task(id: model.isLoading ? nil : model.rows?.count) { await model.loadMore() }
        }
    }

    @ViewBuilder private var nobody: some View {
        Group {
            if model.shownSearch.isEmpty {
                ContentUnavailableView {
                    Text(isOffice ? "No clients yet" : "No clients for you yet")
                } description: {
                    if !isOffice { Text("A client shows here once you have a visit with their pet.") }
                } actions: {
                    if isOffice {
                        Button("Add a client", action: onNew)
                            .buttonStyle(.primary)
                            .padding(.top, Metrics.space12)
                    }
                }
            } else {
                ContentUnavailableView {
                    Text("No client matches “\(model.shownSearch)”")
                } actions: {
                    if isOffice { ClientsLink("Add a client", action: onNew) }
                }
            }
        }
        .padding(.top, Metrics.space24)
        .transition(.opacity)
    }
}

/// A client as lists show them: the name, the pets and the phone.
struct ClientLines: View {
    let row: ClientRow

    var body: some View {
        ClientsLines(title: row.name, lines: [
            .init(text: ClientWords.petNames(row.pets)),
            row.phone.map { .init(text: DayWords.phone($0), isWhole: true) },
            row.isArchived ? .init(text: String(localized: "Archived")) : nil,
        ])
    }
}

/// A visit opened from a client's or a pet's page.
private struct ClientVisit: View {
    let client: ClientModel
    @State private var visit: VisitModel
    @State private var failure: APIFailure?

    init(client: ClientModel, visitId: String) {
        self.client = client
        _visit = State(initialValue: VisitModel(
            session: client.session,
            salon: client.salon,
            visitId: visitId,
            known: client.visits?.first { $0.id == visitId },
            onChange: { _ in Task { await client.load() } }
        ))
    }

    var body: some View {
        if let zone = client.facts.zone {
            VisitView(model: visit, zone: zone, staff: client.facts.staff)
        } else {
            ClientsPage(title: "") {
                if let failure {
                    ClientsUnread(failure: failure) { await read() }
                } else {
                    WorkingLine("Getting the visit")
                }
            }
            .task { await read() }
        }
    }

    private func read() async {
        failure = nil
        do { try await client.facts.read() } catch { failure = error }
    }
}
