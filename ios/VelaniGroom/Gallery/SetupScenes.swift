#if DEBUG
import SwiftUI

/// Pictures of the salon's settings, services and staff. List each name in
/// `ios/scripts/scenes/setup.txt` too, so a build photographs it.
@MainActor
enum SetupScenes {
    /// The scenes by name, the same names as on the web.
    private enum Name: String, CaseIterable {
        case setupSteps
        case setupStepsSome
        case setupMore
        case setupMoreGroomer
        case setupWaiting
        case setupNoAnswer
        case setupSalon
        case setupHoursNone
        case setupOpening
        case setupHours
        case setupArrival
        case setupHoursOutside
        case setupArrivalOutside
        case setupHoursOvertaken
        case setupServicesNone
        case setupServices
        case setupServiceNew
        case setupServiceTried
        case setupServiceInfo
        case setupServiceSaving
        case setupServiceSaved
        case setupServiceNotSaved
        case setupOvertaken
        case setupGone
        case setupCharges
        case setupChargeNew
        case setupTeamAlone
        case setupGroomer
        case setupBookable
        case setupTeam
        case setupMember
        case setupMemberVisits
        case setupMemberLeaving
        case setupTeamByPin
        case setupMemberByPin
        case setupServicesByPin
        case setupRulesByPin
        case setupSalonByPin
        case setupRemoveOwner
        case setupInvite
        case setupInvited
        case setupInvitationNotSent
        case setupInvitationSending
        case setupInvitationSent
        case setupRoles
        case setupAgreements
        case setupAgreement
        case setupRules
        case setupRulesSaving
        case setupRulesSaved
        case setupDeskHours
        case setupLongMember
        case setupLongService
    }

    static let all: [String: () -> AnyView] = Dictionary(uniqueKeysWithValues: Name.allCases.map { name in
        (name.rawValue, { view(name) })
    })

