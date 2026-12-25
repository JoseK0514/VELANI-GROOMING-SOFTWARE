import Foundation
import OpenAPIRuntime

/// The salon's settings, services and staff, through the generated client.
struct LiveSetup: SetupAPI {
    let client: Client

    func book(of businessId: String, today: @escaping @Sendable (TimeZone) -> String) async throws(APIFailure) -> SetupBook {
        do {
            async let salon = salon(of: businessId)
            async let services = services(of: businessId)
            async let charges = charges(of: businessId)
            async let agreements = agreements(of: businessId)
            async let members = members(of: businessId)
            let locations = try await locations(of: businessId)
            let from = today(locations.first?.timeZone ?? .gmt)
            async let timeOff = timeOff(of: businessId, from: from, to: yearAfter(from))
            return try await SetupBook(
                salon: salon,
                locations: locations,
                services: services,
                charges: charges,
                agreements: agreements,
                members: members,
                timeOff: timeOff
            )
        } catch {
            throw (error as? APIFailure) ?? APIFailure(thrown: error)
        }
    }

    func apply(_ change: SetupChange, of businessId: String, attempt: Attempt) async throws(APIFailure) -> Int? {
        let answer = try await APIFailure.guarding {
            try await ExplicitNulls.$now.withValue(.init(change.emptied)) {
                try await send(change, of: businessId, key: attempt.key)
            }
        }
        switch answer {
        case .done(let version): return version
        case .signedOut: throw .signedOut
        case .notFound: throw .notFound
        case .refused(let problem, let status): throw APIFailure(problem, status: status)
        case .unknown(let status): throw .unexpected(status: status)
        }
    }

