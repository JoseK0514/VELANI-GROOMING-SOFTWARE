import SwiftUI

/// The page a tap on a client, a pet or one of their visits opens, in whichever tab it was tapped.
struct ClientsDestination: View {
    let shelf: ClientsShelf
    let route: ClientsRoute
    /// What a debug scene opens with.
    var start: ClientsStart?
    let open: (ClientsRoute) -> Void

    var body: some View {
        switch route {
        case .client(let id):
            ClientPage(
                model: shelf.client(id),
                known: shelf.list.rows?.first { $0.id == id },
                opening: start?.clientSheet,
                done: start?.done,
                open: open
            )
        case .pet(let clientId, let id):
            PetPage(
                model: shelf.pet(id, of: clientId),
                opening: start?.petSheet,
                done: start?.done,
                onVisit: { open(.visit(client: clientId, visit: $0)) }
            )
        case .visit(let clientId, let id):
            ClientVisit(client: shelf.client(clientId), visitId: id, open: open)
        }
    }
}

/// The same pages where the stack has no list of routes: each page opens the next one itself.
struct ClientsTrail: View {
    let shelf: ClientsShelf
    let route: ClientsRoute
    @State private var next: ClientsRoute?

    var body: some View {
        ClientsDestination(shelf: shelf, route: route) { next = $0 }
            .navigationDestination(item: $next) { AnyView(ClientsTrail(shelf: shelf, route: $0)) }
    }
}

/// A visit opened from a client's or a pet's page.
private struct ClientVisit: View {
    let client: ClientModel
    let open: (ClientsRoute) -> Void
    @State private var visit: VisitModel
    @State private var failure: APIFailure?

    init(client: ClientModel, visitId: String, open: @escaping (ClientsRoute) -> Void) {
        self.client = client
        self.open = open
        _visit = State(initialValue: VisitModel(
            session: client.session,
            salon: client.salon,
            visitId: visitId,
            known: client.visits?.first { $0.id == visitId },
            onChange: { _ in client.tookVisit() }
        ))
    }

    var body: some View {
        if let zone = client.facts.zone {
            VisitView(model: visit, zone: zone, staff: client.facts.staff, onOpen: open)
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