    private static func view(_ name: Name) -> AnyView {
        switch name {
        case .setupSteps: return steps(SampleSetup.fresh)
        case .setupStepsSome:
            var book = SampleSetup.fresh
            book.locations = SampleSetup.working.locations
            book.services = [SampleSetup.working.services[0]]
            return steps(book)
        case .setupMore: return more(as: DebugScene.ownerSalon)
        case .setupMoreGroomer: return more(as: DebugScene.groomerOnly)
        case .setupWaiting: return page(.services, first: .waiting)
        case .setupNoAnswer: return page(.services, first: .noAnswer)
        case .setupSalon: return page(.salon)
        case .setupHoursNone: return page(.hours, SampleSetup.fresh)
        case .setupOpening: return page(.hours, SampleSetup.fresh, opening: .opening(locationId: place))
        case .setupHours: return page(.hours)
        case .setupArrival: return page(.hours, opening: .arrival(locationId: place))
        case .setupHoursOutside: return page(.hours, SampleSetup.shorterDays)
        case .setupArrivalOutside: return page(.hours, SampleSetup.shorterDays, opening: .arrival(locationId: place))
        case .setupHoursOvertaken: return page(.hours, trouble: .init(work: .hours, failure: .conflict))
        case .setupServicesNone: return page(.services, SampleSetup.fresh)
        case .setupServices: return page(.services)
        case .setupServiceNew: return page(.services, SampleSetup.unpriced, opening: .newService(ServiceIdea.all[0]))
        case .setupServiceTried: return page(.services, SampleSetup.unpriced, opening: .newService(ServiceIdea.all[0], start: .missing))
        case .setupServiceInfo: return page(.services, SampleSetup.unpriced, opening: .newService(ServiceIdea.all[0], start: .info))
        case .setupServiceSaving: return page(.services, working: .service, about: groomName, opening: groom)
        case .setupServiceSaved: return page(.services, about: groomName, saved: .init(work: .service, about: groomName), opening: groom)
        case .setupServiceNotSaved: return page(.services, about: groomName, trouble: .init(work: .service, failure: .noAnswer), opening: groom)
        case .setupOvertaken: return page(.services, about: groomName, trouble: .init(work: .service, failure: .conflict))
        case .setupGone: return page(.services, opening: .service(id: "gone"))
        case .setupCharges: return page(.charges)
        case .setupChargeNew: return page(.charges, SampleSetup.fresh, opening: .newCharge(ChargeDraft.ideas[0]))
        case .setupTeamAlone: return page(.team, SampleSetup.alone, as: soloOwner)
        case .setupGroomer: return page(.team, SampleSetup.alone, as: soloOwner, opening: .groomer(memberId: SampleDay.sonia.id))
        case .setupBookable:
            return page(
                .team,
                SampleSetup.alone,
                as: soloOwner,
                about: SampleDay.sonia.name,
                saved: .init(work: .groomer, about: SampleDay.sonia.name, opensBookings: true),
                opening: .groomer(memberId: SampleDay.sonia.id)
            )
        case .setupTeam: return page(.team)
        case .setupMember: return member()
        case .setupMemberVisits: return member(trouble: .init(work: .removal, visits: ComingVisits(count: 3, nextDay: "2026-12-28")))
        case .setupMemberLeaving: return member(working: .removal)
        case .setupTeamByPin: return page(.team, isByPin: true)
        case .setupMemberByPin: return member(isByPin: true)
        case .setupServicesByPin: return page(.services, isByPin: true)
        case .setupRulesByPin: return page(.rules, isByPin: true)
        case .setupSalonByPin: return page(.salon, isByPin: true)
        case .setupRemoveOwner: return member(SampleDay.sonia, working: .removal, asks: true)
        case .setupInvite: return page(.team, opening: .invite)
        case .setupInvited: return member(SampleSetup.luis)
        case .setupInvitationNotSent:
            return member(
                SampleSetup.luis,
                in: SampleSetup.notEmailed,
                trouble: .init(work: .invitation, failure: .unexpected(status: 503))
            )
        case .setupInvitationSending: return member(SampleSetup.luis, working: .invitation)
        case .setupInvitationSent:
            return member(SampleSetup.luis, saved: .init(work: .invitation, about: SampleSetup.luis.name))
        case .setupRoles: return member(SampleDay.sonia, opening: .roles(memberId: SampleDay.sonia.id))
        case .setupAgreements: return page(.agreements)
        case .setupAgreement: return page(.agreements, opening: .agreement(id: "scene-mat"))
        case .setupRules: return page(.rules)
        case .setupRulesSaving: return page(.rules, working: .rules)
        case .setupRulesSaved: return page(.rules, saved: .init(work: .rules))
        case .setupDeskHours: return page(.hours, as: desk)
        case .setupLongMember: return member(in: SampleSetup.longNames)
        case .setupLongService: return page(.services, SampleSetup.longNames, opening: groom)
        }
    }

    private static let place = SampleDay.location.id
    private static let groom = SetupSheet.service(id: "scene-groom")
    private static var groomName: String { SampleSetup.working.services[0].name.text() }

