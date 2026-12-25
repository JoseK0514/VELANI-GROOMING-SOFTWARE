import SwiftUI

/// What a screen's (i) button explains: a title and its short paragraphs.
///
/// A screen keeps its explanations here, in one place, so the page itself
/// shows only what a person fills in or acts on. What went wrong, and what a
/// person must know before a step that cannot be undone, stays on the page.
struct ScreenInfo: Equatable {
    struct Item: Equatable {
        /// What the paragraph is about, usually the name of a field on the screen.
        var head: String?
        let text: String
    }

    let title: String
    let items: [Item]
}

/// The one (i) of a screen. It opens the screen's explanations over the page.
struct InfoButton: View {
    let info: ScreenInfo
    @State private var isOpen = false

    init(_ info: ScreenInfo, isOpen: Bool = false) {
        self.info = info
        _isOpen = State(initialValue: isOpen)
    }

    var body: some View {
        Button { isOpen = true } label: {
            Image(systemName: "info.circle")
                .frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget)
                .contentShape(Rectangle())
        }
        .tint(Palette.accentText.color)
        .accessibilityLabel(info.title)
        .sheet(isPresented: $isOpen) { InfoPage(info: info) }
    }
}

private struct InfoPage: View {
    let info: ScreenInfo
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Metrics.space24) {
                    Text(verbatim: info.title)
                        .font(.title2)
                        .fontWeight(.bold)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(Array(info.items.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: Metrics.space4) {
                            if let head = item.head {
                                Text(verbatim: head)
                                    .font(.headline)
                            }
                            Text(verbatim: item.text)
                                .font(.body)
                                .foregroundStyle(Palette.secondaryText.color)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 640, alignment: .leading)
                .padding(.horizontal, Metrics.space16 + Metrics.space4)
                .padding(.bottom, Metrics.space24)
                .frame(maxWidth: .infinity)
            }
            .background(Palette.screen.color)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Close") { dismiss() }
                        .tint(Palette.accentText.color)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
