import SwiftUI

/// The salon's settings, as rows in More, grouped in plain words. A groomer sees only their own work.
struct SetupSections: View {
    let session: Session
    let salon: Membership

    private var model: SetupModel { .shared(session, salon) }

    var body: some View {
        if salon.roles.owner || salon.roles.frontDesk {
            Section("Your salon") {
                ForEach(SetupPlace.allCases, id: \.self) { place in
                    NavigationLink {
                        SetupPlaceView(model: model, place: place)
                    } label: {
                        LabeledContent {
                            if let side = place.side(model) {
                                Text(verbatim: side)
                                    .monospacedDigit()
                            }
                        } label: {
                            Text(verbatim: place.title)
                        }
                    }
                    // A modifier on the section would run once for every row.
                    .task { if place == .salon { await model.load() } }
                }
            }
            .headerProminence(.increased)
        } else {
            Section("Your work") {
                NavigationLink("Shifts, services and days off") {
                    MemberPage(model: model, memberId: salon.memberId)
                }
            }
            .headerProminence(.increased)
        }
    }
}

/// What a new salon still needs before its first booking, under the title of
/// Today. It goes away once the server has all of it, and only an owner sees it.
struct SetupSteps<Header: View>: View {
    let session: Session
    let salon: Membership
    /// What stands above it. It stays when the list goes, so finishing the last
    /// step does not close the page it is on.
    @ViewBuilder let header: Header

    private var model: SetupModel { .shared(session, salon) }

    private var progress: SetupProgress? {
        guard let progress = model.progress, !progress.isDone else { return nil }
        return progress
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            if let progress {
                SetupGroup(title: String(localized: "Before your first booking")) {
                    RowCard {
                        ForEach(SetupStep.allCases) { step in
                            if step != SetupStep.allCases.first { EntryDivider() }
                            NavigationLink(value: step) { StepRow(step: step, gap: progress.gap(step)) }
                                .buttonStyle(RowPressStyle())
                        }
                    }
                }
                .padding(.top, Metrics.space24)
                .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: progress)
        .navigationDestination(for: SetupStep.self) { step in
            SetupPlaceView(model: model, place: step.place)
        }
        .task(id: salon) {
            if salon.roles.owner, model.progress?.isDone != true { await model.load() }
        }
    }
}

private extension SetupStep {
    var place: SetupPlace {
        switch self {
        case .hours: .hours
        case .services: .services
        case .team: .team
        }
    }
}

private struct StepRow: View {
    let step: SetupStep
    let gap: SetupGap?

    var body: some View {
        HStack(alignment: .center, spacing: Metrics.space12) {
            Image(systemName: gap == nil ? "checkmark.circle.fill" : "circle")
                .font(.title3)
                .foregroundStyle(gap == nil ? Palette.positive.color : Palette.secondaryText.color)
                .contentTransition(.opacity)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: step.title)
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                if let text = gap?.text {
                    Text(verbatim: text)
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            RowArrow()
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityValue(gap == nil ? Text("Done") : Text(verbatim: ""))
    }
}