    private static let soloOwner = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: SampleDay.sonia.id,
        roles: Roles(owner: true)
    )

    private static let desk = Membership(
        businessId: "scene-salon",
        businessName: "Salón Patitas",
        memberId: SampleDay.andres.id,
        roles: Roles(frontDesk: true)
    )

    /// The setup has not been read, and never answers or does not answer.
    private enum First { case waiting, noAnswer }

    /// Today at a salon that is not ready yet, with the rest of the app behind it.
    private static func steps(_ book: SetupBook) -> AnyView {
        AnyView(DebugScene.tabs(
            as: soloOwner,
            salon: SampleDay.salon(day: SampleDay.emptyDay),
            desk: Desk(setup: ScriptedSetup(book))
        ))
    }

    private static func more(as membership: Membership) -> AnyView {
        AnyView(DebugScene.tabs(
            as: membership,
            salon: SampleDay.salon(),
            desk: Desk(setup: ScriptedSetup(SampleSetup.working)),
            start: .more
        ))
    }

    private static func model(
        _ book: SetupBook,
        as membership: Membership,
        first: First? = nil,
        working: SetupModel.Work? = nil,
        about: String = "",
        trouble: SetupModel.Trouble? = nil,
        saved: SetupModel.Saved? = nil,
        isByPin: Bool = false
    ) -> SetupModel {
        let setup = ScriptedSetup(book)
        switch first {
        case .waiting: setup.hold()
        case .noAnswer: setup.fail(.book, with: .noAnswer)
        case nil: break
        }
        var person = DebugScene.person(salons: [membership])
        if isByPin {
            person.email = ""
            person.session = OpenSession(id: "scene-staff", isStaff: true, businessId: membership.businessId)
        }
        return SetupModel(
            session: DebugScene.session(person, desk: Desk(setup: setup)),
            salon: membership,
            book: first == nil ? book : nil,
            working: working,
            about: about,
            trouble: trouble,
            saved: saved
        )
    }

    /// One setup page, with nothing left to read, so the picture is the state itself.
    private static func page(
        _ place: SetupPlace,
        _ book: SetupBook = SampleSetup.working,
        as membership: Membership = DebugScene.ownerSalon,
        first: First? = nil,
        working: SetupModel.Work? = nil,
        about: String = "",
        trouble: SetupModel.Trouble? = nil,
        saved: SetupModel.Saved? = nil,
        isByPin: Bool = false,
        opening sheet: SetupSheet? = nil
    ) -> AnyView {
        let model = model(book, as: membership, first: first, working: working, about: about, trouble: trouble, saved: saved, isByPin: isByPin)
        return AnyView(NavigationStack { SetupPlaceView(model: model, place: place, opening: sheet) })
    }

    private static func member(
        _ person: StaffMember = SampleDay.kiara,
        in book: SetupBook = SampleSetup.working,
        working: SetupModel.Work? = nil,
        trouble: SetupModel.Trouble? = nil,
        saved: SetupModel.Saved? = nil,
        isByPin: Bool = false,
        asks: Bool = false,
        opening sheet: SetupSheet? = nil
    ) -> AnyView {
        let model = model(book, as: DebugScene.ownerSalon, working: working, about: person.name, trouble: trouble, saved: saved, isByPin: isByPin)
        if asks { model.gate.pose(.password) }
        return AnyView(NavigationStack { MemberPage(model: model, memberId: person.id, sheet: sheet) })
    }
}

/// What a made-up salon has set up. Nobody here is real.
enum SampleSetup {
    private static let week = [1, 2, 3, 4, 5]
    private static let everyService = ["scene-groom", "scene-bath", "scene-nails"]

    private static func shifts(_ member: String, _ from: String = "09:00", _ to: String = "17:00", days: [Int] = week) -> [Shift] {
        days.map {
            Shift(id: "scene-shift-\(member)-\($0)", locationId: SampleDay.location.id, weekday: $0, startsAt: from, endsAt: to)
        }
    }

    private static func service(
        _ id: String,
        _ en: String,
        _ es: String,
        kind: ServiceKind = .main,
        bath: Int = 45,
        finish: Int = 75,
        prices: [SizePrice],
        isRetired: Bool = false
    ) -> SalonService {
        SalonService(
            id: id,
            name: TwoNames(en: en, es: es),
            kind: kind,
            bathMinutes: bath,
            finishMinutes: finish,
            prices: prices,
            isRetired: isRetired,
            version: 1
        )
    }

    private static func charge(_ id: String, _ en: String, _ es: String, _ cents: Int, isRetired: Bool = false) -> ExtraCharge {
        ExtraCharge(id: id, name: TwoNames(en: en, es: es), amountCents: cents, isRetired: isRetired, version: 1)
    }

