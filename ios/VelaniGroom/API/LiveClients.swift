import Foundation
import HTTPTypes
import OpenAPIRuntime

/// Clients, their pets and their files, through the generated client.
struct LiveClients: ClientsAPI {
    let client: Client

    func clients(matching search: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<ClientRow> {
        let output = try await APIFailure.guarding {
            try await client.listCustomers(
                path: .init(businessId: businessId),
                query: .init(search: search.isEmpty ? nil : search, cursor: cursor)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ListPage(items: body.items.map(ClientRow.init), next: body.nextCursor)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func client(_ id: String, of businessId: String) async throws(APIFailure) -> ClientDetail {
        let output = try await APIFailure.guarding {
            try await client.getCustomer(
                path: .init(businessId: businessId, customerId: id)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ClientDetail(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func agreements(of businessId: String) async throws(APIFailure) -> [AgreementToSign] {
        let output = try await APIFailure.guarding {
            try await client.listAgreements(
                path: .init(businessId: businessId)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.filter { $0.retiredAt == nil }.map(AgreementToSign.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func services(of businessId: String) async throws(APIFailure) -> [PricedService] {
        let output = try await APIFailure.guarding {
            try await client.listServices(
                path: .init(businessId: businessId)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.items.map(PricedService.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func pet(_ id: String, of businessId: String) async throws(APIFailure) -> PetDetail {
        let output = try await APIFailure.guarding {
            try await client.getPet(
                path: .init(businessId: businessId, petId: id)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return PetDetail(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func groomCard(_ petId: String, of businessId: String) async throws(APIFailure) -> GroomCard {
        let output = try await APIFailure.guarding {
            try await client.getGroomCard(
                path: .init(businessId: businessId, petId: petId)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return GroomCard(latest: body.latestVisit.map { PastVisit($0.value1) }, earlier: body.earlierVisits.map(PastVisit.init))
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func notes(_ petId: String, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<PetNote> {
        let output = try await APIFailure.guarding {
            try await client.listPetNotes(
                path: .init(businessId: businessId, petId: petId),
                query: .init(cursor: cursor, limit: 20)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ListPage(items: body.items.map(PetNote.init), next: body.nextCursor)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func visitPhotos(_ visitId: String, of businessId: String) async throws(APIFailure) -> [PetPhoto] {
        let output = try await APIFailure.guarding {
            try await client.getAppointment(
                path: .init(businessId: businessId, appointmentId: visitId)
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return body.value2.photos.map(PetPhoto.init)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func visits(_ of: VisitsOf, after cursor: String?, of businessId: String) async throws(APIFailure) -> ListPage<DayVisit> {
        let query: Operations.ListAppointments.Input.Query = switch of {
        case .client(let id): .init(customerId: id, cursor: cursor, limit: 100)
        case .pet(let id): .init(petId: id, cursor: cursor, limit: 100)
        }
        let output = try await APIFailure.guarding {
            try await client.listAppointments(path: .init(businessId: businessId), query: query)
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return ListPage(items: body.items.map(DayVisit.init), next: body.nextCursor)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func fileAddress(_ file: FileRef, of businessId: String) async throws(APIFailure) -> URL {
        let text: String?
        switch file {
        case .document(let id):
            let output = try await APIFailure.guarding {
                try await client.getDocumentUrl(path: .init(businessId: businessId, documentId: id))
            }
            switch output {
            case .ok(let answer): text = try? answer.body.json.url
            case .unauthorized: throw .signedOut
            case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
            case .notFound: throw .notFound
            case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
            case .undocumented(let status, _): throw .unexpected(status: status)
            }
        case .photo(let id):
            let output = try await APIFailure.guarding {
                try await client.getPhotoUrl(path: .init(businessId: businessId, photoId: id))
            }
            switch output {
            case .ok(let answer): text = try? answer.body.json.url
            case .unauthorized: throw .signedOut
            case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
            case .notFound: throw .notFound
            case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
            case .undocumented(let status, _): throw .unexpected(status: status)
            }
        }
        guard let url = text.flatMap(URL.init(string:)) else { throw .unexpected(status: 200) }
        return url
    }

    func createClient(_ new: NewClient, of businessId: String, attempt: Attempt) async throws(APIFailure) -> CreatedClient {
        let output = try await APIFailure.guarding {
            try await client.createCustomer(
                path: .init(businessId: businessId),
                headers: .init(idempotencyKey: attempt.key),
                body: .json(.init(
                    id: new.id,
                    name: new.name,
                    contacts: [.init(
                        id: new.contact.id,
                        name: new.name,
                        phone: new.contact.phone,
                        channel: new.contact.channel?.wire,
                        language: new.contact.language.wire,
                        mayPickUp: true,
                        isEmergency: false
                    )],
                    pets: [.init(new.pet)]
                ))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return CreatedClient(client: ClientDetail(body.customer), duplicates: body.possibleDuplicates.map(ClientRow.init))
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func addPet(_ pet: NewPet, to clientId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> PetRow {
        let output = try await APIFailure.guarding {
            try await client.createPet(
                path: .init(businessId: businessId, customerId: clientId),
                headers: .init(idempotencyKey: attempt.key),
                body: .json(.init(pet))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            let made = PetFacts(body)
            return PetRow(id: made.id, name: made.name, species: made.species, size: made.size, status: made.status)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func openUpload(_ id: String, for purpose: FilePurpose, type: FileType, size: Int, of businessId: String) async throws(APIFailure) -> UploadTicket {
        let output = try await APIFailure.guarding {
            try await client.createUpload(
                path: .init(businessId: businessId),
                // The upload's own id already names it. Each ask is new, because an old answer holds an address that may have expired.
                headers: .init(idempotencyKey: UUID().uuidString.lowercased()),
                body: .json(.init(id: id, purpose: purpose.wire, contentType: type.wire, byteSize: size))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json, let url = URL(string: body.uploadUrl) else { throw .unexpected(status: 201) }
            return UploadTicket(url: url, headers: body.headers.additionalProperties, expiresAt: body.expiresAt)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func sendFile(_ data: Data, to ticket: UploadTicket, onProgress: @escaping @Sendable (Double) -> Void) async throws(APIFailure) {
        try await PrivateStorage.send(data, to: ticket, onProgress: onProgress)
    }
}

extension LiveClients {
    func apply(_ change: ClientsChange, of businessId: String, attempt: Attempt) async throws(APIFailure) {
        // The try's key names the new record, so one try can never make two.
        let id = attempt.key
        let at = attempt.at
        // Each change is its own operation with its own answer type, so each is read here and handed on in one shape.
        let answer: ChangeAnswer = try await APIFailure.guarding {
            switch change {
            case .renameClient(let clientId, let version, let name):
                switch try await client.updateCustomer(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(version: version, name: name))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .archiveClient(let clientId, let version, let archived):
                switch try await client.updateCustomer(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(version: version, archived: archived))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .mergeClient(let clientId, let intoId):
                switch try await client.mergeCustomers(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(intoCustomerId: intoId))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .addContact(let clientId, let contact):
                switch try await client.createContact(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, contact))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .editContact(let clientId, let contactId, let version, let contact):
                switch try await ExplicitNulls.$now.withValue(.init(["phone", "email", "channel"]), operation: {
                    try await client.updateContact(
                        path: .init(businessId: businessId, customerId: clientId, contactId: contactId),
                        headers: .init(idempotencyKey: id),
                        body: .json(.init(version: version, contact))
                    )
                }) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .removeContact(let clientId, let contactId, let version):
                switch try await client.updateContact(
                    path: .init(businessId: businessId, customerId: clientId, contactId: contactId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(version: version, archived: true))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .recordConsent(let clientId, let consent, let granted, let source, let contactId):
                switch try await client.recordConsent(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, kind: consent.wire, granted: granted, source: source.wire, contactId: contactId))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .sign(let clientId, let versionId, let contactId, let name, let language, let method, let uploadId):
                switch try await client.signAgreement(
                    path: .init(businessId: businessId, customerId: clientId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(
                        id: id,
                        agreementVersionId: versionId,
                        contactId: contactId,
                        signedName: name,
                        language: language.wire,
                        method: method.wire,
                        uploadId: uploadId,
                        signedAt: at
                    ))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .editPet(let petId, let version, let pet):
                switch try await ExplicitNulls.$now.withValue(.init(PetFields.mayBeEmpty), operation: {
                    try await client.updatePet(
                        path: .init(businessId: businessId, petId: petId),
                        headers: .init(idempotencyKey: id),
                        body: .json(.init(version: version, pet))
                    )
                }) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .setPetStatus(let petId, let version, let status):
                switch try await client.updatePet(
                    path: .init(businessId: businessId, petId: petId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(version: version, status: status.wire))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .addAlert(let petId, let code, let detail, let language):
                switch try await client.addPetAlert(
                    path: .init(businessId: businessId, petId: petId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, code: code.wire, detail: detail, detailLanguage: detail == nil ? nil : language.wire))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .removeAlert(let petId, let alertId):
                switch try await client.removePetAlert(
                    path: .init(businessId: businessId, petId: petId, alertId: alertId),
                    headers: .init(idempotencyKey: id)
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .setPrices(let petId, let prices):
                switch try await ExplicitNulls.$now.withValue(.init(["priceCents", "durationMinutes"], inEach: "prices"), operation: {
                    try await client.replacePetServicePrices(
                        path: .init(businessId: businessId, petId: petId),
                        headers: .init(idempotencyKey: id),
                        body: .json(.init(prices: prices.map {
                            .init(serviceId: $0.serviceId, priceCents: $0.priceCents, durationMinutes: $0.minutes)
                        }))
                    )
                }) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .addNote(let petId, let note, let text, let language):
                switch try await client.addNote(
                    path: .init(businessId: businessId, petId: petId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, kind: note.wire, body: text, language: language.wire, writtenAt: at))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .addPhoto(let petId, let photo, let uploadId, let visitId):
                switch try await client.addPhoto(
                    path: .init(businessId: businessId, petId: petId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, kind: photo.wire, uploadId: uploadId, takenAt: at, appointmentId: visitId))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .addDocument(let petId, let document, let uploadId, let label, let expiresOn):
                switch try await client.createDocument(
                    path: .init(businessId: businessId, petId: petId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(id: id, kind: document.wire, uploadId: uploadId, label: label, expiresOn: expiresOn))
                ) {
                case .created: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .acceptDocument(let documentId, let expiresOn):
                switch try await client.reviewDocument(
                    path: .init(businessId: businessId, documentId: documentId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(decision: .accepted, expiresOn: expiresOn))
                ) {
                case .ok: return .done
                case .unauthorized: return .signedOut
                case .forbidden(let no): return .refused(try? no.body.applicationProblemJson, 403)
                case .notFound: return .notFound
                case .conflict(let no): return .refused(try? no.body.applicationProblemJson, 409)
                case .unprocessableContent(let no): return .refused(try? no.body.applicationProblemJson, 422)
                case .undocumented(let status, _): return .unknown(status)
                }
            case .refuseDocument(let documentId, let reason):
                switch try await client.reviewDocument(
                    path: .init(businessId: businessId, documentId: documentId),
                    headers: .init(idempotencyKey: id),
                    body: .json(.init(decision: .rejected, rejectionReason: reason))
                ) {
                case .ok: return .done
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
        case .done: return
        case .signedOut: throw .signedOut
        case .notFound: throw .notFound
        case .refused(let problem, let status): throw APIFailure(problem, status: status)
        case .unknown(let status): throw .unexpected(status: status)
        }
    }
}

/// What a change's answer comes down to, whichever change it was.
private enum ChangeAnswer: Sendable {
    case done
    case signedOut
    case notFound
    case refused(Components.Schemas.Problem?, Int)
    case unknown(Int)
}

// MARK: Emptying a field

/// The fields a change has to name even when they hold nothing.
///
/// To the server a field that is left out means "leave it as it is", and null
/// means "it is empty now". The generated bodies leave every empty field out,
/// so without this nobody could take back a phone number or a birth date.
struct ExplicitNulls: Sendable {
    let fields: [String]
    /// The list whose records hold the fields, when they are not on the body itself.
    let list: String?

    init(_ fields: [String], inEach list: String? = nil) {
        self.fields = fields
        self.list = list
    }

    @TaskLocal static var now: ExplicitNulls?

    func added(to json: Data) throws -> Data {
        guard var body = try JSONSerialization.jsonObject(with: json) as? [String: Any] else { return json }
        if let list, let records = body[list] as? [[String: Any]] {
            body[list] = records.map(filled)
        } else {
            body = filled(body)
        }
        return try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
    }

    private func filled(_ record: [String: Any]) -> [String: Any] {
        var record = record
        for field in fields where record[field] == nil { record[field] = NSNull() }
        return record
    }
}

struct ExplicitNullsMiddleware: ClientMiddleware {
    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        guard let nulls = ExplicitNulls.now, let body else { return try await next(request, body, baseURL) }
        let json = try await Data(collecting: body, upTo: 1 << 20)
        let full = try nulls.added(to: json)
        var request = request
        if request.headerFields[.contentLength] != nil { request.headerFields[.contentLength] = String(full.count) }
        return try await next(request, HTTPBody(full), baseURL)
    }
}

private extension PetFields {
    static let mayBeEmpty = [
        "breed", "coatType", "weightGrams", "birthDate", "preferences", "preferredGroomerId", "usualIntervalWeeks",
    ]
}

// MARK: From the server's words to the app's

private extension Components.Schemas.CreateContactBody {
    init(id: String, _ contact: ContactFields) {
        self.init(
            id: id,
            name: contact.name,
            phone: contact.phone,
            email: contact.email,
            channel: contact.channel?.wire,
            language: contact.language.wire,
            mayPickUp: contact.mayPickUp,
            isEmergency: contact.isEmergency,
            isPrimary: contact.isPrimary
        )
    }
}

private extension Components.Schemas.UpdateContactBody {
    init(version: Int, _ contact: ContactFields) {
        self.init(
            version: version,
            name: contact.name,
            phone: contact.phone,
            email: contact.email,
            channel: contact.channel?.wire,
            language: contact.language.wire,
            isPrimary: contact.isPrimary,
            mayPickUp: contact.mayPickUp,
            isEmergency: contact.isEmergency
        )
    }
}

private extension Components.Schemas.UpdatePetBody {
    init(version: Int, _ pet: PetFields) {
        self.init(
            version: version,
            name: pet.name,
            species: pet.species.wire,
            size: pet.size.wire,
            breed: pet.breed,
            coatType: pet.coat,
            weightGrams: pet.weightGrams,
            birthDate: pet.birthDate,
            birthDateIsApproximate: pet.isBirthDateApproximate,
            preferences: pet.preferences,
            preferencesLanguage: pet.preferencesLanguage?.wire,
            preferredGroomerId: pet.preferredGroomerId,
            usualIntervalWeeks: pet.intervalWeeks
        )
    }
}

private extension Components.Schemas.NewPet {
    init(_ pet: NewPet) {
        self.init(id: pet.id, name: pet.name, species: pet.species.wire, size: pet.size.wire, birthDateIsApproximate: false)
    }
}

private extension PetRow {
    init(_ pet: Components.Schemas.PetSummary) {
        self.init(
            id: pet.id,
            name: pet.name,
            species: Species(pet.species),
            size: PetSize(pet.size),
            status: PetStatus(pet.status),
            alerts: pet.alertCodes.map(PetAlert.Code.init)
        )
    }
}

private extension ClientRow {
    init(_ client: Components.Schemas.CustomerSummary) {
        self.init(
            id: client.id,
            name: client.name,
            isArchived: client.archivedAt != nil,
            phone: client.primaryContact?.phone,
            pets: client.pets.map(PetRow.init)
        )
    }
}

private extension ClientDetail {
    init(_ client: Components.Schemas.Customer) {
        self.init(
            id: client.id,
            name: client.name,
            isArchived: client.archivedAt != nil,
            mergedInto: client.mergedIntoId,
            version: client.version,
            contacts: client.contacts.map {
                ClientContact(
                    id: $0.id,
                    name: $0.name,
                    phone: $0.phone,
                    email: $0.email,
                    channel: $0.channel.map(ContactChannel.init),
                    language: AppLanguage($0.language),
                    isPrimary: $0.isPrimary,
                    mayPickUp: $0.mayPickUp,
                    isEmergency: $0.isEmergency,
                    isArchived: $0.archivedAt != nil,
                    version: $0.version
                )
            },
            pets: client.pets.map(PetRow.init),
            noShows: client.noShowCount,
            consents: client.consents.map {
                Consent(
                    kind: ConsentKind($0.kind),
                    granted: $0.granted,
                    source: ConsentSource($0.source),
                    at: $0.recordedAt,
                    contactId: $0.contactId,
                    petId: $0.petId
                )
            }
        )
    }
}

private extension PetFacts {
    init(_ pet: Components.Schemas.Pet) {
        self.init(
            id: pet.id,
            clientId: pet.customerId,
            name: pet.name,
            species: Species(pet.species),
            size: PetSize(pet.size),
            breed: pet.breed,
            coat: pet.coatType,
            weightGrams: pet.weightGrams,
            birthDate: pet.birthDate,
            isBirthDateApproximate: pet.birthDateIsApproximate,
            status: PetStatus(pet.status),
            preferences: pet.preferences,
            preferencesLanguage: pet.preferencesLanguage.map(AppLanguage.init),
            preferencesTranslation: pet.preferencesTranslation,
            preferredGroomerId: pet.preferredGroomerId,
            intervalWeeks: pet.usualIntervalWeeks,
            version: pet.version
        )
    }
}

private extension PetDetail {
    init(_ profile: Components.Schemas.PetProfile) {
        self.init(
            pet: PetFacts(profile.pet),
            alerts: profile.alerts.map {
                PetAlertRecord(id: $0.id, alert: PetAlert(
                    code: PetAlert.Code($0.code),
                    detail: $0.detail,
                    detailLanguage: $0.detailLanguage.map(AppLanguage.init),
                    translation: $0.detailTranslation
                ))
            },
            prices: profile.servicePrices.map { PetPrice(serviceId: $0.serviceId, priceCents: $0.priceCents, minutes: $0.durationMinutes) },
            documents: profile.documents.map {
                PetDocument(
                    id: $0.id,
                    kind: DocumentKind($0.kind),
                    label: $0.label,
                    state: DocumentState($0.state),
                    expiresOn: $0.expiresOn,
                    rejectionReason: $0.rejectionReason,
                    addedAt: $0.createdAt
                )
            },
            required: profile.requiredDocuments.map { RequiredPaper(kind: DocumentKind($0.kind), state: DocumentState($0.state)) }
        )
    }
}

private extension PastVisit {
    init(_ visit: Components.Schemas.VisitSummary) {
        self.init(
            visitId: visit.appointmentId,
            serviceDate: visit.serviceDate,
            outcome: visit.outcome.map(ServiceOutcome.init),
            services: visit.serviceNames.map { TwoNames(en: $0.nameEn, es: $0.nameEs) }
        )
    }
}

private extension PetNote {
    init(_ note: Components.Schemas.Note) {
        self.init(
            id: note.id,
            kind: NoteKind(note.kind),
            text: note.body,
            language: AppLanguage(note.language),
            translation: note.translation,
            authorId: note.authorId,
            at: note.writtenAt
        )
    }
}

private extension PetPhoto {
    init(_ photo: Components.Schemas.Photo) {
        self.init(id: photo.id, kind: PhotoKind(photo.kind), at: photo.takenAt)
    }
}

private extension AgreementToSign {
    init(_ agreement: Components.Schemas.Agreement) {
        self.init(
            id: agreement.id,
            name: TwoNames(en: agreement.nameEn, es: agreement.nameEs),
            isRequired: agreement.required,
            versionId: agreement.currentVersion.id,
            text: TwoNames(en: agreement.currentVersion.textEn, es: agreement.currentVersion.textEs)
        )
    }
}

private extension PricedService {
    init(_ service: Components.Schemas.Service) {
        self.init(
            id: service.id,
            name: TwoNames(en: service.nameEn, es: service.nameEs),
            prices: service.prices.map { Price(size: PetSize($0.size), fromCents: $0.priceFromCents, toCents: $0.priceToCents) }
        )
    }
}

// MARK: Choices

private extension Species {
    init(_ wire: Components.Schemas.Species) {
        switch wire {
        case .dog: self = .dog
        case .cat: self = .cat
        case .other: self = .other
        }
    }

    var wire: Components.Schemas.Species {
        switch self {
        case .dog: .dog
        case .cat: .cat
        case .other: .other
        }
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

private extension PetStatus {
    init(_ wire: Components.Schemas.PetStatus) {
        switch wire {
        case .active: self = .active
        case .archived: self = .archived
        case .deceased: self = .deceased
        }
    }

    var wire: Components.Schemas.PetStatus {
        switch self {
        case .active: .active
        case .archived: .archived
        case .deceased: .deceased
        }
    }
}

private extension ContactChannel {
    init(_ wire: Components.Schemas.ContactChannel) {
        switch wire {
        case .sms: self = .sms
        case .whatsapp: self = .whatsapp
        case .email: self = .email
        }
    }

    var wire: Components.Schemas.ContactChannel {
        switch self {
        case .sms: .sms
        case .whatsapp: .whatsapp
        case .email: .email
        }
    }
}

private extension ConsentKind {
    init(_ wire: Components.Schemas.ConsentKind) {
        switch wire {
        case .appointmentMessages: self = .appointmentMessages
        case .marketingMessages: self = .marketingMessages
        case .reportCardPhotos: self = .reportCardPhotos
        case .marketingPhotos: self = .marketingPhotos
        }
    }

    var wire: Components.Schemas.ConsentKind {
        switch self {
        case .appointmentMessages: .appointmentMessages
        case .marketingMessages: .marketingMessages
        case .reportCardPhotos: .reportCardPhotos
        case .marketingPhotos: .marketingPhotos
        }
    }
}

private extension ConsentSource {
    init(_ wire: Components.Schemas.ConsentSource) {
        switch wire {
        case .inPerson: self = .inPerson
        case .phone: self = .phone
        case .written: self = .written
        }
    }

    var wire: Components.Schemas.ConsentSource {
        switch self {
        case .inPerson: .inPerson
        case .phone: .phone
        case .written: .written
        }
    }
}

private extension DocumentState {
    init(_ wire: Components.Schemas.DocumentState) {
        switch wire {
        case .missing: self = .missing
        case .submitted: self = .submitted
        case .accepted: self = .accepted
        case .rejected: self = .rejected
        case .expired: self = .expired
        }
    }
}

private extension NoteKind {
    init(_ wire: Components.Schemas.NoteKind) {
        switch wire {
        case .instructions: self = .instructions
        case ._internal: self = .`internal`
        case .condition: self = .condition
        case .incident: self = .incident
        case .reportCard: self = .reportCard
        }
    }

    var wire: Components.Schemas.NoteKind {
        switch self {
        case .instructions: .instructions
        case .`internal`: ._internal
        case .condition: .condition
        case .incident: .incident
        case .reportCard: .reportCard
        }
    }
}

private extension PhotoKind {
    init(_ wire: Components.Schemas.PhotoKind) {
        switch wire {
        case .condition: self = .condition
        case .reportCard: self = .reportCard
        }
    }

    var wire: Components.Schemas.PhotoKind {
        switch self {
        case .condition: .condition
        case .reportCard: .reportCard
        }
    }
}

private extension ServiceOutcome {
    init(_ wire: Components.Schemas.ServiceOutcome) {
        switch wire {
        case .complete: self = .complete
        case .partial: self = .partial
        case .notPerformed: self = .notPerformed
        }
    }
}

private extension DocumentKind {
    var wire: Components.Schemas.DocumentKind {
        switch self {
        case .vaccinationRecord: .vaccinationRecord
        case .other: .other
        }
    }
}

private extension SignatureMethod {
    var wire: Components.Schemas.SignatureMethod {
        switch self {
        case .onDevice: .onDevice
        case .paper: .paper
        }
    }
}

private extension FilePurpose {
    var wire: Components.Schemas.UploadPurpose {
        switch self {
        case .document: .document
        case .photo: .photo
        case .signature: .signature
        }
    }
}

private extension PetAlert.Code {
    var wire: Components.Schemas.AlertCode {
        switch self {
        case .bites: .bites
        case .nervous: .nervous
        case .aggressiveWithDogs: .aggressiveWithDogs
        case .escapeRisk: .escapeRisk
        case .sensitiveHandling: .sensitiveHandling
        case .senior: .senior
        case .heartCondition: .heartCondition
        case .seizures: .seizures
        case .allergies: .allergies
        case .skinCondition: .skinCondition
        case .jointPain: .jointPain
        case .other: .other
        }
    }
}

private extension FileType {
    var wire: Components.Schemas.CreateUploadBody.ContentTypePayload {
        switch self {
        case .jpeg: .imageJpeg
        case .png: .imagePng
        case .heic: .imageHeic
        case .pdf: .applicationPdf
        }
    }
}
