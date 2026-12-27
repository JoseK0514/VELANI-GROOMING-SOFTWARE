#if DEBUG
import SwiftUI

/// A debug-only catalog of the design system: each part in each of its states.
/// It is how a change to a shared part gets looked at before any screen uses it.
///
/// Launch with `-galleryPage 1` or `-galleryPage 2` to open another page.
struct DesignGallery: View {
    @State private var page = UserDefaults.standard.integer(forKey: "galleryPage")

    var body: some View {
        TabView(selection: $page) {
            Tab(value: 0) {
                NavigationStack { ControlsPage() }
            } label: {
                Label { Text(verbatim: "Controls") } icon: { Image(systemName: "hand.tap") }
            }
            Tab(value: 1) {
                NavigationStack { RowsPage() }
            } label: {
                Label { Text(verbatim: "Rows") } icon: { Image(systemName: "list.bullet") }
            }
            Tab(value: 2) {
                NavigationStack { EmptyPage() }
            } label: {
                Label { Text(verbatim: "Empty") } icon: { Image(systemName: "dog") }
            }
        }
    }
}

private struct ControlsPage: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Metrics.space24) {
                GalleryGroup(name: "Main action, ready to tap") {
                    Button("Check in") {}
                        .buttonStyle(.primary)
                }
                GalleryGroup(name: "Main action, not available yet") {
                    Button("Check in") {}
                        .buttonStyle(.primary)
                        .disabled(true)
                }
                GalleryGroup(name: "Action that removes or cancels something") {
                    Button("Mark as no-show") {}
                        .buttonStyle(.primaryDestructive)
                }
                GalleryGroup(name: "Way out") {
                    Button("Cancel") {}
                        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget)
                }
                GalleryGroup(name: "A change was sent") {
                    StatusNote(.working, title: "Saving")
                }
                GalleryGroup(name: "The server confirmed it") {
                    StatusNote(.done, title: "Saved")
                }
                GalleryGroup(name: "It did not go through") {
                    StatusNote(
                        .failed,
                        title: "Not saved.",
                        detail: String(localized: "Check in"),
                        actionTitle: "Try again",
                        action: {}
                    )
                }
                GalleryGroup(name: "Choices in a list") {
                    RowCard {
                        PickRow(title: "Matting", picksSeveral: true, value: "$15.00", isChosen: true) {}
                        EntryDivider()
                        PickRow(title: "De-shedding", picksSeveral: true, value: "$10.00", isChosen: false) {}
                    }
                }
                GalleryGroup(name: "An amount inside a quoted range") {
                    EntryCard {
                        AmountStepper(
                            title: "Full groom",
                            note: "Quoted $45.00 to $60.00",
                            value: "$45.00",
                            canLower: false,
                            canRaise: true,
                            lower: {},
                            raise: {}
                        )
                    }
                }
                GalleryGroup(name: "Two people changed the same visit") {
                    StatusNote(
                        .review,
                        title: "Needs review.",
                        detail: String(localized: "Kiara already marked Max ready at 10:42 AM."),
                        actionTitle: "See change",
                        action: {}
                    )
                }
            }
            .padding(Metrics.space16)
        }
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: "Controls"))
    }
}

private struct RowsPage: View {
    private let readySince = Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 24, hour: 10, minute: 15)) ?? .now

    var body: some View {
        List {
            Section {
                NavigationLink {
                    Text(verbatim: "Kiwi")
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: "Kiwi")
                            .font(.headline)
                        Text(verbatim: "Pedro Santos")
                            .foregroundStyle(Palette.secondaryText.color)
                        Text("Ready since \(DayWords.clock(readySince, in: .current))")
                            .foregroundStyle(Palette.positive.color)
                    }
                    .font(.subheadline)
                }
            } header: {
                Text("Ready for pickup")
            }
            .headerProminence(.increased)

            Section {
                Label {
                    Text("Nervous around the dryer")
                } icon: {
                    Image(systemName: "exclamationmark.triangle")
                        .foregroundStyle(Palette.caution.color)
                }
            }

            Section {
                FactRow(label: "Breed", value: "Goldendoodle")
                FactRow(label: "Service", value: String(localized: "Full groom"))
                FactRow(label: "Estimate", value: "$85–$110")
            } header: {
                Text("Visit")
            }
            .headerProminence(.increased)
        }
        .navigationTitle(Text(verbatim: "Rows"))
    }
}

private struct EmptyPage: View {
    private let query = "zzz"

    var body: some View {
        ContentUnavailableView {
            Label {
                Text("No client matches “\(query)”")
            } icon: {
                Image(systemName: "dog")
            }
        } description: {
            Text("Search by owner, pet or phone.")
        } actions: {
            Button("Add a client") {}
                .frame(minHeight: Metrics.minimumTarget)
        }
        .background(Palette.screen.color)
        .navigationTitle(Text(verbatim: "Empty"))
    }
}

private struct GalleryGroup<Content: View>: View {
    let name: String
    let content: Content

    init(name: String, @ViewBuilder content: () -> Content) {
        self.name = name
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(verbatim: name)
                .font(.footnote)
                .foregroundStyle(Palette.secondaryText.color)
            content
        }
    }
}
#endif
