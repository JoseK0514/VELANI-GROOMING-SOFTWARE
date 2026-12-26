import SwiftUI
import UIKit

/// Turns the lock on and off, on the account's page.
struct LockSetting: View {
    let session: Session
    @Environment(AppLock.self) private var lock: AppLock?
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let lock, lock.isOffered {
            let name = lock.biometry.kind.name
            VStack(alignment: .leading, spacing: Metrics.space8) {
                RowCard {
                    SwitchRow(
                        title: String(localized: "Open with \(name)"),
                        isOn: Binding(get: { lock.isOn }, set: { on in Task { await lock.turn(on) } })
                    )
                    .disabled(lock.isChecking)
                }
                if let refusal = lock.refusal {
                    VStack(alignment: .leading, spacing: 0) {
                        StatusNote(.failed, notice: refusal.notice(name))
                        if refusal == .denied || refusal == .notSetUp {
                            Button {
                                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                            } label: {
                                Text("Open Settings").font(.body.weight(.semibold)).fingerRoom()
                            }
                            .tint(Palette.accentText.color)
                        }
                    }
                    .padding(.horizontal, Metrics.space4)
                    .announces(refusal.notice(name))
                } else {
                    Text("PomBop closes when you leave it. \(name) or this iPhone's passcode opens it again.")
                        .font(.footnote)
                        .foregroundStyle(Palette.secondaryText.color)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, Metrics.space4)
                }
            }
            .onDisappear { lock.forgetRefusal() }
        }
    }
}

extension AppLock.Refusal {
    func notice(_ name: String) -> Notice {
        switch self {
        case .notSetUp:
            Notice(
                head: String(localized: "\(name) is not set up on this iPhone."),
                detail: String(localized: "Set it up in Settings, and then turn this on.")
            )
        case .denied:
            Notice(
                head: String(localized: "\(name) is turned off for PomBop."),
                detail: String(localized: "Allow it in Settings, and then turn this on.")
            )
        case .failed:
            Notice(head: String(localized: "Not turned on."), detail: String(localized: "This iPhone did not recognize you. Try again."))
        case .impossible:
            Notice(head: String(localized: "Not turned on."), detail: String(localized: "This iPhone has no passcode. Set one in Settings first."))
        }
    }
}

/// What stands over the app while it is locked, and in the app switcher.
struct LockView: View {
    let lock: AppLock
    let session: Session

    var body: some View {
        if lock.isShut {
            EntryPage(title: Text("PomBop is locked"), text: text) {
                VStack(spacing: Metrics.space8) {
                    if lock.isChecking {
                        WorkingLine("Checking")
                    } else if lock.problem != .impossible {
                        Button("Unlock") { Task { await lock.unlock() } }
                            .buttonStyle(.primary)
                    }
                    SignOutButton(session: session)
                        .frame(minHeight: Metrics.minimumTarget)
                }
            }
        } else {
            StartingView(isQuiet: true)
        }
    }

    private var text: Text {
        switch lock.problem {
        case .failed: Text("This iPhone did not recognize you. Try again.")
        case .impossible: Text("This iPhone has no passcode anymore, so it cannot tell who you are. Sign out and sign in again.")
        case nil: Text("Use \(lock.biometry.kind.name) or this iPhone's passcode.")
        }
    }
}

/// Puts the lock in a window of its own, over every sheet and menu of the app.
/// It listens to the phone itself, because the picture for the app switcher is
/// taken right after the app is told that it is being left.
struct LockWindow: UIViewRepresentable {
    let lock: AppLock
    let session: Session
    /// Read here, so the window follows each change.
    let isShown: Bool

    func makeUIView(context: Context) -> Anchor { Anchor(lock: lock, session: session) }

    func updateUIView(_ view: Anchor, context: Context) { view.follow() }

    static func dismantleUIView(_ view: Anchor, coordinator: ()) { view.end() }

    final class Anchor: UIView {
        private let lock: AppLock
        private let session: Session
        private var cover: UIWindow?
        private var isListening = false

        init(lock: AppLock, session: Session) {
            self.lock = lock
            self.session = session
            super.init(frame: .zero)
            isUserInteractionEnabled = false
            isHidden = true
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            if !isListening {
                isListening = true
                let center = NotificationCenter.default
                center.addObserver(self, selector: #selector(covers), name: UIApplication.willResignActiveNotification, object: nil)
                center.addObserver(self, selector: #selector(leaves), name: UIApplication.didEnterBackgroundNotification, object: nil)
                center.addObserver(self, selector: #selector(returns), name: UIApplication.didBecomeActiveNotification, object: nil)
            }
            follow()
            // The app may be in front already when this is put in place.
            if UIApplication.shared.applicationState == .active { returns() }
        }

        func end() {
            NotificationCenter.default.removeObserver(self)
            cover?.isHidden = true
            cover = nil
        }

        @objc private func covers() {
            lock.cover()
            follow()
        }

        @objc private func leaves() {
            lock.left()
            follow()
        }

        @objc private func returns() {
            Task {
                await lock.returned()
                follow()
            }
            follow()
        }

        func follow() {
            guard lock.showsCover else {
                cover?.isHidden = true
                return
            }
            if cover == nil, let scene = window?.windowScene {
                let made = UIWindow(windowScene: scene)
                made.windowLevel = .alert + 1
                let root = UIHostingController(rootView: LockView(lock: lock, session: session).tint(Palette.accentText.color))
                root.view.accessibilityViewIsModal = true
                made.rootViewController = root
                cover = made
            }
            guard let cover, cover.isHidden else { return }
            // The keyboard is not part of the app's windows, so it has to be put away.
            window?.endEditing(true)
            cover.isHidden = false
        }
    }
}
