import Network
import SwiftUI
import UIKit.UIGestureRecognizerSubclass

/// On a phone the staff share, goes back to the names after five minutes
/// without a touch, also when the phone slept meanwhile.
struct LeavesWhenIdle: ViewModifier {
    let session: Session
    @Environment(\.scenePhase) private var scenePhase

    private var isWatched: Bool { session.isShared && session.person != nil }

    func body(content: Content) -> some View {
        content
            .background {
                if isWatched { TouchWatch(onTouch: touched) }
            }
            .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidChangeNotification)) { _ in touched() }
            .onReceive(NotificationCenter.default.publisher(for: UITextView.textDidChangeNotification)) { _ in touched() }
            .task(id: isWatched) {
                while isWatched, !Task.isCancelled {
                    look()
                    try? await Task.sleep(for: .seconds(10))
                }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { look() }
            }
    }

    private func look() {
        guard isWatched, session.isLeftAlone else { return }
        Task { await session.switchPerson() }
    }

    private func touched() {
        guard isWatched else { return }
        // The first touch after a long absence belongs to whoever is next.
        if session.isLeftAlone { look() } else { session.touched() }
    }
}

/// Sees every touch in the app's window and takes none of them.
private struct TouchWatch: UIViewRepresentable {
    let onTouch: () -> Void

    func makeUIView(context: Context) -> Anchor { Anchor() }

    func updateUIView(_ view: Anchor, context: Context) { view.onTouch = onTouch }

    static func dismantleUIView(_ view: Anchor, coordinator: ()) { view.stop() }

    final class Anchor: UIView {
        var onTouch: () -> Void = {}
        private var watch: Watch?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            stop()
            guard let window else { return }
            let watch = Watch { [weak self] in self?.onTouch() }
            window.addGestureRecognizer(watch)
            self.watch = watch
        }

        func stop() {
            if let watch { watch.view?.removeGestureRecognizer(watch) }
            watch = nil
        }
    }

    final class Watch: UIGestureRecognizer {
        private let onTouch: () -> Void

        init(onTouch: @escaping () -> Void) {
            self.onTouch = onTouch
            super.init(target: nil, action: nil)
            cancelsTouchesInView = false
            delaysTouchesEnded = false
        }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            onTouch()
            state = .failed
        }
    }
}

/// Says each time the phone has a connection again.
enum Connection {
    static func returns() -> AsyncStream<Void> {
        AsyncStream { continuation in
            let monitor = NWPathMonitor()
            monitor.pathUpdateHandler = { path in
                if path.status == .satisfied { continuation.yield() }
            }
            continuation.onTermination = { _ in monitor.cancel() }
            monitor.start(queue: DispatchQueue(label: "com.velanigroom.connection"))
        }
    }
}
