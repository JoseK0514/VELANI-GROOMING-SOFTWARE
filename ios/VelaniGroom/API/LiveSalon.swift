import Foundation
import OpenAPIRuntime

/// The salon's day, read from the server through the generated client.
struct LiveSalon: SalonAPI {
    let client: Client

    func locations(of businessId: String) async throws(APIFailure) -> [SalonLocation] {
        let output = try await APIFailure.guarding {
            try await client.listLocations(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.filter { $0.archivedAt == nil }.map {
                SalonLocation(id: $0.id, name: $0.name, timeZoneId: $0.timeZone)
            }
        case .unauthorized: throw .signedOut
        case .forbidden: throw .unexpected(status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func staff(of businessId: String) async throws(APIFailure) -> [StaffMember] {
        let output = try await APIFailure.guarding {
            try await client.listMembers(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            // An owner receives each member in full, everyone else a summary. Both carry these fields.
            return body.items.compactMap { $0.value2 ?? $0.value1?.value1 }
                // Someone invited who has not signed in yet already takes pets, and tips.
                .filter { $0.status != .removed }
                .map { StaffMember(id: $0.id, name: $0.name, isGroomer: $0.isGroomer, isOwner: $0.isOwner) }
        case .unauthorized: throw .signedOut
        case .forbidden: throw .unexpected(status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func day(_ serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> SalonDay {
        let output = try await APIFailure.guarding {
            try await client.getDay(path: .init(businessId: businessId, locationId: locationId, serviceDate: serviceDate))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return SalonDay(body)
        case .unauthorized: throw .signedOut
        case .forbidden: throw .unexpected(status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func visit(_ id: String, of businessId: String) async throws(APIFailure) -> VisitDetail {
        let output = try await APIFailure.guarding {
            try await client.getAppointment(path: .init(businessId: businessId, appointmentId: id))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return VisitDetail(body)
        case .unauthorized: throw .signedOut
        case .forbidden: throw .unexpected(status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }
}

extension LiveSalon {
    func surcharges(of businessId: String) async throws(APIFailure) -> [Surcharge] {
        let output = try await APIFailure.guarding {
            try await client.listSurcharges(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.filter { $0.retiredAt == nil }.map {
                Surcharge(id: $0.id, name: TwoNames(en: $0.nameEn, es: $0.nameEs), amountCents: $0.amountCents)
            }
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func apply(_ change: VisitChange, to visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        let path = (businessId: businessId, appointmentId: visitId)
        let key = attempt.key
        let at = attempt.at
        // Each step is its own operation with its own answer type, so each is read here and handed on in one shape.
        let answer: StepAnswer = try await APIFailure.guarding {
            switch change {
            case .checkIn:
                switch try await client.checkIn(
                    path: .init(businessId: path.businessId, appointmentId: path.appointmentId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(occurredAt: at))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .undoCheckIn(let reason):
                switch try await client.undoCheckIn(
                    path: .init(businessId: path.businessId, appointmentId: path.appointmentId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(occurredAt: at, reason: reason))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .start(let exceptionReason):
                switch try await client.startGrooming(
                    path: .init(businessId: path.businessId, appointmentId: path.appointmentId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(occurredAt: at, exceptionReason: exceptionReason))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .markReady(let outcome, let reason):
                // The phone never asks for the ready message: nothing sends messages yet.
                switch try await client.markReady(
                    path: .init(businessId: path.businessId, appointmentId: path.appointmentId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(occurredAt: at, outcome: outcome.wire, outcomeReason: reason, notifyCustomer: false))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .returnToGrooming(let reason):
                // The phone never asks for a message here either.
                switch try await client.returnToGrooming(
                    path: .init(businessId: path.businessId, appointmentId: path.appointmentId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(occurredAt: at, reason: reason, notifyCustomer: false))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            }
        }
        switch answer {
        case .visit(let body):
            guard let body else { throw .unexpected(status: 200) }
            return VisitDetail(body)
        case .signedOut: throw .signedOut
        case .notFound: throw .notFound
        case .refused(let problem, let status): throw APIFailure(problem, status: status)
        case .unknown(let status): throw .unexpected(status: status)
        }
    }

    func accept(_ price: AcceptedPrice, for visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int {
        let lines = price.lines.map { line -> Components.Schemas.NewPriceLine in
            switch line {
            case .service(let id, let cents): .init(kind: .service, serviceId: id, amountCents: cents)
            case .surcharge(let id, let cents, let reason): .init(kind: .surcharge, surchargeId: id, amountCents: cents, reason: reason)
            case .discount(let cents, let reason): .init(kind: .discount, amountCents: cents, reason: reason)
            }
        }
        let output = try await APIFailure.guarding {
            try await client.acceptPrice(
                path: .init(businessId: businessId, appointmentId: visitId),
                headers: .init(idempotencyKey: attempt.key),
                // The try's key also names the acceptance, so the same try can never record two.
                body: .json(.init(
                    id: attempt.key,
                    lines: lines,
                    acceptedByContactId: price.contactId,
                    acceptedByName: price.acceptedBy,
                    method: price.method.wire,
                    acceptedAt: attempt.at
                ))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return body.totalCents
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }
}

/// What a step's answer comes down to, whichever step it was.
private enum StepAnswer: Sendable {
    case visit(Components.Schemas.Appointment?)
    case signedOut
    case notFound
    case refused(Components.Schemas.Problem?, Int)
    case unknown(Int)
}

extension StatusConflict {
    /// Read from the facts the server sends with a refused step.
    init?(_ problem: Components.Schemas.Problem?) {
        guard let facts = problem?.data?.additionalProperties,
              let status = (facts["currentStatus"]?.value as? String).flatMap(Components.Schemas.AppointmentStatus.init(rawValue:))
        else { return nil }
        let by = facts["changedBy"]?.value as? [String: (any Sendable)?]
        let moment = facts["changedAt"]?.value as? String
        self.init(
            status: VisitStatus(status),
            byName: by?["name"].flatMap { $0 as? String },
            at: moment.flatMap { try? Date($0, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)) }
        )
    }
}

extension ServiceOutcome {
    var wire: Components.Schemas.ServiceOutcome {
        switch self {
        case .complete: .complete
        case .partial: .partial
        case .notPerformed: .notPerformed
        }
    }
}

extension AcceptanceMethod {
    init(_ wire: Components.Schemas.AcceptanceMethod) {
        switch wire {
        case .inPerson: self = .inPerson
        case .phone: self = .phone
        case .message: self = .message
        }
    }

    var wire: Components.Schemas.AcceptanceMethod {
        switch self {
        case .inPerson: .inPerson
        case .phone: .phone
        case .message: .message
        }
    }
}

extension VisitStep {
    init(_ wire: Components.Schemas.NextAction) {
        switch wire {
        case .checkIn: self = .checkIn
        case .acceptPrice: self = .acceptPrice
        case .start: self = .start
        case .markReady: self = .markReady
        case .pickUp: self = .pickUp
        case .cancel: self = .cancel
        case .markNoShow: self = .markNoShow
        case .reschedule: self = .reschedule
        case .changeServices: self = .changeServices
        case .returnToGrooming: self = .returnToGrooming
        case .lowerPrice: self = .lowerPrice
        }
    }
}

extension APIFailure {
    /// Runs one call and turns anything it throws into the reason the person sees.
    static func guarding<Output: Sendable>(
        _ call: @Sendable () async throws -> Output
    ) async throws(APIFailure) -> Output {
        do {
            return try await call()
        } catch {
            throw APIFailure(thrown: error)
        }
    }
}

extension SalonDay {
    init(_ day: Components.Schemas.Day) {
        self.init(
            serviceDate: day.serviceDate,
            visits: day.appointments.map(DayVisit.init),
            occupancy: Occupancy(
                holdingPlaces: day.occupancy.holdingPlaces,
                occupiedPlaces: day.occupancy.occupiedPlaces
            ),
            attention: day.attention.map {
                AttentionItem(kind: AttentionItem.Kind($0.kind), visitId: $0.appointmentId, visit: $0.appointment.map(DayVisit.init))
            }
        )
    }
}

extension DayVisit {
    init(_ row: Components.Schemas.AppointmentRow) {
        self.init(
            id: row.id,
            status: VisitStatus(row.status),
            statusSince: row.statusSince,
            dropOffFrom: row.dropOffFrom,
            dropOffTo: row.dropOffTo,
            expectedPickupAt: row.expectedPickupAt,
            petId: row.pet.id,
            petName: row.pet.name,
            petSize: PetSize(row.pet.size),
            breed: row.pet.breed,
            photoId: row.pet.photoId,
            alerts: row.pet.alerts.map {
                PetAlert(
                    code: PetAlert.Code($0.code),
                    detail: $0.detail,
                    detailLanguage: $0.detailLanguage.map(AppLanguage.init),
                    translation: $0.detailTranslation
                )
            },
            customerId: row.customer.id,
            customerName: row.customer.name,
            groomer: row.groomer.map { PersonRef(id: $0.id, name: $0.name) },
            bather: row.bather.map { PersonRef(id: $0.id, name: $0.name) },
            services: row.serviceNames.map { TwoNames(en: $0.nameEn, es: $0.nameEs) },
            quotedFromCents: row.quotedFromCents,
            quotedToCents: row.quotedToCents,
            isConfirmed: row.confirmed,
            isPriceAccepted: row.priceAccepted,
            dueCents: row.dueCents,
            steps: Set(row.nextActions.map(VisitStep.init))
        )
    }
}

extension VisitDetail {
    init(_ appointment: Components.Schemas.Appointment) {
        let more = appointment.value2
        self.init(
            visit: DayVisit(appointment.value1),
            contacts: more.contacts.map {
                VisitContact(id: $0.id, name: $0.name, phone: $0.phone, isPrimary: $0.isPrimary, mayPickUp: $0.mayPickUp)
            },
            events: more.events.map {
                VisitEvent(
                    id: $0.id,
                    status: VisitStatus($0.toStatus),
                    from: $0.fromStatus.map(VisitStatus.init),
                    at: $0.occurredAt,
                    actorId: $0.actorId,
                    correctionReason: $0.correctionReason,
                    recordedAt: $0.recordedAt
                )
            },
            acceptedTotalCents: more.priceAcceptances.last?.totalCents,
            acceptedLines: (more.priceAcceptances.last?.lines ?? []).compactMap { AcceptedPrice.Line($0) },
            acceptance: more.priceAcceptances.last.map {
                Acceptance(id: $0.id, by: $0.acceptedByName, method: AcceptanceMethod($0.method), at: $0.acceptedAt)
            },
            groomPreference: more.groomPreference.map {
                GroomPreference(text: $0.text, language: AppLanguage($0.language), translation: $0.translation, writtenAt: $0.writtenAt)
            },
            missingAgreements: more.requirements.missingAgreements.map { TwoNames(en: $0.nameEn, es: $0.nameEs) },
            missingDocuments: more.requirements.missingDocuments.map(DocumentKind.init),
            cancellationReason: more.cancellationReason,
            services: more.services.map {
                BookedService(
                    id: $0.serviceId,
                    name: TwoNames(en: $0.nameEn, es: $0.nameEs),
                    fromCents: $0.quotedFromCents,
                    toCents: $0.quotedToCents,
                    isAddOn: $0.kind == .addOn
                )
            },
            money: VisitMoney(more.payments, balance: more.balance, release: more.release)
        )
    }
}

extension AcceptedPrice.Line {
    /// Nil for an adjustment, which the app does not offer.
    init?(_ line: Components.Schemas.PriceLine) {
        switch line.kind {
        case .service:
            guard let id = line.serviceId else { return nil }
            self = .service(id: id, cents: line.amountCents)
        case .surcharge:
            guard let id = line.surchargeId else { return nil }
            self = .surcharge(id: id, cents: line.amountCents, reason: line.reason ?? line.labelEn)
        case .discount:
            self = .discount(cents: line.amountCents, reason: line.reason ?? line.labelEn)
        case .adjustment:
            return nil
        }
    }
}

extension VisitStatus {
    init(_ wire: Components.Schemas.AppointmentStatus) {
        switch wire {
        case .scheduled: self = .scheduled
        case .checkedIn: self = .checkedIn
        case .inProgress: self = .inProgress
        case .ready: self = .ready
        case .completed: self = .completed
        case .cancelled: self = .cancelled
        case .noShow: self = .noShow
        }
    }
}

extension PetSize {
    init(_ wire: Components.Schemas.PetSize) {
        switch wire {
        case .small: self = .small
        case .medium: self = .medium
        case .large: self = .large
        case .extraLarge: self = .extraLarge
        }
    }
}

extension AttentionItem.Kind {
    init(_ wire: Components.Schemas.AttentionKind) {
        switch wire {
        case .unconfirmedAppointment: self = .notConfirmed
        case .failedMessage: self = .messageNotSent
        case .flaggedChange: self = .changeToReview
        case .petOnSiteAfterClosing: self = .stillHereAfterClosing
        case .groomerLeft: self = .groomerLeft
        }
    }
}

extension PetAlert.Code {
    init(_ wire: Components.Schemas.AlertCode) {
        switch wire {
        case .bites: self = .bites
        case .nervous: self = .nervous
        case .aggressiveWithDogs: self = .aggressiveWithDogs
        case .escapeRisk: self = .escapeRisk
        case .sensitiveHandling: self = .sensitiveHandling
        case .senior: self = .senior
        case .heartCondition: self = .heartCondition
        case .seizures: self = .seizures
        case .allergies: self = .allergies
        case .skinCondition: self = .skinCondition
        case .jointPain: self = .jointPain
        case .other: self = .other
        }
    }
}

extension DocumentKind {
    init(_ wire: Components.Schemas.DocumentKind) {
        switch wire {
        case .vaccinationRecord: self = .vaccinationRecord
        case .other: self = .other
        }
    }
}
