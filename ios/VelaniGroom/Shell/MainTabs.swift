import SwiftUI

/// The four places of the app. Today is the first one built.
struct MainTabs: View {
    enum Place: Hashable {
        case today, calendar, clients, more
    }

    let session: Session
    let salon: Membership

    @State private var place: Place
    @State private var today: TodayModel

    /// - Parameters:
    ///   - today: A prepared model, for a debug scene. The app makes its own.
    init(session: Session, salon: Membership, start: Place = .today, today: TodayModel? = nil) {
        self.session = session
        self.salon = salon
        _place = State(initialValue: start)
        _today = State(initialValue: today ?? TodayModel(session: session, salon: salon))
    }

    var body: some View {
        TabView(selection: $place) {
            Tab("Today", systemImage: "list.bullet", value: Place.today) {
                TodayView(session: session, model: today, onClients: { place = .clients })
            }
            Tab("Calendar", systemImage: "calendar", value: Place.calendar) {
                CalendarView(session: session, salon: salon) { [today] visit in today.took(visit) }
            }
            Tab("Clients", systemImage: "dog", value: Place.clients) {
                ClientsView(session: session, salon: salon)
            }
            Tab("More", systemImage: "ellipsis", value: Place.more) {
                MoreView(session: session, salon: salon)
            }
        }
    }
}
