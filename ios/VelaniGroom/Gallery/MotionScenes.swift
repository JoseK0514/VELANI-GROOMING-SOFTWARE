#if DEBUG
import SwiftUI

/// Every moment at its start, on its way and at its end. List each name in
/// `ios/scripts/scenes/motion.txt` too, so a build photographs it.
@MainActor
enum MotionScenes {
    static let all: [String: () -> AnyView] = [
        "motionPawCheck": { AnyView(pawCheck) },
        "motionCombedLine": { AnyView(combedLine) },
        "motionSettledDog": { AnyView(settled(.dog)) },
        "motionSettledCat": { AnyView(settled(.cat)) },
        "motionHomewardDog": { AnyView(homeward(.dog)) },
        "motionHomewardCat": { AnyView(homeward(.cat)) },
        "motionFirstBrush": { AnyView(firstBrush) },
        "motionPetHeads": { AnyView(petHeads) },
        "motionPlaying": { AnyView(MotionPlaying()) },
        "motionFirstPage": { AnyView(SessionView(session: newPerson(invitations: [DebugScene.sampleInvitation]))) },
        "motionFirstPageNoSalon": { AnyView(SessionView(session: newPerson())) },
        "motionFirstPagePicker": { AnyView(SessionView(session: newPerson(salons: [DebugScene.sampleSalon, DebugScene.secondSalon]))) },
        // For the videos: sign-in, and two seconds later the first page.
        "motionFirstSignIn": { AnyView(MotionFirstSignIn()) },
        // For the videos: the moments in the screens they live in.
        "motionTodayReady": { AnyView(MotionToday(day: SampleDay.quietDay, next: SampleDay.quietDayTobyIsReady)) },
        "motionTodayReturn": { AnyView(MotionTodayReturn()) },
        "motionTodayLastLeaves": { AnyView(MotionToday(day: SampleDay.lastPet, next: SampleDay.allGone)) },
        "motionTodayEmpty": { AnyView(MotionToday(day: SampleDay.emptyDay)) },
        "motionVisitCheckIn": { AnyView(MotionVisit(detail: SampleDay.cocoInFull) { _ = await $0.checkIn() }) },
        "motionVisitReady": {
            AnyView(MotionVisit(detail: SampleDay.tobyInFull, opening: .ready) { _ = await $0.markReady(.complete, reason: nil) })
        },
    ]

    /// Somebody whose first sign-in this phone has not seen.
    fileprivate static func newPerson(
        salons: [Membership] = [],
        invitations: [Invitation] = [],
        salon: any SalonAPI = NoSalon(),
        phase: Session.Phase? = nil
    ) -> Session {
        let suite = "motion-scenes"
        let defaults = UserDefaults(suiteName: suite) ?? .standard
        defaults.removePersistentDomain(forName: suite)
        let person = DebugScene.person(salons: salons, invitations: invitations)
        return Session(
            account: ScriptedAccount(person: person),
            salon: salon,
            tokens: MemoryTokenStore(token: "scene-token"),
            defaults: defaults,
            phase: phase ?? .signedIn(person)
        )
    }

    private static var pawCheck: some View {
        MotionStage(title: "The server confirmed it") {
            HStack(spacing: Metrics.space16) {
                ForEach([0, 0.1, 0.16, 0.22, 0.36], id: \.self) { at in
                    PawCheck(isDone: true, size: 52, at: at)
                }
            }
            // Five beside each other fit at one size only. The lines below grow with the text.
            .dynamicTypeSize(.large)
            MotionInstant { SavingLine(working: "Checking in Coco", done: "Coco is checked in", isDone: false) }
            // With nothing to say at the end, the paw keeps its place beside the words.
            MotionInstant { SavingLine(working: "Moving the visit", done: "", isDone: false) }
            MotionInstant(at: 0.36) {
                SavingLine(
                    working: "Registrando la llegada de Maximiliano Fernando de la Vega",
                    done: "La llegada de Maximiliano Fernando de la Vega quedó registrada",
                    isDone: true,
                    at: 0.36
                )
            }
            ForEach([0, 0.16, 0.36], id: \.self) { at in
                MotionInstant(at: at) { SavingLine(working: "Checking in Coco", done: "Coco is checked in", isDone: true, at: at) }
            }
            MotionInstant(at: 0.36) {
                SavingLine(working: "Handing over Coco", done: "Coco handed over.", detail: "Payment of $1,234.56 saved.", isDone: true, at: 0.36)
            }
        }
    }

