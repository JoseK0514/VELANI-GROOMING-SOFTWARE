#if DEBUG
import SwiftUI

/// Pictures of the steps that were not applied, at the made-up salon. The
/// front desk's scenes list them.
@MainActor
enum ReviewScenes {
    static let all: [String: () -> AnyView] = [
        "deskReview": { review() },
        "deskReviewChange": { review(start: .init(opens: nala.id)) },
        "deskReviewPickup": {
            review(start: .init(opens: bella.id, note: "Bella se fue a las 10:38. La entrega ya está en su visita."))
        },
        "deskReviewDone": { review(start: .init(opens: nala.id, isDone: true)) },
        "deskReviewFails": {
            review(start: .init(opens: nala.id, note: "Nala sí vino. Se agendó otra vez."), trouble: .offline)
        },
        "deskReviewVisit": { review(start: .init(visitId: cancelledNala.visit.id)) },
        "deskReviewMany": { review(many) },
        "deskReviewEmpty": { review([]) },
        "deskReviewWaiting": { review { $0.hold() } },
        "deskReviewOffline": { review { $0.fail(.waiting, with: .offline) } },
        "deskReviewOnToday": {
            var day = SampleDay.emptyDay
            day.attention = changes.map { _ in AttentionItem(kind: .changeToReview, visitId: nil) }
            return AnyView(DebugScene.tabs(salon: SampleDay.salon(day: day)))
        },
        "deskMore": { more() },
        "deskMoreUnread": { more { $0.fail(.waiting, with: .offline) } },
    ]

    private static func more(_ prepare: (ScriptedReview) -> Void = { _ in }) -> AnyView {
        let api = ScriptedReview(changes)
        prepare(api)
        return AnyView(DebugScene.tabs(
            as: DebugScene.ownerSalon,
            salon: SampleDay.salon(),
            desk: Desk(setup: ScriptedSetup(SampleSetup.working), review: api),
            start: .more
        ))
    }

    private static func review(
        _ changes: [FlaggedChange] = ReviewScenes.changes,
        start: ReviewView.Start = .init(),
        trouble: APIFailure? = nil,
        prepare: (ScriptedReview) -> Void = { _ in }
    ) -> AnyView {
        let api = ScriptedReview(changes)
        prepare(api)
        let salon = SampleDay.salon()
        salon.set(cancelledNala)
        salon.set(missedKira)
        let session = DebugScene.session(DebugScene.person(salons: [DebugScene.ownerSalon]), salon: salon, desk: Desk(review: api))
        return AnyView(NavigationStack {
            ReviewView(model: ReviewModel(session: session, salon: DebugScene.ownerSalon, trouble: trouble), start: start)
        })
    }

    // MARK: Steps that arrived too late, and the visits they were for

    private static let changes = [
        bella,
        nala,
        FlaggedChange(
            id: "scene-change-kira",
            memberId: SampleDay.kiara.id,
            step: .acceptPrice,
            visitId: missedKira.visit.id,
            at: SampleDay.at(12, 40, daysAgo: 1),
            receivedAt: SampleDay.at(12, 41, daysAgo: 1),
            written: WrittenStep(totalCents: 5500, acceptedBy: "Ángel Torres")
        ),
        FlaggedChange(
            id: "scene-change-gone",
            memberId: "scene-gone",
            step: .startGrooming,
            visitId: "scene-late-missing",
            at: SampleDay.at(9, 15, daysAgo: 3),
            receivedAt: SampleDay.at(9, 15, daysAgo: 3)
        ),
    ]

    private static let bella = FlaggedChange(
        id: "scene-change-bella",
        memberId: SampleDay.andres.id,
        step: .completePickup,
        visitId: SampleDay.bella.id,
        at: SampleDay.at(10, 38),
        receivedAt: SampleDay.at(10, 38),
        written: WrittenStep(pickedUpBy: "Marta Morales", authorizedBy: "Pedro Morales")
    )

    private static let nala = FlaggedChange(
        id: "scene-change-nala",
        memberId: SampleDay.kiara.id,
        step: .checkIn,
        visitId: cancelledNala.visit.id,
        at: SampleDay.at(9, 40),
        receivedAt: SampleDay.at(10, 25)
    )

    private static let many = (0..<24).map { index in
        let change = changes[index % 3]
        return FlaggedChange(
            id: "scene-many-\(index)",
            memberId: change.memberId,
            step: change.step,
            visitId: change.visitId,
            at: SampleDay.at(16, 30 - index, daysAgo: 1 + index / 12),
            receivedAt: SampleDay.at(16, 40, daysAgo: 1 + index / 12),
            written: change.written
        )
    }

    private static let cancelledNala = late("Nala", "Luis Ortiz", .cancelled, at: SampleDay.at(9, 30), by: SampleDay.sonia)
    private static let missedKira = late("Kira", "Ángel Torres", .noShow, at: SampleDay.at(12, 15, daysAgo: 1), by: SampleDay.andres)

    private static func late(_ pet: String, _ client: String, _ status: VisitStatus, at moment: Date, by member: StaffMember) -> VisitDetail {
        var detail = SampleDay.cocoInFull
        let coco = detail.visit
        let id = "scene-late-\(pet.lowercased())"
        detail.visit = DayVisit(
            id: id,
            status: status,
            statusSince: moment,
            dropOffFrom: coco.dropOffFrom,
            dropOffTo: coco.dropOffTo,
            expectedPickupAt: coco.expectedPickupAt,
            petId: "\(id)-pet",
            petName: pet,
            petSize: coco.petSize,
            customerId: "\(id)-client",
            customerName: client,
            groomer: coco.groomer,
            services: coco.services,
            quotedFromCents: coco.quotedFromCents,
            quotedToCents: coco.quotedToCents,
            isConfirmed: true,
            isPriceAccepted: false,
            dueCents: 0
        )
        detail.contacts = [VisitContact(id: "\(id)-contact", name: client, phone: "(787) 555-0136", isPrimary: true, mayPickUp: true)]
        detail.events = [
            VisitEvent(id: "\(id)-booked", status: .scheduled, from: nil, at: SampleDay.at(15, 5, daysAgo: 4), actorId: SampleDay.andres.id),
            VisitEvent(id: "\(id)-ended", status: status, from: .scheduled, at: moment, actorId: member.id),
        ]
        return detail
    }
}
#endif
