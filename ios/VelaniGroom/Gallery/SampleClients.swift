#if DEBUG
import UIKit

/// Made-up clients for the scenes. Nobody here is real, and the web app shows the same ones.
@MainActor
enum SampleClients {
    // MARK: People and pets

    static let max = PetRow(id: "scene-pet-max", name: "Max", species: .dog, size: .large, alerts: [.bites, .senior])
    static let lola = PetRow(id: "scene-pet-lola", name: "Lola", species: .cat, size: .small)
    static let princesa = PetRow(
        id: "scene-pet-long", name: "Princesa Wilhelmina Esmeralda de los Ángeles", species: .dog, size: .extraLarge,
        alerts: [.sensitiveHandling, .aggressiveWithDogs, .skinCondition]
    )

    private static func contact(_ id: String, _ name: String, _ phone: String) -> ClientContact {
        ClientContact(
            id: id, name: name, phone: phone, channel: .sms, language: .es,
            isPrimary: true, mayPickUp: true, isEmergency: false, version: 1
        )
    }

    private static func client(_ id: String, _ name: String, _ phone: String, _ pets: [PetRow]) -> ClientDetail {
        ClientDetail(id: id, name: name, version: 1, contacts: [contact("\(id)-contact", name, phone)], pets: pets)
    }

    static let carlos: ClientContact = {
        var carlos = contact("scene-carlos", "Carlos Santiago", "+17875550177")
        carlos.isPrimary = false
        carlos.language = .en
        carlos.channel = .email
        carlos.email = "carlos@santiago.example"
        carlos.isEmergency = true
        return carlos
    }()

    static let maria: ClientDetail = {
        var maria = client("scene-client-maria", "María Santiago", "+17875550142", [max, lola])
        maria.contacts = [contact("scene-maria", "María Santiago", "+17875550142"), carlos]
        maria.noShows = 1
        maria.consents = [
            Consent(kind: .appointmentMessages, granted: true, source: .inPerson, at: day(-200), contactId: "scene-maria"),
            Consent(kind: .reportCardPhotos, granted: true, source: .inPerson, at: day(-200)),
            Consent(kind: .marketingPhotos, granted: false, source: .phone, at: day(-40)),
        ]
        return maria
    }()

    static let twin = client(
        "scene-client-twin", "Maria Santiago Ortiz", "+17875550142",
        [PetRow(id: "scene-pet-twin", name: "Max", species: .dog, size: .large)]
    )

    static let long: ClientDetail = {
        let name = "Maximiliana Fernández-Villanueva de la Concepción"
        var long = client("scene-client-long", name, "+17875550199", [princesa])
        long.contacts[0].channel = .whatsapp
        long.contacts[0].email = "maximiliana.fernandez.villanueva@concepcion.example"
        long.contacts[0].isEmergency = true
        return long
    }()

    private static func pet(_ id: String, _ name: String, _ species: Species = .dog, _ size: PetSize = .medium) -> PetRow {
        PetRow(id: "scene-pet-\(id)", name: name, species: species, size: size)
    }

    private static let everyone: [ClientDetail] = {
        var pedro = client("scene-client-pedro", "Pedro Morales", "+17875550156", [pet("bella", "Bella")])
        pedro.isArchived = true
        return [
            maria, twin, long,
            client("scene-client-ana", "Ana Rivera", "+17875550163", [pet("coco", "Coco")]),
            client("scene-client-angel", "Ángel Torres", "+17875550118", [pet("kira", "Kira"), pet("nieve", "Nieve", .cat, .small)]),
            client("scene-client-elena", "Elena Cruz", "+17875550184", [pet("toby", "Toby", .dog, .small)]),
            client("scene-client-javier", "Javier Rivera", "+17875550121", [pet("luna", "Luna")]),
            client("scene-client-luis", "Luis Ortiz", "+17875550135", [pet("nala", "Nala", .dog, .small)]),
            pedro,
            client("scene-client-rosa", "Rosa Vélez", "+17875550109", [pet("simba", "Simba", .cat)]),
        ]
    }()

    /// What a form holds when the client is saved and an answer is not.
    static func created(named name: String) -> NewClientModel.Created {
        var client = maria
        client.name = name
        return .init(client: client, pet: max)
    }

    // MARK: Visits

    private static func day(_ fromNow: Int, _ hour: Int = 9) -> Date { SampleDay.at(hour, daysAgo: -fromNow) }

    /// "2026-12-24", some days from today.
    private static func date(_ fromNow: Int) -> String {
        TodayModel.serviceDate(at: day(fromNow, 12), in: SampleDay.location.timeZone)
    }

