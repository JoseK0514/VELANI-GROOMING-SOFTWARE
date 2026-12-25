import Foundation
import Testing
@testable import VelaniGroom

/// Checks that the server's answers about a day become what Today shows.
/// The answers are written the way the server writes them: a field with
/// nothing in it is present and null.
@Suite("Salon calls")
struct LiveSalonTests {
    private static let row = #"""
    {"id":"a-1","version":4,"status":"in_progress","statusSince":"2026-12-24T13:40:00.000Z","locationId":"l-1","serviceDate":"2026-12-24",
     "dropOffFrom":"2026-12-24T13:00:00.000Z","dropOffTo":"2026-12-24T13:30:00.000Z","expectedPickupAt":"2026-12-24T17:00:00.000Z",
     "pet":{"id":"p-1","name":"Max","species":"dog","size":"large","alerts":[
        {"code":"bites","detail":"Muerde al cortar uñas","detailLanguage":"es","detailTranslation":"Bites during nail trims"},
        {"code":"senior","detail":null,"detailLanguage":null,"detailTranslation":null}]},
     "customer":{"id":"c-1","name":"Ana Rivera"},
     "groomer":{"id":"m-1","name":"Kiara Vega"},"bather":null,
     "serviceNames":[{"nameEn":"Full groom","nameEs":"Grooming completo"}],
     "quotedFromCents":4500,"quotedToCents":6000,"confirmed":true,"priceAccepted":true,"dueCents":5500,
     "nextActions":["mark_ready"]}
    """#

    private static let day = #"""
    {"locationId":"l-1","serviceDate":"2026-12-24","appointments":[\#(row)],
     "occupancy":{"holdingPlaces":8,"plannedPeakPlaces":6,"occupiedPlaces":5},
     "groomers":[{"groomer":{"id":"m-1","name":"Kiara Vega"},"bookedPlaces":4,"maxPetsPerDay":null,"inCarePlaces":2,"maxPetsAtOnce":3}],
     "attention":[
       {"kind":"unconfirmed_appointment","appointmentId":"a-1","messageId":null,"changeId":null},
       {"kind":"flagged_change","appointmentId":null,"messageId":null,"changeId":"ch-1"},
       {"kind":"pet_on_site_after_closing","appointmentId":"a-1","messageId":null,"changeId":null},
       {"kind":"failed_message","appointmentId":"a-1","messageId":null,"changeId":null}]}
    """#

    private static let appointment: String = {
        let extra = #"""
        "groupId":null,"depositRequiredCents":0,
        "contacts":[{"id":"k-1","name":"Ana Rivera","phone":"+17875550123","email":null,"channel":null,"language":"es",
                     "isPrimary":true,"mayPickUp":true,"isEmergency":false,"archivedAt":null,"version":1}],
        "services":[{"serviceId":"s-1","nameEn":"Full groom","nameEs":"Grooming completo","bathMinutes":30,"finishMinutes":60,
                     "quotedFromCents":4500,"quotedToCents":6000}],
        "confirmation":{"confirmedAt":"2026-12-23T15:00:00.000Z","confirmedBy":"customer"},
        "outcome":null,"outcomeReason":null,"cancellationReason":null,"release":null,
        "events":[
          {"id":"e-1","fromStatus":null,"toStatus":"scheduled","actorId":"m-2","occurredAt":"2026-12-20T14:00:00.000Z",
           "recordedAt":"2026-12-20T14:00:00.000Z","exceptionReason":null,"correctionReason":null},
          {"id":"e-2","fromStatus":"scheduled","toStatus":"checked_in","actorId":"m-1","occurredAt":"2026-12-24T13:05:00.000Z",
           "recordedAt":"2026-12-24T13:05:10.000Z","exceptionReason":null,"correctionReason":null}],
        "messages":[],
        "priceAcceptances":[{"id":"x-1","appointmentId":"a-1","quotedFromCents":4500,"quotedToCents":6000,"subtotalCents":5500,
           "discountCents":0,"totalCents":5500,"acceptedByContactId":"k-1","acceptedByName":"Ana Rivera","method":"in_person",
           "acceptedAt":"2026-12-24T13:06:00.000Z","recordedBy":"m-1","recordedAt":"2026-12-24T13:06:00.000Z","lines":[]}],
        "signatures":[],"notes":[],"photos":[],"payments":[],
        "balance":{"chargeCents":5500,"paidCents":0,"tipCents":0,"refundedCents":0,"dueCents":5500,"paymentStatus":"unpaid"},
        "requirements":{"priceAccepted":true,
          "missingAgreements":[{"agreementId":"g-1","nameEn":"Grooming agreement","nameEs":"Acuerdo de grooming"}],
          "missingDocuments":["vaccination_record"]}
        """#
        return String(row.dropLast(1)) + "," + extra + "}"
    }()

    private func salon(_ answer: StubTransport.Answer) -> (LiveSalon, StubTransport) {
        let transport = StubTransport(answer)
        return (LiveSalon(client: Backend.client(token: { "token-123" }, transport: transport)), transport)
    }

    private func failure(_ run: () async throws -> Void) async -> APIFailure? {
        do {
            try await run()
            return nil
        } catch {
            return error as? APIFailure
        }
    }

    @Test("A day is read in full, including the fields that hold nothing")
    func day() async throws {
        let (salon, transport) = salon(.json(200, Self.day))
        let day = try await salon.day("2026-12-24", at: "l-1", of: "b-1")

        #expect(day.serviceDate == "2026-12-24")
        #expect(day.occupancy == Occupancy(holdingPlaces: 8, occupiedPlaces: 5))
        #expect(day.attention.map(\.kind) == [.notConfirmed, .changeToReview, .stillHereAfterClosing, .messageNotSent])
        #expect(day.attention[1].visitId == nil)

        let visit = try #require(day.visits.first)
        #expect(visit.status == .inProgress)
        #expect(visit.statusSince.timeIntervalSince(visit.dropOffFrom) == 2400)
        #expect(visit.petName == "Max")
        #expect(visit.customerName == "Ana Rivera")
        #expect(visit.groomer == PersonRef(id: "m-1", name: "Kiara Vega"))
        #expect(visit.bather == nil)
        #expect(visit.services == [TwoNames(en: "Full groom", es: "Grooming completo")])
        #expect(visit.alerts.map(\.code) == [.bites, .senior])
        #expect(visit.alerts[0].translation == "Bites during nail trims")
        #expect(visit.alerts[0].detailLanguage == .es)
        #expect(visit.alerts[1].detail == nil)
        #expect(visit.dueCents == 5500)
        #expect(visit.dropOffTo.timeIntervalSince(visit.dropOffFrom) == 1800)

        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/businesses/b-1/locations/l-1/days/2026-12-24")
        #expect(sent.request.headerFields[.authorization] == "Bearer token-123")
    }

    @Test("A bather, when there is one, is read")
    func bather() async throws {
        let withBather = Self.day.replacingOccurrences(of: #""bather":null"#, with: #""bather":{"id":"m-3","name":"Andrés Colón"}"#)
        let (salon, _) = salon(.json(200, withBather))
        let day = try await salon.day("2026-12-24", at: "l-1", of: "b-1")
        #expect(day.visits.first?.bather == PersonRef(id: "m-3", name: "Andrés Colón"))
    }

    @Test("One visit is read with its contacts, history, accepted price and what is missing")
    func visit() async throws {
        let (salon, transport) = salon(.json(200, Self.appointment))
        let detail = try await salon.visit("a-1", of: "b-1")

        #expect(detail.visit.petName == "Max")
        #expect(detail.contacts == [VisitContact(id: "k-1", name: "Ana Rivera", phone: "+17875550123", isPrimary: true, mayPickUp: true)])
        #expect(detail.events.map(\.status) == [.scheduled, .checkedIn])
        #expect(detail.events.map(\.from) == [nil, .scheduled])
        #expect(detail.events[1].actorId == "m-1")
        #expect(detail.acceptedTotalCents == 5500)
        #expect(detail.missingAgreements == [TwoNames(en: "Grooming agreement", es: "Acuerdo de grooming")])
        #expect(detail.missingDocuments == [.vaccinationRecord])

        let sent = try #require(await transport.sent.last)
        #expect(sent.request.path == "/api/v1/businesses/b-1/appointments/a-1")
    }

    @Test("Locations in use are listed, archived ones are left out")
    func locations() async throws {
        let body = #"""
        {"items":[
          {"id":"l-1","name":"Salón Patitas","timeZone":"America/Puerto_Rico","holdingPlaces":8,"address":null,"phone":null,
           "archivedAt":null,"version":1,"dropOffWindows":[{"id":"w-1","opensAt":"08:00","closesAt":"10:00"}],
           "hours":[{"weekday":4,"opensAt":"08:00","closesAt":"17:00"}]},
          {"id":"l-0","name":"Local viejo","timeZone":"America/Puerto_Rico","holdingPlaces":4,"address":null,"phone":null,
           "archivedAt":"2026-01-10T12:00:00.000Z","version":3,"dropOffWindows":[],"hours":[]}]}
        """#
        let (salon, _) = salon(.json(200, body))
        let found = try await salon.locations(of: "b-1")
        #expect(found == [SalonLocation(id: "l-1", name: "Salón Patitas", timeZoneId: "America/Puerto_Rico")])
    }

    @Test("Staff are read from the short form a groomer receives, without people who left")
    func staff() async throws {
        let body = #"""
        {"items":[
          {"id":"m-1","name":"Kiara Vega","status":"active","isOwner":false,"isFrontDesk":true,"isGroomer":true},
          {"id":"m-2","name":"Sonia Rosario","status":"active","isOwner":true,"isFrontDesk":false,"isGroomer":false},
          {"id":"m-4","name":"Luis Ortiz","status":"removed","isOwner":false,"isFrontDesk":false,"isGroomer":true},
          {"id":"m-5","name":"","status":"invited","isOwner":false,"isFrontDesk":false,"isGroomer":true}]}
        """#
        let (salon, _) = salon(.json(200, body))
        let staff = try await salon.staff(of: "b-1")
        #expect(staff == [
            StaffMember(id: "m-1", name: "Kiara Vega", isGroomer: true),
            StaffMember(id: "m-2", name: "Sonia Rosario", isGroomer: false),
        ])
    }

    @Test("A refusal becomes the reason the person sees", arguments: [
        (401, "unauthorized", APIFailure.signedOut),
        (404, "not_found", APIFailure.notFound),
        (403, "forbidden", APIFailure.unexpected(status: 403)),
    ])
    func refusals(status: Int, code: String, expected: APIFailure) async {
        let (salon, _) = salon(.problem(status, code))
        #expect(await failure { _ = try await salon.day("2026-12-24", at: "l-1", of: "b-1") } == expected)
        #expect(await failure { _ = try await salon.visit("a-1", of: "b-1") } == expected)
    }

    @Test("No connection is reported as no connection")
    func offline() async {
        let (salon, _) = salon(.error(URLError(.notConnectedToInternet)))
        #expect(await failure { _ = try await salon.day("2026-12-24", at: "l-1", of: "b-1") } == .offline)
    }
}
