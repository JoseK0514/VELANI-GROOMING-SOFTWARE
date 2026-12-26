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
     "pet":{"id":"p-1","name":"Max","species":"dog","size":"large","breed":"Beagle","photoId":"f-1","alerts":[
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
        "services":[{"serviceId":"s-1","kind":"main","nameEn":"Full groom","nameEs":"Grooming completo","bathMinutes":30,"finishMinutes":60,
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
           "acceptedAt":"2026-12-24T13:06:00.000Z","recordedBy":"m-1","recordedAt":"2026-12-24T13:06:00.000Z","lines":[
             {"id":"n-1","kind":"service","serviceId":"s-1","surchargeId":null,"labelEn":"Full groom","labelEs":"Grooming completo",
              "amountCents":4000,"reason":null,"approvedBy":null,"position":0},
             {"id":"n-2","kind":"surcharge","serviceId":null,"surchargeId":"x-1","labelEn":"Matting","labelEs":"Nudos",
              "amountCents":2000,"reason":"Nudos","approvedBy":null,"position":1},
             {"id":"n-3","kind":"discount","serviceId":null,"surchargeId":null,"labelEn":"Discount","labelEs":"Descuento",
              "amountCents":-500,"reason":"Cumpleaños","approvedBy":"m-1","position":2}]}],
        "groomPreference":{"text":"Solo tijera","language":"es","translation":"Scissors only","writtenAt":"2026-11-02T15:00:00.000Z"},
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
        #expect(visit.breed == "Beagle")
        #expect(visit.photoId == "f-1")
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

    @Test("A pet with no breed or photo written down has neither, also when the server does not say")
    func bare() async throws {
        let bare = Self.day.replacingOccurrences(of: #""breed":"Beagle","photoId":"f-1","#, with: "")
        let (salon, _) = salon(.json(200, bare))
        let visit = try #require(try await salon.day("2026-12-24", at: "l-1", of: "b-1").visits.first)
        #expect(visit.breed == nil)
        #expect(visit.photoId == nil)
        #expect(visit.kindName == "Large")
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
        let accepted = try #require(detail.acceptance)
        #expect([accepted.id, accepted.by] == ["x-1", "Ana Rivera"])
        #expect(accepted.method == .inPerson)
        #expect(accepted.at.timeIntervalSince(detail.events[1].at) == 60)
        #expect(detail.groomPreference?.text == "Solo tijera")
        #expect(detail.groomPreference?.language == .es)
        #expect(detail.groomPreference?.translation == "Scissors only")
        #expect(detail.acceptedLines == [.service(id: "s-1", cents: 4000), .surcharge(id: "x-1", cents: 2000, reason: "Nudos"), .discount(cents: -500, reason: "Cumpleaños")])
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

    @Test("Staff are read from the short form a groomer receives, with who has not signed in yet and without who left")
    func staff() async throws {
        let body = #"""
        {"items":[
          {"id":"m-1","name":"Kiara Vega","status":"active","isOwner":false,"isFrontDesk":true,"isGroomer":true},
          {"id":"m-2","name":"Sonia Rosario","status":"active","isOwner":true,"isFrontDesk":false,"isGroomer":false},
          {"id":"m-4","name":"Luis Ortiz","status":"removed","isOwner":false,"isFrontDesk":false,"isGroomer":true},
          {"id":"m-5","name":"Marta Cruz","status":"invited","isOwner":false,"isFrontDesk":false,"isGroomer":true}]}
        """#
        let (salon, _) = salon(.json(200, body))
        let staff = try await salon.staff(of: "b-1")
        #expect(staff == [
            StaffMember(id: "m-1", name: "Kiara Vega", isGroomer: true),
            StaffMember(id: "m-2", name: "Sonia Rosario", isGroomer: false, isOwner: true),
            StaffMember(id: "m-5", name: "Marta Cruz", isGroomer: true),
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

    // MARK: Steps of a visit

    private static let attempt = Attempt(key: "0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11", at: Date(timeIntervalSince1970: 1_798_117_500))

    @Test("Each step goes to its own address with the try's key and the time the person did it")
    func steps() async throws {
        let cases: [(VisitChange, String, [String: String])] = [
            (.checkIn, "check-in", [:]),
            (.undoCheckIn(reason: "Mascota equivocada"), "check-in/undo", ["reason": "Mascota equivocada"]),
            (.start(exceptionReason: nil), "start", [:]),
            (.start(exceptionReason: "Trae el certificado mañana"), "start", ["exceptionReason": "Trae el certificado mañana"]),
            (.markReady(outcome: .partial, reason: "Se puso nerviosa"), "ready", ["outcome": "partial", "outcomeReason": "Se puso nerviosa"]),
        ]
        for (change, address, fields) in cases {
            let (salon, transport) = salon(.json(200, Self.appointment))
            let detail = try await salon.apply(change, to: "a-1", of: "b-1", attempt: Self.attempt)
            #expect(detail.visit.id == "a-1")

            let sent = await transport.sent.last
            #expect(sent?.request.method == .post)
            #expect(sent?.request.path == "/api/v1/businesses/b-1/appointments/a-1/\(address)")
            #expect(sent?.request.headerFields[.init("Idempotency-Key")!] == Self.attempt.key)
            let body = try #require(sent?.json)
            #expect(body["occurredAt"] as? String == "2026-12-24T13:05:00.000Z")
            for (name, value) in fields { #expect(body[name] as? String == value) }
            #expect(body.count == fields.count + (address == "ready" ? 2 : 1))
        }
    }

    @Test("Marking ready never asks the server to message the client")
    func readyDoesNotNotify() async throws {
        let (salon, transport) = salon(.json(200, Self.appointment))
        _ = try await salon.apply(.markReady(outcome: .complete, reason: nil), to: "a-1", of: "b-1", attempt: Self.attempt)
        let body = try #require(await transport.sent.last?.json)
        #expect(body["notifyCustomer"] as? Bool == false)
        #expect(body["outcome"] as? String == "complete")
        #expect(body["outcomeReason"] == nil)
    }

    @Test("A visit comes back with the steps the server allows and what was booked")
    func stepsAndServices() async throws {
        let (salon, _) = salon(.json(200, Self.appointment))
        let detail = try await salon.visit("a-1", of: "b-1")
        #expect(detail.visit.steps == [.markReady])
        #expect(detail.services == [
            BookedService(id: "s-1", name: TwoNames(en: "Full groom", es: "Grooming completo"), fromCents: 4500, toCents: 6000),
        ])
    }

    @Test("An accepted price is sent line by line, and its total comes back")
    func acceptPrice() async throws {
        let answer = #"""
        {"id":"0b7f6c1e-2d4a-4a57-9f0e-6f0f3a2f1c11","appointmentId":"a-1","quotedFromCents":4500,"quotedToCents":6000,
         "subtotalCents":6500,"discountCents":0,"totalCents":6500,"acceptedByContactId":"k-1","acceptedByName":"Ana Rivera",
         "method":"phone","acceptedAt":"2026-12-24T13:05:00.000Z","recordedBy":"m-1","recordedAt":"2026-12-24T13:05:02.000Z",
         "lines":[]}
        """#
        let (salon, transport) = salon(.json(201, answer))
        let price = AcceptedPrice(
            lines: [.service(id: "s-1", cents: 5000), .surcharge(id: "x-1", cents: 1500, reason: "Nudos"), .discount(cents: -650, reason: "Décima visita")],
            contactId: "k-1",
            acceptedBy: "Ana Rivera",
            method: .phone
        )
        #expect(try await salon.accept(price, for: "a-1", of: "b-1", attempt: Self.attempt) == 6500)

        let sent = await transport.sent.last
        #expect(sent?.request.path == "/api/v1/businesses/b-1/appointments/a-1/price-acceptances")
        #expect(sent?.request.headerFields[.init("Idempotency-Key")!] == Self.attempt.key)
        let body = try #require(sent?.json)
        // The try's key names the acceptance, so one try can never record two.
        #expect(body["id"] as? String == Self.attempt.key)
        #expect(body["acceptedByContactId"] as? String == "k-1")
        #expect(body["acceptedByName"] as? String == "Ana Rivera")
        #expect(body["method"] as? String == "phone")
        #expect(body["acceptedAt"] as? String == "2026-12-24T13:05:00.000Z")
        let lines = try #require(body["lines"] as? [[String: Any]])
        #expect(lines.count == 3)
        #expect(lines[0]["kind"] as? String == "service")
        #expect(lines[0]["serviceId"] as? String == "s-1")
        #expect(lines[0]["amountCents"] as? Int == 5000)
        #expect(lines[0]["reason"] == nil)
        #expect(lines[1]["kind"] as? String == "surcharge")
        #expect(lines[1]["surchargeId"] as? String == "x-1")
        #expect(lines[1]["amountCents"] as? Int == 1500)
        #expect(lines[1]["reason"] as? String == "Nudos")
        #expect(lines[2]["kind"] as? String == "discount")
        #expect(lines[2]["amountCents"] as? Int == -650)
        #expect(lines[2]["reason"] as? String == "Décima visita")
    }

    @Test("The extra charges in use are listed, retired ones are left out")
    func surcharges() async throws {
        let body = #"""
        {"items":[
          {"id":"x-1","nameEn":"Matting","nameEs":"Nudos","amountCents":1500,"retiredAt":null,"version":1},
          {"id":"x-0","nameEn":"Old fee","nameEs":"Cargo viejo","amountCents":500,"retiredAt":"2026-03-01T12:00:00.000Z","version":2}]}
        """#
        let (salon, transport) = salon(.json(200, body))
        #expect(try await salon.surcharges(of: "b-1") == [
            Surcharge(id: "x-1", name: TwoNames(en: "Matting", es: "Nudos"), amountCents: 1500),
        ])
        #expect(await transport.sent.last?.request.path == "/api/v1/businesses/b-1/surcharges")
    }

    @Test("A step someone else took first comes back with who and when")
    func movedFirst() async {
        let refusal = #"""
        {"code":"invalid_transition","status":409,"data":{"currentStatus":"checked_in",
         "changedBy":{"id":"m-2","name":"Sonia Rosario"},"changedAt":"2026-12-24T13:04:10.000Z","flagged":false}}
        """#
        let (salon, _) = salon(.json(409, refusal, type: "application/problem+json"))
        let expected = APIFailure.moved(StatusConflict(
            status: .checkedIn,
            byName: "Sonia Rosario",
            at: Date(timeIntervalSince1970: 1_798_117_450)
        ))
        #expect(await failure { _ = try await salon.apply(.checkIn, to: "a-1", of: "b-1", attempt: Self.attempt) } == expected)
    }

    @Test("A refusal without who or when is still a visit that moved")
    func movedWithoutFacts() async {
        let nobody = #"{"code":"correction_not_allowed","status":409,"data":{"currentStatus":"in_progress","changedBy":null,"changedAt":null,"flagged":false}}"#
        let (salon, _) = salon(.json(409, nobody, type: "application/problem+json"))
        #expect(await failure { _ = try await salon.apply(.undoCheckIn(reason: "x"), to: "a-1", of: "b-1", attempt: Self.attempt) }
            == .moved(StatusConflict(status: .inProgress, byName: nil, at: nil)))

        let (bare, _) = self.salon(.problem(409, "invalid_transition"))
        #expect(await failure { _ = try await bare.apply(.checkIn, to: "a-1", of: "b-1", attempt: Self.attempt) } == .conflict)
    }

    @Test("A refused step becomes the reason the person sees", arguments: [
        (409, "price_not_accepted", APIFailure.refused(.priceNotAccepted)),
        (409, "agreement_missing", APIFailure.refused(.agreementMissing)),
        (409, "document_missing", APIFailure.refused(.documentMissing)),
        (403, "owner_approval_required", APIFailure.refused(.ownerNeeded)),
        (403, "forbidden", APIFailure.refused(.notAllowed)),
        (403, "subscription_suspended", APIFailure.refused(.salonSuspended)),
        (409, "not_today", APIFailure.refused(.notToday)),
        (409, "idempotency_key_reused", APIFailure.conflict),
        (401, "unauthorized", APIFailure.signedOut),
        (404, "not_found", APIFailure.notFound),
        (422, "validation_failed", APIFailure.invalid(fields: [])),
    ])
    func stepRefusals(status: Int, code: String, expected: APIFailure) async {
        let (salon, _) = salon(.problem(status, code))
        #expect(await failure { _ = try await salon.apply(.start(exceptionReason: nil), to: "a-1", of: "b-1", attempt: Self.attempt) } == expected)
        let price = AcceptedPrice(lines: [.service(id: "s-1", cents: 5000)], contactId: nil, acceptedBy: "Ana Rivera", method: .inPerson)
        #expect(await failure { _ = try await salon.accept(price, for: "a-1", of: "b-1", attempt: Self.attempt) } == expected)
    }

    @Test("A step sent with no connection is reported as no connection")
    func stepOffline() async {
        let (salon, _) = salon(.error(URLError(.notConnectedToInternet)))
        #expect(await failure { _ = try await salon.apply(.checkIn, to: "a-1", of: "b-1", attempt: Self.attempt) } == .offline)
    }

    @Test("A step whose connection was lost on the way may have arrived, so it is not reported as never sent")
    func stepLostOnTheWay() async {
        let (salon, _) = salon(.error(URLError(.networkConnectionLost)))
        #expect(await failure { _ = try await salon.apply(.checkIn, to: "a-1", of: "b-1", attempt: Self.attempt) } == .noAnswer)
    }

    @Test("No connection is reported as no connection")
    func offline() async {
        let (salon, _) = salon(.error(URLError(.notConnectedToInternet)))
        #expect(await failure { _ = try await salon.day("2026-12-24", at: "l-1", of: "b-1") } == .offline)
    }
}
