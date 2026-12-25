#if DEBUG
import SwiftUI

/// Tells `scripts/simulator.sh` that the first screen is on the display. With
/// the launch argument `-drawnMark <text>` the app writes that text to `drawn`
/// in its temporary folder once it is active and two frames have been shown.
/// A picture taken after a fixed wait instead catches the empty launch screen
/// whenever the machine is slow.
struct DrawnMark: ViewModifier {
    @Environment(\.scenePhase) private var scenePhase
    @State private var frames = FrameCounter()

    func body(content: Content) -> some View {
        content.onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active, let mark = UserDefaults.standard.string(forKey: "drawnMark") else { return }
            frames.count(2) {
                let file = FileManager.default.temporaryDirectory.appending(path: "drawn")
                try? Data(mark.utf8).write(to: file, options: .atomic)
            }
        }
    }
}

/// Calls back once the display has shown a number of frames.
@MainActor
private final class FrameCounter: NSObject {
    private var link: CADisplayLink?
    private var left = 0
    private var done: () -> Void = {}

    func count(_ frames: Int, then done: @escaping () -> Void) {
        guard link == nil else { return }
        left = frames
        self.done = done
        link = CADisplayLink(target: self, selector: #selector(shown))
        link?.add(to: .main, forMode: .common)
    }

    @objc private func shown() {
        left -= 1
        guard left <= 0 else { return }
        link?.invalidate()
        link = nil
        done()
    }
}
#endif