    private static var combedLine: some View {
        MotionStage(title: "A pet is ready") {
            ForEach([0.08, 0.24, 0.36, 0.66], id: \.self) { at in
                MotionInstant(at: at) { MotionReadyCard(isReady: true, at: at) }
            }
        }
    }

    private static func settled(_ species: MotionSpecies) -> some View {
        MotionStage(title: "The day is empty") {
            ForEach([0, 0.7, 1.7], id: \.self) { at in
                MotionInstant(at: at) { SettledPet(species: species, at: at) }
            }
        }
    }

    private static func homeward(_ species: MotionSpecies) -> some View {
        MotionStage(title: "The last one goes home") {
            ForEach([0, 0.9, 1.7, 2.4], id: \.self) { at in
                MotionInstant(at: at) { MotionGone(pet: HomewardPet(species: species, at: at)) }
            }
        }
    }

    private static var firstBrush: some View {
        MotionStage(title: "The first sign-in") {
            ForEach([0, 0.8, 1.6, 2.3], id: \.self) { at in
                MotionInstant(at: at) { FirstBrush(at: at) }
            }
        }
    }

    private static var petHeads: some View {
        MotionStage(title: "A pet with no photo") {
            ForEach([MotionSpecies.dog, .cat], id: \.self) { species in
                HStack(alignment: .bottom, spacing: Metrics.space16) {
                    ForEach([24, 40, 120], id: \.self) { width in
                        PetHead(species: species, width: CGFloat(width), paper: Palette.screen.color)
                    }
                }
            }
            RowCard {
                petRow(.dog, name: "Coco", breed: "Schnauzer")
                EntryDivider()
                petRow(.cat, name: "Mishi", breed: "Persian")
            }
        }
    }

    private static func petRow(_ species: MotionSpecies, name: String, breed: String) -> some View {
        HStack(spacing: Metrics.space12) {
            PetHead(species: species)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: name).font(.headline)
                Text(verbatim: breed).font(.subheadline).foregroundStyle(Palette.secondaryText.color)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct MotionStage<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space16) {
                Text(verbatim: title).font(.title3).fontWeight(.semibold)
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Metrics.space16)
        }
        .background(Palette.screen.color)
    }
}

private struct MotionInstant<Content: View>: View {
    var at: Double?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(verbatim: at.map { String(format: "%.2f s", $0) } ?? "Playing")
                .font(.subheadline)
                .monospacedDigit()
                .foregroundStyle(Palette.secondaryText.color)
            content
        }
    }
}

private struct MotionGone: View {
    let pet: HomewardPet

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // The pet always leaves past the right edge of the page.
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: Metrics.space8) {
                words
                pet.frame(maxWidth: .infinity, alignment: .trailing)
            }
        } else {
            HStack(spacing: Metrics.space12) {
                words.frame(maxWidth: .infinity, alignment: .leading)
                pet
            }
        }
    }

    private var words: some View {
        Text(verbatim: "Everyone has gone home.").foregroundStyle(Palette.secondaryText.color)
    }
}

private struct MotionReadyCard: View {
    let isReady: Bool
    var at: Double?

    var body: some View {
        RowCard {
            row("Toby", "Ready since 10:42 AM")
                .combed(when: isReady, at: at)
            EntryDivider()
            row("Bella", "Ready since 10:15 AM")
        }
    }

    private func row(_ name: String, _ status: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name).font(.headline)
            Text(verbatim: status).font(.subheadline).foregroundStyle(Palette.positive.color)
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
    }
}

/// Every moment started for real. A picture taken a few seconds later shows
/// that each one stopped on its last frame.
private struct MotionPlaying: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isDone = false
    /// A video waits here until the launch is over, with `-playAfter <seconds>`.
    @State private var hasOpened = UserDefaults.standard.double(forKey: "playAfter") == 0
    @Namespace private var rows

    var body: some View {
        MotionStage(title: "Every moment, playing") {
            if hasOpened { moments }
        }
        .task {
            try? await Task.sleep(for: .seconds(UserDefaults.standard.double(forKey: "playAfter")))
            hasOpened = true
            try? await Task.sleep(for: .seconds(0.6))
            Motion.moveRows(reduceMotion: reduceMotion) { isDone = true }
        }
    }

    @ViewBuilder
    private var moments: some View {
        MotionInstant { SavingLine(working: "Checking in Coco", done: "Coco is checked in", isDone: isDone) }
        groups
        MotionInstant { MotionGone(pet: HomewardPet()) }
        MotionInstant { SettledPet() }
        MotionInstant { FirstBrush() }
    }

    /// A row travels to its new group, then its line is combed.
    @ViewBuilder
    private var groups: some View {
        Text(verbatim: "In the salon").font(.headline)
        EntryCard {
            if !isDone { row("Toby", isReady: false) }
            row("Luna", isReady: false)
        }
        Text(verbatim: "Ready for pickup").font(.headline)
        EntryCard {
            if isDone { row("Toby", isReady: true).combed(when: true) }
            row("Bella", isReady: true)
        }
    }

    private func row(_ name: String, isReady: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name).font(.headline)
            Text(verbatim: isReady ? "Ready since 10:42 AM" : "Grooming since 8:35 AM")
                .font(.subheadline)
                .foregroundStyle(isReady ? Palette.positive.color : Palette.secondaryText.color)
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .movesBetweenGroups(name, in: rows)
    }
}

