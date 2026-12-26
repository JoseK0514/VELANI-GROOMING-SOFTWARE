import SwiftUI

/// The person's own PIN in one salon.
struct MyPinView: View {
    let session: Session
    let salon: Membership
    @State private var model: PinModel
    private let loads: Bool

    init(session: Session, salon: Membership, model: PinModel? = nil) {
        self.session = session
        self.salon = salon
        self.loads = model == nil
        _model = State(initialValue: model ?? PinModel(session: session, businessId: salon.businessId))
    }

    private var notice: Notice? { model.working == nil ? model.trouble?.notice : nil }

    var body: some View {
        AccountPage(
            title: String(localized: "My PIN"),
            failure: model.failure,
            isRead: model.hasPin != nil,
            onRetry: { await model.load() },
            notice: notice
        ) {
            AccountText(
                model.hasPin == true
                    ? String(localized: "It opens \(salon.businessName) on the devices your salon shares. A new one replaces it.")
                    : String(localized: "It opens \(salon.businessName) on the devices your salon shares, and nothing else.")
            )
            if model.saved == .savingPin {
                DoneNote(notice: Notice(
                    head: String(localized: "PIN saved."),
                    detail: String(localized: "Use it on any device your salon shares.")
                ))
                .padding(.horizontal, Metrics.space4)
            } else {
                NewPinField(model: model)
                if let notice {
                    StatusNote(.failed, notice: notice)
                        .padding(.horizontal, Metrics.space4)
                        .comesIntoView(as: EntryPart.notice)
                }
                if model.working != nil {
                    WorkingLine("Saving the PIN")
                } else {
                    Button("Save PIN") { Task { await model.save() } }
                        .buttonStyle(.primary)
                        .disabled(!model.canSave)
                }
            }
        }
        .task { if loads { await model.load() } }
        .confirmsIdentity(model.gate)
    }
}

/// On a shared phone, for whoever came in with their email to make a PIN. Saving it opens the salon with it.
struct MakePinView: View {
    let session: Session
    let salon: Membership
    @State private var model: PinModel

    init(session: Session, salon: Membership, model: PinModel? = nil) {
        self.session = session
        self.salon = salon
        _model = State(initialValue: model ?? PinModel(session: session, businessId: salon.businessId))
    }

    private var notice: Notice? { model.working == nil ? model.trouble?.notice : nil }

    var body: some View {
        EntryPage(
            title: Text("Choose your PIN"),
            text: Text("From now on you open \(salon.businessName) on this device with your name and these four digits."),
            notice: notice
        ) {
            NewPinField(model: model)
            if let notice {
                StatusNote(.failed, notice: notice)
                    .padding(.horizontal, Metrics.space4)
                    .comesIntoView(as: EntryPart.notice)
            }
            VStack(spacing: Metrics.space8) {
                if model.working != nil {
                    WorkingLine("Saving the PIN")
                } else {
                    Button("Save and open") { Task { await save() } }
                        .buttonStyle(.primary)
                        .disabled(!model.canSave)
                }
                LinkButton("Back to the names") { Task { await session.switchPerson() } }
                    .disabled(model.isBusy)
            }
        }
        .announces(notice)
        .motion(Motion.noticeIn, value: notice)
        .confirmsIdentity(model.gate)
    }

    private func save() async {
        if await model.save() { await session.enterWithPin(memberId: salon.memberId, pin: model.pin) }
    }
}

/// The devices a salon shares among its staff. Only an owner sees them.
struct SharedDevicesView: View {
    let session: Session
    let salon: Membership
    @State private var model: SharingModel
    @State private var isSharing: Bool
    @State private var removing: SharedDevice?
    private let loads: Bool

    init(session: Session, salon: Membership, model: SharingModel? = nil, isSharing: Bool = false) {
        self.session = session
        self.salon = salon
        self.loads = model == nil
        _model = State(initialValue: model ?? SharingModel(session: session, salon: salon))
        _isSharing = State(initialValue: isSharing)
    }