    private static func agreement(
        _ id: String,
        _ en: String,
        _ es: String,
        kind: AgreementKind,
        isRequired: Bool = false,
        number: Int = 1
    ) -> SalonAgreement {
        SalonAgreement(
            id: id,
            kind: kind,
            name: TwoNames(en: en, es: es),
            isRequired: isRequired,
            version: 1,
            textId: "\(id)-text",
            number: number,
            text: TwoNames(en: "Sample text written by the salon.", es: "Texto de muestra escrito por el salón.")
        )
    }

    private static func member(
        _ id: String,
        _ name: String,
        _ email: String,
        roles: Roles = Roles(groomer: true),
        status: MemberStatus = .active,
        invitationSentAt: Date? = nil,
        perDay: Int? = nil,
        atOnce: Int? = nil,
        commissionBps: Int? = nil,
        shifts: [Shift] = [],
        serviceIds: [String] = []
    ) -> TeamMember {
        TeamMember(
            id: id,
            name: name,
            email: email,
            status: status,
            invitationSentAt: invitationSentAt,
            roles: roles,
            maxPetsPerDay: perDay,
            maxPetsAtOnce: atOnce,
            commissionBps: commissionBps,
            version: 1,
            shifts: shifts,
            serviceIds: serviceIds
        )
    }

    /// A salon that was just created: its owner and one place, and nothing else.
    static let fresh = SetupBook(
        salon: SalonSettings(
            name: "Salón Patitas",
            language: .es,
            offersWindows: true,
            offersExactTimes: true,
            largeDogsCountDouble: false,
            commissionAfterDiscounts: true,
            requiresVaccinationRecord: false,
            noShowLimit: nil,
            version: 1
        ),
        locations: [
            SetupLocation(
                id: SampleDay.location.id,
                name: SampleDay.location.name,
                timeZoneId: SampleDay.location.timeZoneId,
                places: 8,
                version: 1
            ),
        ],
        members: [member(SampleDay.sonia.id, SampleDay.sonia.name, "sonia@patitas.example", roles: Roles(owner: true))]
    )

    /// The same salon once it works.
    static let working: SetupBook = {
        var book = fresh
        book.salon.offersExactTimes = false
        book.salon.noShowLimit = 2
        book.locations[0].address = "Calle Loíza 1750, San Juan"
        book.locations[0].phone = "+17875550142"
        book.locations[0].hours = week.map { DayHours(weekday: $0, opensAt: "09:00", closesAt: "17:00") }
            + [DayHours(weekday: 6, opensAt: "09:00", closesAt: "13:00")]
        book.locations[0].windows = [
            DropOffWindow(id: "scene-window-1", opensAt: "09:00", closesAt: "11:00"),
            DropOffWindow(id: "scene-window-2", opensAt: "11:00", closesAt: "13:00"),
        ]
        book.services = [
            service("scene-groom", "Full groom", "Grooming completo", prices: [
                SizePrice(size: .small, fromCents: 4500, toCents: 6000),
                SizePrice(size: .medium, fromCents: 6000, toCents: 7500),
                SizePrice(size: .large, fromCents: 8000, toCents: 11000),
            ]),
            service("scene-bath", "Bath and brush", "Baño y cepillado", finish: 15, prices: [
                SizePrice(size: .small, fromCents: 3000, toCents: 3000),
            ]),
            service("scene-nails", "Nail trim", "Corte de uñas", kind: .addOn, bath: 0, finish: 10, prices: [
                SizePrice(size: .small, fromCents: 1200, toCents: 1200),
            ]),
            service("scene-teeth", "Teeth brushing", "Cepillado de dientes", kind: .addOn, bath: 0, finish: 10, prices: [
                SizePrice(size: .small, fromCents: 1000, toCents: 1000),
            ], isRetired: true),
        ]
        book.charges = [
            charge("scene-matting", "Matting", "Nudos", 1500),
            charge("scene-handling", "Extra handling", "Manejo especial", 1000),
            charge("scene-late", "Late pickup", "Recogido tarde", 500, isRetired: true),
        ]
        book.agreements = [
            agreement(
                "scene-mat", "Matted coat release", "Relevo por pelo enredado",
                kind: .mattedPetRelease, isRequired: true, number: 2
            ),
            agreement("scene-photos", "Photo permission", "Permiso para fotos", kind: .photoConsent),
        ]
        book.members = [
            member(
                SampleDay.sonia.id, SampleDay.sonia.name, "sonia@patitas.example",
                roles: Roles(owner: true, groomer: true), shifts: shifts("sonia", "09:00", "13:00"), serviceIds: everyService
            ),
            member(
                SampleDay.kiara.id, SampleDay.kiara.name, "kiara@patitas.example",
                perDay: 6, commissionBps: 4500, shifts: shifts("kiara"), serviceIds: ["scene-groom", "scene-nails"]
            ),
            member(SampleDay.andres.id, SampleDay.andres.name, "andres@patitas.example", roles: Roles(frontDesk: true)),
            member(luis.id, luis.name, "luis@patitas.example", status: .invited, invitationSentAt: SampleDay.at(9, 12)),
        ]
        book.timeOff = [
            TimeOff(id: "scene-off", memberId: SampleDay.kiara.id, firstDay: "2027-01-04", lastDay: "2027-01-08", note: "Vacaciones"),
        ]
        return book
    }()