    private static func visit(_ id: String, _ pet: String, _ status: VisitStatus, _ fromNow: Int, client: String = "María Santiago") -> DayVisit {
        DayVisit(
            id: id,
            status: status,
            statusSince: day(fromNow, 12),
            dropOffFrom: day(fromNow),
            dropOffTo: day(fromNow).addingTimeInterval(30 * 60),
            expectedPickupAt: day(fromNow, 13),
            petId: "scene-pet-\(pet.lowercased())",
            petName: pet,
            petSize: .small,
            alerts: [],
            customerId: "scene-client-\(pet.lowercased())",
            customerName: client,
            groomer: PersonRef(id: SampleDay.kiara.id, name: SampleDay.kiara.name),
            services: [full],
            quotedFromCents: 4500,
            quotedToCents: 6000,
            isConfirmed: true,
            isPriceAccepted: status == .completed,
            dueCents: 0,
            steps: ScriptedSalon.steps(status)
        )
    }

    private static let mariaVisits: [DayVisit] = {
        var now = SampleDay.max
        now.alerts = []
        return [
            visit("scene-v1", "Max", .completed, -196),
            visit("scene-v2", "Max", .completed, -154),
            visit("scene-v3", "Lola", .completed, -120),
            visit("scene-v4", "Max", .noShow, -112),
            visit("scene-v5", "Max", .completed, -98),
            visit("scene-v6", "Max", .completed, -56),
            now,
            visit("scene-v7", "Max", .scheduled, 42),
        ]
    }()

    // MARK: What is still owed

    /// A visit from before that the pet went home from with money still owed.
    private static func unpaidVisit(_ visit: DayVisit, total: Int, due: Int) -> VisitDetail {
        let entries = [MoneyEntry(
            id: "\(visit.id)-paid", kind: .payment, cents: total - due, method: .cash, byId: SampleDay.andres.id, at: visit.statusSince
        )]
        var detail = SampleDay.bellaInFull
        detail.visit = visit
        detail.visit.steps = []
        detail.visit.dueCents = due
        detail.contacts = SampleDay.maxInFull.contacts
        detail.events = [
            VisitEvent(id: "\(visit.id)-left", status: .completed, from: .ready, at: visit.statusSince, actorId: SampleDay.andres.id),
        ]
        detail.acceptedTotalCents = total
        detail.money = VisitMoney(
            entries: entries, balance: Balance(charge: total, entries: entries), release: Release(name: maria.name)
        )
        return detail
    }

    static let unpaidVisits = [
        unpaidVisit(visit("scene-v3", "Lola", .completed, -120), total: 4000, due: 1500),
        unpaidVisit(visit("scene-v6", "Max", .completed, -56), total: 7000, due: 3000),
    ]

    private static func owed(_ id: String, _ pet: String, _ fromNow: Int, _ cents: Int) -> UnpaidVisit {
        UnpaidVisit(id: id, serviceDate: date(fromNow), petName: pet, dueCents: cents)
    }

    /// The same salon, where two clients still owe money. One has more visits to pay than show at first.
    static let owing: ScriptedClients.Script = {
        let unpaid: [String: [UnpaidVisit]] = [
            maria.id: [owed("scene-v3", "Lola", -120, 1500), owed("scene-v6", "Max", -56, 3000)],
            long.id: [-210, -168, -126, -84, -42].enumerated().map { owed("scene-long-\($0.offset)", princesa.name, $0.element, 123_456) },
        ]
        var script = Self.script
        script.clients = script.clients.map { client in
            var client = client
            client.unpaid = unpaid[client.id]
            return client
        }
        return script
    }()

    // MARK: What the salon offers

    private static let full = TwoNames(en: "Full groom", es: "Grooming completo")
    private static let bath = TwoNames(en: "Bath and brush", es: "Baño y cepillado")
    private static let nails = TwoNames(en: "Nail trim", es: "Corte de uñas")

    private static func service(_ id: String, _ name: TwoNames, large: (Int, Int), small: (Int, Int)) -> PricedService {
        PricedService(id: id, name: name, prices: [
            .init(size: .large, fromCents: large.0, toCents: large.1),
            .init(size: .small, fromCents: small.0, toCents: small.1),
        ])
    }

    private static let services = [
        service("scene-full", full, large: (6500, 8500), small: (4500, 6000)),
        service("scene-bath", bath, large: (4000, 4000), small: (2500, 2500)),
        service("scene-nails", nails, large: (1500, 1500), small: (1200, 1200)),
    ]

    static let waiver = AgreementToSign(
        id: "scene-waiver",
        name: TwoNames(en: "Grooming agreement", es: "Acuerdo de grooming"),
        isRequired: true,
        versionId: "scene-waiver-2",
        text: TwoNames(
            en: "The salon will call me before it changes the price or stops the groom.\n\nI told the salon about every health condition and past bite I know of.\n\nIf my pet needs a veterinarian, the salon may take my pet to the nearest one and I will pay for the visit.",
            es: "El salón me llamará antes de cambiar el precio o detener el grooming.\n\nLe informé al salón de toda condición de salud y mordida anterior que conozco.\n\nSi mi mascota necesita un veterinario, el salón puede llevarla al más cercano y yo pagaré la visita."
        )
    )

