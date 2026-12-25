#if DEBUG
import SwiftUI

/// The (i) of a screen, closed and open, with made-up words.
@MainActor
enum InfoScenes {
    static let all: [String: () -> AnyView] = [
        "infoButton": { AnyView(page(isOpen: false)) },
        "infoOpen": { AnyView(page(isOpen: true)) },
    ]

    private static func page(isOpen: Bool) -> some View {
        NavigationStack {
            Palette.screen.color
                .ignoresSafeArea()
                .navigationTitle(Text(verbatim: "Full groom"))
                .toolbar { ToolbarItem(placement: .primaryAction) { InfoButton(sample, isOpen: isOpen) } }
        }
    }

    private static let sample = ScreenInfo(title: "About this service", items: [
        .init(head: "Prices", text: "Leave a size empty when you do not offer it. Write a second price when it depends on the coat."),
        .init(head: "Minutes", text: "These minutes are a start. Change them to how long you take."),
    ])
}
#endif
