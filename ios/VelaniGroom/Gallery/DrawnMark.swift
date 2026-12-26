#if DEBUG
import SwiftUI

/// Tells `scripts/simulator.sh` that the first screen is on the display. With
/// the launch argument `-drawnMark <text>` the app writes that text to `drawn`
/// in its temporary folder once it is active and two frames have been shown.
/// A picture taken after a fixed wait instead catches the empty launch screen
/// whenever the machine is slow.
///
/// With `-keyboard 2` as well, it first opens the keyboard in the second text
/// field from the top of the front screen, and writes the text once the
/// keyboard is up. When that cannot be done it writes so after the text.
struct DrawnMark: ViewModifier {
    @Environment(\.scenePhase) private var scenePhase
    @State private var frames = FrameCounter()

    func body(content: Content) -> some View {
        content.onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active, let mark = UserDefaults.standard.string(forKey: "drawnMark") else { return }
            let field = UserDefaults.standard.integer(forKey: "keyboard")
            let menu = UserDefaults.standard.integer(forKey: "menu")
            frames.count(2) {
                Task {
                    if field > 0, await !SceneKeyboard().open(field: field) { return Self.write("\(mark) without a keyboard") }
                    if menu > 0, await !SceneMenu().open(menu) { return Self.write("\(mark) without a menu") }
                    Self.write(mark)
                }
            }
        }
    }

    private static func write(_ mark: String) {
        let file = FileManager.default.temporaryDirectory.appending(path: "drawn")
        try? Data(mark.utf8).write(to: file, options: .atomic)
    }
}

/// Opens the keyboard in one field of whatever is on the screen, as a tap would,
/// so no scene needs its own code for it.
@MainActor
private final class SceneKeyboard {
    private var isUp = false

    /// Waits for the field, because a sheet may still be opening, and then for the keyboard.
    func open(field number: Int) async -> Bool {
        let watcher = NotificationCenter.default.addObserver(
            forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.isUp = true }
        }
        defer { NotificationCenter.default.removeObserver(watcher) }
        guard await wait({ self.fields.count >= number }) else { return false }
        // The front screen has come to rest before the field is asked to type.
        try? await Task.sleep(for: .seconds(1))
        guard fields.count >= number else { return false }
        fields[number - 1].becomeFirstResponder()
        return await wait { self.isUp }
    }

    /// The text fields of the front screen, from top to bottom.
    private var fields: [UIView] {
        frontViews { $0 is UITextField || ($0 as? UITextView)?.isEditable == true }
    }
}

/// Opens one menu of whatever is on the screen, as a tap would.
@MainActor
private struct SceneMenu {
    func open(_ number: Int) async -> Bool {
        guard await wait({ menus.count >= number }) else { return false }
        // What the page reads has arrived, so the rows no longer move.
        try? await Task.sleep(for: .seconds(1))
        guard menus.count >= number, let menu = menus[number - 1] as? UIControl else { return false }
        menu.performPrimaryAction()
        return true
    }

    private var menus: [UIView] {
        frontViews { ($0 as? UIControl)?.showsMenuAsPrimaryAction == true }
    }
}

@MainActor
private func wait(_ isReady: () -> Bool) async -> Bool {
    for _ in 0..<150 {
        if isReady() { return true }
        try? await Task.sleep(for: .milliseconds(100))
    }
    return false
}

/// The views of one kind on the front screen, from top to bottom.
@MainActor
private func frontViews(_ isWanted: (UIView) -> Bool) -> [UIView] {
    let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
    guard var front = windows.first?.rootViewController else { return [] }
    while let next = front.presentedViewController { front = next }
    func found(in view: UIView) -> [UIView] {
        if view.isHidden { return [] }
        if isWanted(view) { return [view] }
        return view.subviews.flatMap { found(in: $0) }
    }
    func top(of view: UIView) -> CGFloat { view.convert(view.bounds, to: nil).minY }
    return found(in: front.view).sorted { top(of: $0) < top(of: $1) }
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