    private static let latePickup = AgreementToSign(
        id: "scene-pickup",
        name: TwoNames(en: "Late pickup policy", es: "Política de recogida tarde"),
        isRequired: false,
        versionId: "scene-pickup-1",
        text: TwoNames(en: "Pets are picked up before closing.", es: "Las mascotas se recogen antes del cierre.")
    )

    private static let photoPolicy = AgreementToSign(
        id: "scene-photo-policy",
        name: TwoNames(en: "Photo policy", es: "Política de fotos"),
        isRequired: false,
        isRetired: true,
        versionId: "scene-photo-policy-1",
        text: TwoNames(en: "The salon asks before it takes a photo.", es: "El salón pregunta antes de tomar una foto.")
    )

    private static func signature(_ id: String, _ agreementId: String, _ versionId: String, _ name: String, _ fromNow: Int) -> AgreementSignature {
        AgreementSignature(id: id, agreementId: agreementId, versionId: versionId, name: name, at: day(fromNow))
    }

    private static let signatures = [
        signature("scene-signature-3", waiver.id, "scene-waiver-2", maria.name, -56),
        signature("scene-signature-2", photoPolicy.id, photoPolicy.versionId, carlos.name, -98),
        signature("scene-signature-1", waiver.id, "scene-waiver-1", maria.name, -196),
    ]

    // MARK: Pets in full

    static let submitted = PetDocument(
        id: "scene-document", kind: .vaccinationRecord, state: .submitted, expiresOn: date(210), addedAt: day(-1)
    )

    static let bites = PetAlertRecord(
        id: "scene-alert-1",
        alert: PetAlert(code: .bites, detail: "Muerde al cortar las uñas", detailLanguage: .es, translation: "Bites during nail trims")
    )

    private static let maxInFull = PetDetail(
        pet: PetFacts(
            id: max.id,
            clientId: maria.id,
            name: max.name,
            species: max.species,
            size: max.size,
            breed: "Goldendoodle",
            coat: "Rizado",
            weightGrams: 28_123,
            birthDate: "2016-04-30",
            isBirthDateApproximate: true,
            preferences: "Cuerpo a media pulgada, cara redonda.",
            preferencesLanguage: .es,
            preferencesTranslation: "Body at half an inch, round face.",
            preferredGroomerId: SampleDay.kiara.id,
            intervalWeeks: 6,
            version: 3
        ),
        alerts: [bites, PetAlertRecord(id: "scene-alert-2", alert: PetAlert(code: .senior))],
        prices: [PetPrice(serviceId: "scene-full", priceCents: 7500, minutes: 120)],
        documents: [
            submitted,
            PetDocument(id: "scene-document-2", kind: .vaccinationRecord, state: .expired, expiresOn: date(-30), addedAt: day(-390)),
            PetDocument(
                id: "scene-document-3", kind: .other, label: "Carta del veterinario", state: .rejected,
                rejectionReason: "No se ve la firma", addedAt: day(-60)
            ),
        ],
        required: [RequiredPaper(kind: .vaccinationRecord, state: .submitted)]
    )

    private static let lolaInFull = PetDetail(
        pet: PetFacts(id: lola.id, clientId: maria.id, name: lola.name, species: lola.species, size: lola.size, version: 1),
        required: [RequiredPaper(kind: .vaccinationRecord, state: .missing)]
    )

    private static let princesaInFull: PetDetail = {
        let before = maxInFull.pet
        return PetDetail(
            pet: PetFacts(
                id: princesa.id,
                clientId: long.id,
                name: princesa.name,
                species: princesa.species,
                size: princesa.size,
                breed: "Perro de agua portugués con mezcla de terranova",
                coat: "Largo, ondulado, con mucho pelo muerto",
                weightGrams: before.weightGrams,
                birthDate: before.birthDate,
                isBirthDateApproximate: true,
                preferences: before.preferences,
                preferencesLanguage: before.preferencesLanguage,
                preferencesTranslation: before.preferencesTranslation,
                preferredGroomerId: before.preferredGroomerId,
                intervalWeeks: before.intervalWeeks,
                version: 3
            ),
            alerts: [
                PetAlertRecord(id: "scene-alert-3", alert: PetAlert(
                    code: .sensitiveHandling,
                    detail: "No tolera que le toquen las patas traseras ni la barriga",
                    detailLanguage: .es,
                    translation: "Does not tolerate being touched on the back legs or the belly"
                )),
                PetAlertRecord(id: "scene-alert-4", alert: PetAlert(code: .aggressiveWithDogs)),
                PetAlertRecord(id: "scene-alert-5", alert: PetAlert(code: .skinCondition)),
            ],
            prices: [PetPrice(serviceId: "scene-full", priceCents: 123_456)],
            documents: maxInFull.documents,
            required: maxInFull.required
        )
    }()