    static var info: ScreenInfo {
        ScreenInfo(title: String(localized: "About shared devices"), items: [
            .init(text: String(localized: "A shared device stays at the salon. It shows the names of your staff, and each person opens it with their own PIN.")),
            .init(text: String(localized: "Each person sees what their role allows and nobody's account. After five minutes without a touch it goes back to the names.")),
            .init(text: String(localized: "Take a device off this list if it is lost. Whoever is in it is signed out at once.")),
        ])
    }

    private var notice: Notice? {
        guard model.working == nil, let trouble = model.trouble, trouble.work == .removing else { return nil }
        return trouble.notice
    }

    var body: some View {
        AccountPage(
            title: String(localized: "Shared devices"),
            info: Self.info,
            failure: model.failure,
            isRead: model.devices != nil,
            onRetry: { await model.load() },
            notice: notice
        ) {
            if let devices = model.devices, !devices.isEmpty {
                RowCard {
                    ForEach(devices) { device in
                        if device != devices.first { EntryDivider() }
                        row(device)
                    }
                }
            } else {
                AccountText(String(localized: "No device is shared yet. Share the one at the front desk, and each person opens it with their own PIN."))
            }
            if let notice {
                VStack(alignment: .leading, spacing: 0) {
                    StatusNote(.failed, notice: notice)
                    Button { Task { await model.load() } } label: {
                        Text("Check the list").font(.body.weight(.semibold)).fingerRoom()
                    }
                    .tint(Palette.accentText.color)
                }
                .padding(.horizontal, Metrics.space4)
                .comesIntoView(as: EntryPart.notice)
            }
            Button("Share this iPhone") {
                model.settle()
                model.pin.reset()
                isSharing = true
            }
            .buttonStyle(.primary)
        }
        .refreshable { await model.load() }
        .task { if loads { await model.load() } }
        .confirmationDialog(
            Text("Remove \(removing?.name ?? "")?"),
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            titleVisibility: .visible,
            presenting: removing
        ) { device in
            Button("Remove", role: .destructive) { Task { await model.remove(device.id) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Whoever is in it is signed out at once, and it stops showing your staff's names.")
        }
        .sheet(isPresented: $isSharing) { ShareSheet(model: model) }
        .confirmsIdentity(model.gate, isOn: !isSharing)
    }

    private func row(_ device: SharedDevice) -> some View {
        OptionsRow(
            title: device.name,
            lines: [
                device.lastUsedAt.map { AccountWords.lastUsed($0, now: .now) } ?? String(localized: "Not used yet"),
                String(localized: "Shared by \(device.authorizedBy)"),
            ],
            working: model.working == .removing && model.removingId == device.id ? String(localized: "Removing it") : nil
        ) {
            Button("Remove", role: .destructive) { removing = device }
        }
        .disabled(model.isBusy)
    }
}

private struct ShareSheet: View {
    let model: SharingModel

    var body: some View {
        SheetPage(
            title: String(localized: "Share this iPhone"),
            text: String(localized: "It goes to the names of your staff, and you are signed out of it. Each person opens it with their own PIN."),
            action: String(localized: "Share this iPhone"),
            canAct: model.canShare,
            working: model.working == .sharing ? AccountWork.sharing.line : nil,
            notice: model.working == nil && model.trouble?.work == .sharing ? model.trouble?.notice : nil,
            onAct: { Task { await model.share() } }
        ) {
            EntryField(
                label: "Name of this device",
                prompt: "Front desk",
                text: Binding(get: { model.name }, set: { model.type(name: String($0.prefix(60))) }),
                focusesOnAppear: true
            )
            if model.needsPin {
                NewPinField(model: model.pin, label: "Your own PIN, to get back in", focusesOnAppear: false)
            }
        }
        .confirmsIdentity(model.gate)
    }
}