    /// A shorter day than the windows were made for: one fits no day any more, and one fits only some.
    static let shorterDays: SetupBook = {
        var book = working
        book.locations[0].hours = week.map { DayHours(weekday: $0, opensAt: "09:00", closesAt: "15:00") }
            + [DayHours(weekday: 6, opensAt: "09:00", closesAt: "11:00")]
        book.locations[0].windows.append(DropOffWindow(id: "scene-window-3", opensAt: "14:00", closesAt: "16:00"))
        return book
    }()

    static let luis = StaffMember(id: "scene-luis", name: "Luis Ortiz", isGroomer: true)

    /// Luis was invited, and no email has gone out to him.
    static let notEmailed: SetupBook = {
        var book = working
        for index in book.members.indices where book.members[index].id == luis.id { book.members[index].invitationSentAt = nil }
        return book
    }()

    /// People who groom, and no service yet.
    static let unpriced: SetupBook = {
        var book = fresh
        book.members = working.members
        return book
    }()

    /// Hours and services are done, and nobody grooms yet.
    static let alone: SetupBook = {
        var book = fresh
        book.locations = working.locations
        book.services = working.services
        return book
    }()

    /// Every name as long as people really write them.
    static let longNames: SetupBook = {
        var book = working
        book.salon.name = "Peluquería Canina y Felina Las Patitas Felices de Hato Rey"
        book.services = [
            service(
                "scene-groom",
                "Medicated bath with deep brushing and de-shedding for double-coated dogs",
                "Baño medicado con cepillado profundo y deslanado para perros de pelo doble",
                prices: [SizePrice(size: .extraLarge, fromCents: 123_456, toCents: 234_567)]
            ),
        ]
        book.members = [
            working.members[0],
            member(
                SampleDay.kiara.id,
                "María de los Ángeles Santiago-Rodríguez de la Concepción",
                "maria.de.los.angeles.santiago@peluqueriacaninalaspatitas.example",
                roles: Roles(owner: true, frontDesk: true, groomer: true),
                perDay: 12,
                atOnce: 3,
                commissionBps: 4575,
                shifts: week.flatMap { day in
                    shifts("long-\(day)", ["06:30", "07:30", "08:30", "09:30", "10:30"][day - 1], "16:45", days: [day])
                },
                serviceIds: ["scene-groom"]
            ),
        ]
        return book
    }()
}
#endif
