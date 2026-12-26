import Foundation
import OpenAPIRuntime

/// The calendar and booking, through the generated client.
struct LiveBooking: BookingAPI {
    let client: Client

    // MARK: How the salon takes bookings

    func rules(of businessId: String) async throws(APIFailure) -> BookingRules {
        async let business = outcome { () async throws(APIFailure) in try await readBusiness(businessId) }
        async let locations = outcome { () async throws(APIFailure) in try await readLocations(businessId) }
        async let services = outcome { () async throws(APIFailure) in try await readServices(businessId) }
        async let groomers = outcome { () async throws(APIFailure) in try await readGroomers(businessId) }
        let ways = try await business.get()
        return BookingRules(
            offersWindows: ways.offersDropOffWindows,
            offersExactTimes: ways.offersExactTimes,
            locations: try await locations.get(),
            services: try await services.get(),
            groomers: try await groomers.get()
        )
    }

    /// Lets the four questions travel together and still say why one of them failed.
    private func outcome<Value: Sendable>(_ ask: @Sendable () async throws(APIFailure) -> Value) async -> Result<Value, APIFailure> {
        do {
            return .success(try await ask())
        } catch {
            return .failure(error)
        }
    }

    private func readBusiness(_ id: String) async throws(APIFailure) -> Components.Schemas.Business {
        let output = try await APIFailure.guarding { try await client.getBusiness(path: .init(businessId: id)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func readLocations(_ businessId: String) async throws(APIFailure) -> [BookingLocation] {
        let output = try await APIFailure.guarding { try await client.listLocations(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.filter { $0.archivedAt == nil }.map { location in
                BookingLocation(
                    id: location.id,
                    name: location.name,
                    timeZoneId: location.timeZone,
                    holdingPlaces: location.holdingPlaces,
                    dropOffWindows: location.dropOffWindows.map { .init(id: $0.id, opensAt: $0.opensAt, closesAt: $0.closesAt) },
                    hours: location.hours.map { .init(weekday: $0.weekday, opensAt: $0.opensAt, closesAt: $0.closesAt) }
                )
            }
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func readServices(_ businessId: String) async throws(APIFailure) -> [BookableService] {
        let output = try await APIFailure.guarding { try await client.listServices(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.filter { $0.retiredAt == nil }.map { service in
                BookableService(
                    id: service.id,
                    name: TwoNames(en: service.nameEn, es: service.nameEs),
                    isAddOn: service.kind == .addOn,
                    prices: Dictionary(
                        service.prices.map { (HouseholdPet.Size($0.size), PriceRange(fromCents: $0.priceFromCents, toCents: $0.priceToCents)) },
                        uniquingKeysWith: { _, last in last }
                    )
                )
            }
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    private func readGroomers(_ businessId: String) async throws(APIFailure) -> [BookingGroomer] {
        let output = try await APIFailure.guarding { try await client.listMembers(path: .init(businessId: businessId)) }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            // A groomer sees only the names of the others, and never books.
            return body.items.compactMap { item -> BookingGroomer? in
                guard let person = item.value2 ?? item.value1?.value1, person.isGroomer, person.status != .removed else { return nil }
                let full = item.value1?.value2
                return BookingGroomer(
                    id: person.id,
                    name: person.name,
                    serviceIds: full?.serviceIds ?? [],
                    shifts: (full?.shifts ?? []).map {
                        .init(locationId: $0.locationId, weekday: $0.weekday, startsAt: $0.startsAt, endsAt: $0.endsAt)
                    }
                )
            }
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: The calendar

    func visits(from: String, to: String, at locationId: String, of businessId: String) async throws(APIFailure) -> [CalendarVisit] {
        var found: [CalendarVisit] = []
        var cursor: String?
        repeat {
            let page = try await rows(from: from, to: to, at: locationId, of: businessId, after: cursor)
            found += page.items.map { CalendarVisit(serviceDate: $0.serviceDate, visit: DayVisit($0)) }
            cursor = page.nextCursor
        } while cursor != nil
        return found
    }

    private func rows(
        from: String, to: String, at locationId: String, of businessId: String, after cursor: String?
    ) async throws(APIFailure) -> Components.Schemas.AppointmentRowPage {
        let output = try await APIFailure.guarding {
            try await client.listAppointments(
                path: .init(businessId: businessId),
                query: .init(from: from, to: to, locationId: locationId, cursor: cursor, limit: 100)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func places(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayPlaces {
        let output = try await APIFailure.guarding {
            try await client.getDay(path: .init(businessId: businessId, locationId: locationId, serviceDate: serviceDate))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return DayPlaces(holdingPlaces: body.occupancy.holdingPlaces, plannedPlaces: body.occupancy.plannedPeakPlaces)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Who a booking is for

    func households(matching search: String, of businessId: String) async throws(APIFailure) -> HouseholdPage {
        let text = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let output = try await APIFailure.guarding {
            try await client.listCustomers(path: .init(businessId: businessId), query: .init(search: text.isEmpty ? nil : text, limit: 50))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return HouseholdPage(
                households: body.items.filter { $0.archivedAt == nil }.map {
                    Household(id: $0.id, name: $0.name, phone: $0.primaryContact?.phone, pets: $0.pets.map(HouseholdPet.init))
                },
                hasMore: body.nextCursor != nil
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func household(_ customerId: String, of businessId: String) async throws(APIFailure) -> Household {
        let output = try await APIFailure.guarding {
            try await client.getCustomer(path: .init(businessId: businessId, customerId: customerId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            let contacts = body.contacts.filter { $0.archivedAt == nil }
            return Household(
                id: body.id,
                name: body.name,
                phone: (contacts.first(where: \.isPrimary) ?? contacts.first)?.phone,
                pets: body.pets.map(HouseholdPet.init),
                unpaid: body.unpaidVisits?.map(UnpaidVisit.init)
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func petFile(_ petId: String, of businessId: String) async throws(APIFailure) -> PetFile {
        let output = try await APIFailure.guarding {
            try await client.getPet(path: .init(businessId: businessId, petId: petId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            let agreed = body.servicePrices.compactMap { price in price.priceCents.map { (price.serviceId, $0) } }
            return PetFile(
                usualGroomerId: body.pet.preferredGroomerId,
                usualWeeks: body.pet.usualIntervalWeeks,
                agreedCents: Dictionary(agreed, uniquingKeysWith: { _, last in last })
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func lastVisit(_ petId: String, of businessId: String) async throws(APIFailure) -> BookedVisit? {
        let output = try await APIFailure.guarding {
            try await client.getGroomCard(path: .init(businessId: businessId, petId: petId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            guard let latest = body.latestVisit else { return nil }
            return try await booked(latest.value1.appointmentId, of: businessId)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Times

    func suitableDays(_ question: DaysQuestion, of businessId: String) async throws(APIFailure) -> SuitableDays {
        let output = try await APIFailure.guarding {
            try await client.findOpenDays(
                path: .init(businessId: businessId),
                body: .json(.init(
                    locationId: question.locationId,
                    from: question.from,
                    pets: question.pets.map { pet in
                        .init(
                            petId: pet.petId,
                            serviceIds: pet.serviceIds,
                            groomerId: pet.groomerId,
                            near: pet.near.map { .init(time: $0.time, isWindow: $0.isWindow) }
                        )
                    }
                ))
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return SuitableDays(
                from: body.from,
                until: body.until,
                quotes: body.pets.map {
                    .init(petId: $0.petId, price: PriceRange(fromCents: $0.quotedFromCents, toCents: $0.quotedToCents), minutes: $0.totalMinutes)
                },
                days: body.days.map { day in
                    SuitableDay(serviceDate: day.serviceDate, places: day.pets.compactMap { place in
                        place.groomer.map { groomer in
                            SuitableDay.Place(
                                petId: place.petId,
                                groomer: PersonRef(id: groomer.id, name: groomer.name),
                                dropOff: place.windowId.map { .window(id: $0, from: place.dropOffFrom, to: place.dropOffTo) } ?? .exact(place.dropOffFrom)
                            )
                        }
                    })
                }
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func openTimes(_ question: TimesQuestion, of businessId: String) async throws(APIFailure) -> OpenTimes {
        let output = try await APIFailure.guarding {
            try await client.getAvailability(
                path: .init(businessId: businessId),
                query: .init(
                    locationId: question.locationId,
                    serviceDate: question.serviceDate,
                    petId: question.petId,
                    serviceIds: question.serviceIds,
                    batherId: question.batherId,
                    movingAppointmentId: question.movingVisitId
                )
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return OpenTimes(
                price: PriceRange(fromCents: body.quotedFromCents, toCents: body.quotedToCents),
                minutes: body.totalMinutes,
                groomers: body.groomers.compactMap { entry in
                    entry.groomer.map { groomer in
                        GroomerTimes(
                            groomer: PersonRef(id: groomer.id, name: groomer.name),
                            times: entry.windows.map {
                                OpenTime(dropOff: .window(id: $0.windowId, from: $0.dropOffFrom, to: $0.dropOffTo), placesLeft: $0.placesLeft)
                            } + entry.exactTimes.map { OpenTime(dropOff: .exact($0.exactTime), placesLeft: $0.placesLeft) }
                        )
                    }
                }
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    // MARK: Booking and changing

    func book(_ visit: NewVisit, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        let output = try await APIFailure.guarding {
            try await client.createAppointment(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: attempt.key),
                body: .json(.init(
                    id: visit.id,
                    locationId: visit.locationId,
                    petId: visit.petId,
                    serviceIds: visit.serviceIds,
                    groomerId: visit.groomerId,
                    serviceDate: visit.serviceDate,
                    dropOff: visit.dropOff.wire,
                    depositRequiredCents: visit.depositCents,
                    groupId: visit.groupId
                ))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return VisitDetail(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func booked(_ visitId: String, of businessId: String) async throws(APIFailure) -> BookedVisit {
        let output = try await APIFailure.guarding {
            try await client.getAppointment(path: .init(businessId: businessId, appointmentId: visitId))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return BookedVisit(
                detail: VisitDetail(body),
                locationId: body.value1.locationId,
                serviceDate: body.value1.serviceDate,
                petId: body.value1.pet.id
            )
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func change(_ change: BookingChange, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        let key = attempt.key
        // Each change is its own operation with its own answer type, so each is read here and handed on in one shape.
        let answer: ChangeAnswer = try await APIFailure.guarding {
            switch change {
            case .move(let serviceDate, let dropOff, let groomerId):
                switch try await client.rescheduleAppointment(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(serviceDate: serviceDate, dropOff: dropOff.wire, groomerId: groomerId))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .reassign(let groomerId):
                switch try await client.reassignAppointment(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(groomerId: groomerId))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .services(let ids):
                switch try await client.replaceAppointmentServices(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(serviceIds: ids))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .confirm:
                switch try await client.confirmAppointment(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key)
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .cancel(let reason):
                switch try await client.cancelAppointment(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key),
                    body: .json(.init(reason: reason))
                ) {
                case .ok(let ok): return .visit(try? ok.body.json)
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .noShow:
                switch try await client.markNoShow(
                    path: .init(businessId: businessId, appointmentId: visitId),
                    headers: .init(idempotencyKey: key)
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
}

/// What a change's answer comes down to, whichever change it was.
private enum ChangeAnswer: Sendable {
    case visit(Components.Schemas.Appointment?)
    case signedOut
    case notFound
    case refused(Components.Schemas.Problem?, Int)
    case unknown(Int)
}

private extension DropOff {
    var wire: Components.Schemas.DropOffChoice {
        switch self {
        case .window(let id, _, _): .DropOffWindowChoice(.init(windowId: id))
        case .exact(let at): .DropOffExactTime(.init(exactTime: at))
        }
    }
}

private extension HouseholdPet {
    init(_ pet: Components.Schemas.PetSummary) {
        self.init(id: pet.id, name: pet.name, size: Size(pet.size), isActive: pet.status == .active)
    }
}
