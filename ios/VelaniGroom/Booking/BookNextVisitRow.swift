import SwiftUI

/// Books the next visit of a pet whose visit is completed. That visit is only
/// read: it stays as it is, whether something gets booked or not. Shows
/// nothing for a visit in any other state, or to a groomer.
///
///     BookNextVisitRow(session: session, salon: salon, zone: zone, visit: visit)
struct BookNextVisitRow: View {
    let session: Session
    let salon: Membership
    let zone: TimeZone
    let visit: DayVisit
    /// Runs each time the server has saved a visit, once for every pet.
    var onSaved: (DayVisit) -> Void = { _ in }

    @State private var isOpen = false
    @State private var saved: [DayVisit] = []
    /// Shown once the booking closes. The page under it stays still until then.
    @State private var booked: [DayVisit] = []

    var body: some View {
        if visit.status == .completed, salon.isOffice {
            VStack(alignment: .leading, spacing: Metrics.space16) {
                ForEach(booked) { one in
                    DoneNote(notice: Notice(head: String(localized: "\(one.petName) booked"), detail: BookingWords.whenAndWho(one, in: zone)))
                        .padding(.horizontal, Metrics.space4)
                        .transition(.arriving)
                }
                ActionRows(rows: [ActionRow(id: "again", title: "Book next visit") { isOpen = true }])
            }
            .motion(Motion.noticeIn, value: booked.map(\.id))
            .sheet(isPresented: $isOpen, onDismiss: closed) {
                NewBookingView(
                    session: session,
                    salon: salon,
                    start: .init(customerId: visit.customerId, petId: visit.petId, again: .init(visitId: visit.id))
                ) { one in
                    saved.append(one)
                    onSaved(one)
                }
            }
        }
    }

    private func closed() {
        if !saved.isEmpty { booked = saved }
        saved = []
    }
}
