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
                .filter { $0.status == .active }
                .map { StaffMember(id: $0.id, name: $0.name, isGroomer: $0.isGroomer) }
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
                AttentionItem(kind: AttentionItem.Kind($0.kind), visitId: $0.appointmentId)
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
            petName: row.pet.name,
            alerts: row.pet.alerts.map {
                PetAlert(
                    code: PetAlert.Code($0.code),
                    detail: $0.detail,
                    detailLanguage: $0.detailLanguage.map(AppLanguage.init),
                    translation: $0.detailTranslation
                )
            },
            customerName: row.customer.name,
            groomer: row.groomer.map { PersonRef(id: $0.id, name: $0.name) },
            bather: row.bather.map { PersonRef(id: $0.id, name: $0.name) },
            services: row.serviceNames.map { TwoNames(en: $0.nameEn, es: $0.nameEs) },
            quotedFromCents: row.quotedFromCents,
            quotedToCents: row.quotedToCents,
            isConfirmed: row.confirmed,
            isPriceAccepted: row.priceAccepted,
            dueCents: row.dueCents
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
                    correctionReason: $0.correctionReason
                )
            },
            acceptedTotalCents: more.priceAcceptances.last?.totalCents,
            missingAgreements: more.requirements.missingAgreements.map { TwoNames(en: $0.nameEn, es: $0.nameEs) },
            missingDocuments: more.requirements.missingDocuments.map(DocumentKind.init),
            cancellationReason: more.cancellationReason
        )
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

extension AttentionItem.Kind {
    init(_ wire: Components.Schemas.AttentionKind) {
        switch wire {
        case .unconfirmedAppointment: self = .notConfirmed
        case .failedMessage: self = .messageNotSent
        case .flaggedChange: self = .changeToReview
        case .petOnSiteAfterClosing: self = .stillHereAfterClosing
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