/// Today, and a moment later what its next read brings. With nothing to bring,
/// the first read itself waits, so a video shows the day arrive.
private struct MotionToday: View {
    let salon: ScriptedSalon
    let next: SalonDay?
    @State private var session: Session
    @State private var model: TodayModel

    init(day: SalonDay, next: SalonDay? = nil) {
        let salon = SampleDay.salon(day: day)
        if next == nil { salon.holdDay() }
        let session = MotionScenes.newPerson(salons: [DebugScene.sampleSalon], salon: salon)
        self.salon = salon
        self.next = next
        _session = State(initialValue: session)
        _model = State(initialValue: TodayModel(session: session, salon: DebugScene.sampleSalon, defaults: session.defaults))
    }

    var body: some View {
        MainTabs(session: session, salon: DebugScene.sampleSalon, today: model)
            .task {
                try? await Task.sleep(for: .seconds(3))
                if let next {
                    salon.set(next)
                    await model.load()
                } else {
                    salon.releaseDay()
                }
            }
    }
}

/// Toby is marked ready on his own screen, and then the person goes back to the list.
private struct MotionTodayReturn: View {
    private let salon: ScriptedSalon
    @State private var session: Session
    @State private var model: TodayModel

    init() {
        let salon = SampleDay.salon(day: SampleDay.quietDay)
        let session = MotionScenes.newPerson(salons: [DebugScene.sampleSalon], salon: salon)
        self.salon = salon
        _session = State(initialValue: session)
        _model = State(initialValue: TodayModel(
            session: session,
            salon: DebugScene.sampleSalon,
            defaults: session.defaults,
            location: SampleDay.location
        ))
    }

    var body: some View {
        TodayView(session: session, model: model, opening: .visit(SampleDay.toby.id), returnsAfter: .seconds(4))
            .task {
                try? await Task.sleep(for: .seconds(2.5))
                salon.set(SampleDay.quietDayTobyIsReady)
                model.took(SampleDay.readyToby)
            }
    }
}

/// One visit, and a moment later one of its steps, with a salon that takes its time.
private struct MotionVisit: View {
    let opening: VisitSheet?
    let step: @MainActor (VisitModel) async -> Void
    @State private var model: VisitModel

    init(detail: VisitDetail, opening: VisitSheet? = nil, step: @escaping @MainActor (VisitModel) async -> Void) {
        let salon = SampleDay.salon()
        salon.takes(.seconds(0.8))
        let session = MotionScenes.newPerson(salons: [DebugScene.sampleSalon], salon: salon)
        self.opening = opening
        self.step = step
        _model = State(initialValue: VisitModel(
            session: session,
            salon: DebugScene.sampleSalon,
            visitId: detail.visit.id,
            detail: detail
        ))
    }

    var body: some View {
        NavigationStack {
            VisitView(model: model, zone: SampleDay.location.timeZone, staff: SampleDay.staff, opening: opening)
        }
        .task {
            try? await Task.sleep(for: .seconds(3))
            await step(model)
        }
    }
}

/// Signs a new person in the way the app does, with the keyboard up, so a video
/// shows how the first page really arrives.
private struct MotionFirstSignIn: View {
    @State private var session = MotionScenes.newPerson(invitations: [DebugScene.sampleInvitation], phase: .signedOut)

    var body: some View {
        SessionView(session: session)
            .task {
                try? await Task.sleep(for: .seconds(2.5))
                let person = DebugScene.person(invitations: [DebugScene.sampleInvitation])
                session.signedIn(SignedIn(token: "scene-token", person: person))
            }
    }
}
#endif
