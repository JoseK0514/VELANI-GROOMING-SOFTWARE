import SwiftUI

/// The salon's settings, as rows in More, grouped in plain words. A groomer sees only their own work.
struct SetupSections: View {
    let session: Session
    let salon: Membership

    private var model: SetupModel { .shared(session, salon) }
    private var isOffice: Bool { salon.roles.owner || salon.roles.frontDesk }

    var body: some View {
        SetupGroup(title: isOffice ? String(localized: "Your salon") : String(localized: "Your work")) {
            RowCard {
                if isOffice {
                    NavigationLink {
                        DayMoneyView(session: session, salon: salon)
                    } label: {
                        SetupRow(title: String(localized: "Day's money"))
                    }
                    .buttonStyle(RowPressStyle())
                    ForEach(SetupPlace.allCases, id: \.self) { place in
                        EntryDivider()
                        NavigationLink {
                            SetupPlaceView(model: model, place: place)
                        } label: {
                            SetupRow(title: place.title, side: place.side(model))
                        }
                        .buttonStyle(RowPressStyle())
                    }
                } else {
                    NavigationLink {
                        MemberPage(model: model, memberId: salon.memberId)
                    } label: {
                        SetupRow(title: String(localized: "Shifts, services and days off"))
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
        }
        .task { if isOffice { await model.load() } }
    }
}

/// What a new salon still needs before its first booking, under the title of
/// Today. Only an owner sees it. A person who saw the steps unfinished sees the
/// last one done too, and then they fold away.
struct SetupSteps<Header: View>: View {
    let session: Session
    let salon: Membership
    /// What stands above it. It stays when the list goes, so finishing the last
    /// step does not close the page it is on.
    @ViewBuilder let header: Header

    /// Whether Today is in front, and not under a page it opened.
    @State private var isInFront = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var model: SetupModel { .shared(session, salon) }

    var body: some View {
        let steps = model.steps
        VStack(alignment: .leading, spacing: 0) {
            header
            if let steps {
                SetupGroup(title: String(localized: "Before your first booking")) {
                    RowCard {
                        ForEach(SetupStep.allCases) { step in
                            if step != SetupStep.allCases.first { EntryDivider() }
                            NavigationLink(value: step) { StepRow(step: step, gap: steps.gap(step)) }
                                .buttonStyle(RowPressStyle())
                        }
                    }
                }
                .padding(.top, Metrics.space24)
                .transition(.room)
            }
        }
        .navigationDestination(for: SetupStep.self) { step in
            SetupPlaceView(model: model, place: step.place)
        }
        .onAppear { isInFront = true }
        .onDisappear { isInFront = false }
        .task(id: salon) {
            guard salon.roles.owner, model.progress?.isDone != true else { return }
            await model.load()
        }
        .onChange(of: steps == nil, initial: true) { _, isGone in
            if !isGone { model.sawSteps() }
        }
        // They are all shown done where the person can see it, and what is below then closes up.
        .task(id: isInFront && steps?.isDone == true) {
            guard isInFront, steps?.isDone == true else { return }
            try? await Task.sleep(for: .seconds(Motion.confirmationHold))
            guard !Task.isCancelled else { return }
            withAnimation((reduceMotion ? Motion.fade : Motion.row).animation) { model.closeSteps() }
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
        .accessibilityValue(gap == nil ? Text("Finished") : Text("Not finished"))
    }
}
