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
    ]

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
    @State private var isDone = false
    @Namespace private var rows

    var body: some View {
        MotionStage(title: "Every moment, playing") {
            MotionInstant { SavingLine(working: "Checking in Coco", done: "Coco is checked in", isDone: isDone) }
            groups
            MotionInstant { MotionGone(pet: HomewardPet()) }
            MotionInstant { SettledPet() }
            MotionInstant { FirstBrush() }
        }
        .task {
            try? await Task.sleep(for: .seconds(0.6))
            withAnimation(Motion.row.animation) { isDone = true }
        }
    }

    /// A row travels to its new group, then its line is combed.
    @ViewBuilder
    private var groups: some View {
        Text(verbatim: "In the salon").font(.headline)
        RowCard {
            if !isDone { row("Toby", isReady: false) }
            row("Luna", isReady: false)
        }
        Text(verbatim: "Ready for pickup").font(.headline)
        RowCard {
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
#endif