    func remove(_ memberId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> ComingVisits? {
        let output = try await APIFailure.guarding {
            try await client.removeMember(
                path: .init(businessId: businessId, memberId: memberId),
                headers: .init(idempotencyKey: attempt.key)
            )
        }
        switch output {
        case .ok: return nil
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal):
            let problem = try? refusal.body.applicationProblemJson
            if let visits = ComingVisits(problem) { return visits }
            throw APIFailure(problem, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Reading

    private func salon(of businessId: String) async throws(APIFailure) -> SalonSettings {
        let output = try await APIFailure.guarding {
            try await client.getBusiness(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return SalonSettings(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func locations(of businessId: String) async throws(APIFailure) -> [SetupLocation] {
        let output = try await APIFailure.guarding {
            try await client.listLocations(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(SetupLocation.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func services(of businessId: String) async throws(APIFailure) -> [SalonService] {
        let output = try await APIFailure.guarding {
            try await client.listServices(path: .init(businessId: businessId), query: .init(includeRetired: true))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(SalonService.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func charges(of businessId: String) async throws(APIFailure) -> [ExtraCharge] {
        let output = try await APIFailure.guarding {
            try await client.listSurcharges(path: .init(businessId: businessId), query: .init(includeRetired: true))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(ExtraCharge.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func agreements(of businessId: String) async throws(APIFailure) -> [SalonAgreement] {
        let output = try await APIFailure.guarding {
            try await client.listAgreements(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(SalonAgreement.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func members(of businessId: String) async throws(APIFailure) -> [TeamMember] {
        let output = try await APIFailure.guarding {
            try await client.listMembers(path: .init(businessId: businessId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            // A groomer receives only a name for everyone else.
            return body.items.compactMap { $0.value1.map(TeamMember.init) }
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func timeOff(of businessId: String, from: String, to: String) async throws(APIFailure) -> [TimeOff] {
        let output = try await APIFailure.guarding {
            try await client.listTimeOff(path: .init(businessId: businessId), query: .init(from: from, to: to))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(TimeOff.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Changing

    /// What an answer comes down to, whichever change it was.
    private enum Answer: Sendable {
        /// With the version it left behind, when a later change to the same thing needs it.
        case done(Int?)
        case signedOut
        case notFound
        case refused(Components.Schemas.Problem?, Int)
        case unknown(Int)
    }

    /// Each change is its own operation with its own answer type, so each is read here and handed on in one shape.
    private func send(_ change: SetupChange, of businessId: String, key: String) async throws -> Answer {
        switch change {
        case .salon(let salon):
            switch try await client.updateBusiness(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: salon.version,
                    name: salon.name,
                    language: salon.language == .es ? .es : .en,
                    offersDropOffWindows: salon.offersWindows,
                    offersExactTimes: salon.offersExactTimes,
                    largeDogsCountDouble: salon.largeDogsCountDouble,
                    commissionAfterDiscounts: salon.commissionAfterDiscounts,
                    requiresVaccinationRecord: salon.requiresVaccinationRecord,
                    noShowLimit: salon.noShowLimit
                ))
            ) {
            case .ok: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .location(let location):
            switch try await client.updateLocation(
                path: .init(businessId: businessId, locationId: location.id),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: location.version,
                    name: location.name,
                    timeZone: location.timeZoneId,
                    holdingPlaces: location.places,
                    address: location.address,
                    phone: location.phone,
                    archived: location.isArchived
                ))
            ) {
            case .ok: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .hours(let locationId, let version, let hours):
            switch try await client.replaceLocationHours(
                path: .init(businessId: businessId, locationId: locationId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(version: version, hours: hours.map {
                    .init(weekday: $0.weekday, opensAt: $0.opensAt, closesAt: $0.closesAt)
                }))
            ) {
            case .ok(let yes): return .done(try? yes.body.json.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .windows(let locationId, let version, let windows):
            switch try await client.replaceDropOffWindows(
                path: .init(businessId: businessId, locationId: locationId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(version: version, windows: windows.map {
                    .init(id: $0.id, opensAt: $0.opensAt, closesAt: $0.closesAt)
                }))
            ) {
            case .ok(let yes): return .done(try? yes.body.json.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .newService(let service):
            switch try await client.createService(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    id: service.id,
                    nameEn: service.name.en,
                    nameEs: service.name.es,
                    kind: service.kind.wire,
                    bathMinutes: service.bathMinutes,
                    finishMinutes: service.finishMinutes,
                    prices: service.prices.map(\.wire)
                ))
            ) {
            case .created: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .service(let service):
            switch try await client.updateService(
                path: .init(businessId: businessId, serviceId: service.id),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: service.version,
                    nameEn: service.name.en,
                    nameEs: service.name.es,
                    kind: service.kind.wire,
                    bathMinutes: service.bathMinutes,
                    finishMinutes: service.finishMinutes,
                    prices: service.prices.map(\.wire),
                    retired: service.isRetired
                ))
            ) {
            case .ok: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .newCharge(let charge):
            switch try await client.createSurcharge(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(id: charge.id, nameEn: charge.name.en, nameEs: charge.name.es, amountCents: charge.amountCents))
            ) {
            case .created: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .charge(let charge):
            switch try await client.updateSurcharge(
                path: .init(businessId: businessId, surchargeId: charge.id),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: charge.version,
                    nameEn: charge.name.en,
                    nameEs: charge.name.es,
                    amountCents: charge.amountCents,
                    retired: charge.isRetired
                ))
            ) {
            case .ok: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .newAgreement(let agreement):
            switch try await client.createAgreement(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    id: agreement.id,
                    kind: agreement.kind.wire,
                    nameEn: agreement.name.en,
                    nameEs: agreement.name.es,
                    required: agreement.isRequired,
                    firstVersion: .init(id: agreement.textId, textEn: agreement.text.en, textEs: agreement.text.es)
                ))
            ) {
            case .created: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .agreement(let agreement):
            switch try await client.updateAgreement(
                path: .init(businessId: businessId, agreementId: agreement.id),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: agreement.version,
                    nameEn: agreement.name.en,
                    nameEs: agreement.name.es,
                    required: agreement.isRequired,
                    retired: agreement.isRetired
                ))
            ) {
            case .ok: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .agreementText(let agreementId, let textId, let text):
            switch try await client.publishAgreementVersion(
                path: .init(businessId: businessId, agreementId: agreementId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(id: textId, textEn: text.en, textEs: text.es))
            ) {
            case .created: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .invite(let member):
            switch try await client.inviteMember(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    id: member.id,
                    email: member.email,
                    name: member.name,
                    isOwner: member.roles.owner,
                    isFrontDesk: member.roles.frontDesk,
                    isGroomer: member.roles.groomer,
                    maxPetsPerDay: member.maxPetsPerDay,
                    maxPetsAtOnce: member.maxPetsAtOnce,
                    commissionBps: member.commissionBps
                ))
            ) {
            case .created(let yes): return .done(try? yes.body.json.value2.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .invitation(let memberId):
            switch try await client.sendInvitation(
                path: .init(businessId: businessId, memberId: memberId),
                headers: .init(idempotencyKey: key)
            ) {
            case .ok(let yes): return .done(try? yes.body.json.value2.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .tooManyRequests(let no): return .refused(try? no.body.applicationProblemJson, 429)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .member(let member):
            switch try await client.updateMember(
                path: .init(businessId: businessId, memberId: member.id),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    version: member.version,
                    name: member.name,
                    isOwner: member.roles.owner,
                    isFrontDesk: member.roles.frontDesk,
                    isGroomer: member.roles.groomer,
                    maxPetsPerDay: member.maxPetsPerDay,
                    maxPetsAtOnce: member.maxPetsAtOnce,
                    commissionBps: member.commissionBps
                ))
            ) {
            case .ok(let yes): return .done(try? yes.body.json.value2.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .shifts(let memberId, let version, let shifts):
            switch try await client.replaceMemberShifts(
                path: .init(businessId: businessId, memberId: memberId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(version: version, shifts: shifts.map {
                    .init(id: $0.id, locationId: $0.locationId, weekday: $0.weekday, startsAt: $0.startsAt, endsAt: $0.endsAt)
                }))
            ) {
            case .ok(let yes): return .done(try? yes.body.json.value2.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .performs(let memberId, let version, let serviceIds):
            switch try await client.replaceMemberServices(
                path: .init(businessId: businessId, memberId: memberId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(version: version, serviceIds: serviceIds))
            ) {
            case .ok(let yes): return .done(try? yes.body.json.value2.version)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .timeOff(let timeOff):
            switch try await client.createTimeOff(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: key),
                body: .json(.init(
                    id: timeOff.id,
                    memberId: timeOff.memberId,
                    firstDay: timeOff.firstDay,
                    lastDay: timeOff.lastDay,
                    note: timeOff.note
                ))
            ) {
            case .created: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        case .endTimeOff(let id):
            switch try await client.deleteTimeOff(
                path: .init(businessId: businessId, timeOffId: id),
                headers: .init(idempotencyKey: key)
            ) {
            case .noContent: return .done(nil)
            case .unauthorized: return .signedOut
            case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
            case .notFound: return .notFound
            case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
            case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
            case .undocumented(let status, _): return .unknown(status)
            }
        }
    }
}

private extension SetupChange {
    /// The fields this change empties.
    var emptied: [String] {
        switch self {
        case .salon(let salon):
            salon.noShowLimit == nil ? ["noShowLimit"] : []
        case .location(let location):
            (location.address == nil ? ["address"] : []) + (location.phone == nil ? ["phone"] : [])
        case .member(let member):
            (member.maxPetsPerDay == nil ? ["maxPetsPerDay"] : [])
                + (member.maxPetsAtOnce == nil ? ["maxPetsAtOnce"] : [])
                + (member.commissionBps == nil ? ["commissionBps"] : [])
        default:
            []
        }
    }
}

// MARK: The server's words and the app's

private extension ComingVisits {
    /// Read from the facts the server sends when it keeps a person on the team.
    init?(_ problem: Components.Schemas.Problem?) {
        guard let facts = problem?.data?.additionalProperties,
              let count = facts["openAppointments"]?.value as? Int,
              let nextDay = facts["nextServiceDate"]?.value as? String
        else { return nil }
        self.init(count: count, nextDay: nextDay)
    }
}

private extension SalonSettings {
    init(_ wire: Components.Schemas.Business) {
        self.init(
            name: wire.name,
            language: AppLanguage(wire.language),
            offersWindows: wire.offersDropOffWindows,
            offersExactTimes: wire.offersExactTimes,
            largeDogsCountDouble: wire.largeDogsCountDouble,
            commissionAfterDiscounts: wire.commissionAfterDiscounts,
            requiresVaccinationRecord: wire.requiresVaccinationRecord,
            noShowLimit: wire.noShowLimit,
            version: wire.version
        )
    }
}

private extension SetupLocation {
    init(_ wire: Components.Schemas.Location) {
        self.init(
            id: wire.id,
            name: wire.name,
            timeZoneId: wire.timeZone,
            places: wire.holdingPlaces,
            address: wire.address,
            phone: wire.phone,
            isArchived: wire.archivedAt != nil,
            version: wire.version,
            hours: wire.hours.map { DayHours(weekday: $0.weekday, opensAt: $0.opensAt, closesAt: $0.closesAt) },
            windows: wire.dropOffWindows.map { DropOffWindow(id: $0.id, opensAt: $0.opensAt, closesAt: $0.closesAt) }
        )
    }
}

private extension SalonService {
    init(_ wire: Components.Schemas.Service) {
        self.init(
            id: wire.id,
            name: TwoNames(en: wire.nameEn, es: wire.nameEs),
            kind: ServiceKind(wire.kind),
            bathMinutes: wire.bathMinutes,
            finishMinutes: wire.finishMinutes,
            prices: wire.prices.map { SizePrice(size: PetSize($0.size), fromCents: $0.priceFromCents, toCents: $0.priceToCents) },
            isRetired: wire.retiredAt != nil,
            version: wire.version
        )
    }
}

private extension ExtraCharge {
    init(_ wire: Components.Schemas.Surcharge) {
        self.init(
            id: wire.id,
            name: TwoNames(en: wire.nameEn, es: wire.nameEs),
            amountCents: wire.amountCents,
            isRetired: wire.retiredAt != nil,
            version: wire.version
        )
    }
}

private extension SalonAgreement {
    init(_ wire: Components.Schemas.Agreement) {
        self.init(
            id: wire.id,
            kind: AgreementKind(wire.kind),
            name: TwoNames(en: wire.nameEn, es: wire.nameEs),
            isRequired: wire.required,
            isRetired: wire.retiredAt != nil,
            version: wire.version,
            textId: wire.currentVersion.id,
            number: wire.currentVersion.number,
            text: TwoNames(en: wire.currentVersion.textEn, es: wire.currentVersion.textEs)
        )
    }
}

private extension TeamMember {
    init(_ wire: Components.Schemas.Member) {
        let person = wire.value1
        let more = wire.value2
        self.init(
            id: person.id,
            name: person.name,
            email: more.email,
            status: MemberStatus(person.status),
            invitationSentAt: more.invitationSentAt,
            roles: Roles(owner: person.isOwner, frontDesk: person.isFrontDesk, groomer: person.isGroomer),
            maxPetsPerDay: more.maxPetsPerDay,
            maxPetsAtOnce: more.maxPetsAtOnce,
            commissionBps: more.commissionBps,
            version: more.version,
            shifts: more.shifts.map {
                Shift(id: $0.id, locationId: $0.locationId, weekday: $0.weekday, startsAt: $0.startsAt, endsAt: $0.endsAt)
            },
            serviceIds: more.serviceIds
        )
    }
}

private extension TimeOff {
    init(_ wire: Components.Schemas.TimeOff) {
        self.init(id: wire.id, memberId: wire.memberId, firstDay: wire.firstDay, lastDay: wire.lastDay, note: wire.note)
    }
}

private extension MemberStatus {
    init(_ wire: Components.Schemas.MembershipStatus) {
        switch wire {
        case .invited: self = .invited
        case .active: self = .active
        case .removed: self = .removed
        }
    }
}

private extension SizePrice {
    var wire: Components.Schemas.ServicePrice {
        .init(size: size.wire, priceFromCents: fromCents, priceToCents: toCents)
    }
}

private extension PetSize {
    init(_ wire: Components.Schemas.PetSize) {
        switch wire {
        case .small: self = .small
        case .medium: self = .medium
        case .large: self = .large
        case .extraLarge: self = .extraLarge
        }
    }

    var wire: Components.Schemas.PetSize {
        switch self {
        case .small: .small
        case .medium: .medium
        case .large: .large
        case .extraLarge: .extraLarge
        }
    }
}

private extension ServiceKind {
    init(_ wire: Components.Schemas.ServiceKind) {
        switch wire {
        case .main: self = .main
        case .addOn: self = .addOn
        }
    }

    var wire: Components.Schemas.ServiceKind {
        switch self {
        case .main: .main
        case .addOn: .addOn
        }
    }
}

private extension AgreementKind {
    init(_ wire: Components.Schemas.AgreementKind) {
        switch wire {
        case .mattedPetRelease: self = .mattedPetRelease
        case .emergencyVetAuthorization: self = .emergencyVetAuthorization
        case .photoConsent: self = .photoConsent
        case .cancellationPolicy: self = .cancellationPolicy
        case .other: self = .other
        }
    }

    var wire: Components.Schemas.AgreementKind {
        switch self {
        case .mattedPetRelease: .mattedPetRelease
        case .emergencyVetAuthorization: .emergencyVetAuthorization
        case .photoConsent: .photoConsent
        case .cancellationPolicy: .cancellationPolicy
        case .other: .other
        }
    }
}