    // MARK: Notes and photos

    private static func note(_ id: String, _ kind: NoteKind, _ text: String, _ translation: String, _ fromNow: Int) -> PetNote {
        PetNote(id: id, kind: kind, text: text, language: .es, translation: translation, authorId: SampleDay.kiara.id, at: day(fromNow, 13))
    }

    private static let maxNotes = [
        note("scene-note-1", .instructions, "Dejar la cola larga y las orejas redondas.", "Keep the tail long and the ears round.", -56),
        note("scene-note-2", .internal, "Se calma con la puerta cerrada.", "He calms down with the door closed.", -98),
    ]

    private static let maxCard = GroomCard(
        latest: PastVisit(visitId: "scene-v6", serviceDate: date(-56), outcome: .complete, services: [full]),
        earlier: [
            PastVisit(visitId: "scene-v5", serviceDate: date(-98), outcome: .partial, services: [full]),
            PastVisit(visitId: "scene-v2", serviceDate: date(-154), outcome: .notPerformed, services: [full]),
            PastVisit(visitId: "scene-v1", serviceDate: date(-196), outcome: .complete, services: [bath, nails]),
        ]
    )

    static let script = ScriptedClients.Script(
        clients: everyone,
        pets: [maxInFull, lolaInFull, princesaInFull],
        visits: [
            maria.id: mariaVisits,
            long.id: [visit("scene-v8", princesa.name, .completed, -30, client: long.name)],
        ],
        cards: [max.id: maxCard],
        notes: [max.id: maxNotes],
        photos: [
            max.id: [
                PetPhoto(id: "scene-photo-after", kind: .reportCard, at: SampleDay.at(10, 40)),
                PetPhoto(id: "scene-photo-before", kind: .condition, at: SampleDay.at(9, 15)),
                PetPhoto(id: "scene-photo-older", kind: .reportCard, at: day(-56, 11)),
            ],
        ],
        signatures: [
            maria.id: signatures,
            long.id: [signature("scene-signature-long", waiver.id, "scene-waiver-1", long.name, -196)],
        ],
        agreements: [waiver, photoPolicy, latePickup],
        services: services,
        addresses: [
            "scene-photo-before": stored("before", dog(fur: 0xB98A5A, ears: 0x93683D)),
            "scene-photo-after": stored("after", dog(fur: 0xC99A69, ears: 0xA5764A)),
            "scene-photo-older": stored("older", dog(fur: 0xB98A5A, ears: 0x93683D)),
            "scene-document": stored("record", paper),
            "scene-document-2": stored("record", paper),
            "scene-document-3": stored("record", paper),
        ]
    )

    // MARK: Drawings

    /// A file on this phone stands in for the salon's storage.
    private static func stored(_ name: String, _ picture: UIImage) -> URL {
        let url = FileManager.default.temporaryDirectory.appending(path: "scene-\(name).png")
        try? picture.pngData()?.write(to: url)
        return url
    }

    private nonisolated static func color(_ hex: Int) -> UIColor {
        UIColor(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }

    /// A drawing that stands in for a photo of a dog.
    static func dog(fur: Int, ears: Int) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 300)).image { context in
            color(0xDFE6EA).setFill()
            context.fill(CGRect(x: 0, y: 0, width: 400, height: 300))
            func oval(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat, _ fill: Int) {
                color(fill).setFill()
                context.cgContext.fillEllipse(in: CGRect(x: x - width / 2, y: y - height / 2, width: width, height: height))
            }
            oval(200, 330, 260, 220, fur)
            oval(200, 150, 156, 156, fur)
            oval(126, 150, 52, 112, ears)
            oval(274, 150, 52, 112, ears)
            oval(174, 140, 16, 16, 0)
            oval(226, 140, 16, 16, 0)
            oval(200, 172, 30, 22, 0)
        }
    }

    /// A drawing that stands in for a photo of a certificate.
    private static var paper: UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 400, height: 300)).image { context in
            color(0xECEAE4).setFill()
            context.fill(CGRect(x: 0, y: 0, width: 400, height: 300))
            UIColor.white.setFill()
            context.fill(CGRect(x: 95, y: 18, width: 210, height: 270))
            color(0x8B8F94).setFill()
            for line in [(120, 44, 110, 12), (120, 80, 160, 6), (120, 98, 140, 6), (120, 116, 150, 6), (120, 156, 70, 6), (210, 156, 70, 6), (120, 180, 70, 6)] {
                context.fill(CGRect(x: line.0, y: line.1, width: line.2, height: line.3))
            }
        }
    }
}
#endif
