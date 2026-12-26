import SwiftUI

/// A phone the staff share, with nobody in it: the salon, its people, and then
/// the PIN of whoever was tapped.
struct ChooserView: View {
    let session: Session
    let place: SharedPlace
    @State private var model: ChooserModel

    init(session: Session, place: SharedPlace, model: ChooserModel? = nil) {
        self.session = session
        self.place = place
        _model = State(initialValue: model ?? ChooserModel(session: session))
    }

    var body: some View {
        if let person = model.chosen {
            if person.hasPin {
                EnterPinView(model: model, person: person)
            } else {
                noPin(person)
            }
        } else {
            names
        }
    }

    private var names: some View {
        EntryPage(title: Text("Who is working?"), text: Text(verbatim: place.businessName)) {
            RowCard {
                ForEach(place.staff) { person in
                    if person != place.staff.first { EntryDivider() }
                    Button {
                        model.choose(person)
                    } label: {
                        HStack(spacing: Metrics.space12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: person.name)
                                    .font(.title3.weight(.semibold))
                                    .foregroundStyle(Palette.text.color)
                                if model.isLocked(person) {
                                    Text("Locked for now")
                                        .font(.subheadline)
                                        .foregroundStyle(Palette.secondaryText.color)
                                }
                            }
                            .multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                            RowArrow()
                        }
                        .padding(.horizontal, Metrics.space16)
                        .padding(.vertical, Metrics.space12)
                        .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
                        .contentShape(Rectangle())
                        .accessibilityElement(children: .combine)
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
            TextAction("Sign in with email") { session.openSignIn(toMakePin: false) }
        }
    }

    private func noPin(_ person: StaffName) -> some View {
        EntryPage(
            title: Text(verbatim: person.name),
            text: Text("You have no PIN yet. Sign in once with your own email, and then choose it.")
        ) {
            VStack(spacing: Metrics.space8) {
                Button("Make my PIN") { model.makePin() }
                    .buttonStyle(.primary)
                LinkButton("Someone else") { Task { await model.back() } }
            }
        }
    }
}

/// Four digits on a big keypad.
private struct EnterPinView: View {
    let model: ChooserModel
    let person: StaffName

    @State private var isShort = false
    @Environment(\.dynamicTypeSize) private var typeSize

    private var notice: Notice? { model.isChecking ? nil : model.problem?.notice(now: model.now()) }

    /// At the largest text only the first words stand over the keys, while there is something to type.
    private var isBrief: Bool { typeSize.isAccessibilitySize && model.canType }

    var body: some View {
        ScrollView {
            VStack(spacing: isShort ? Metrics.space12 : Metrics.space24) {
                Text(verbatim: person.name)
                    .font(.title)
                    .fontWeight(.bold)
                    .foregroundStyle(Palette.text.color)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                PinMarks(count: model.pin.count)
                if !typeSize.isAccessibilitySize || model.isChecking || notice != nil { status }
                Keypad(isEnabled: model.canType, isShort: isShort) { digit in
                    Task { await model.type(digit) }
                } onErase: {
                    model.erase()
                }
                // At the largest text the rest of the words follow the keys, which stay in reach.
                if isBrief, let notice, !notice.detail.isEmpty {
                    Text(verbatim: notice.detail)
                        .font(.body)
                        .foregroundStyle(Palette.secondaryText.color)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Ways {
                    TextAction("Someone else") { Task { await model.back() } }
                    TextAction("I forgot my PIN") { model.makePin() }
                }
                .disabled(model.isChecking)
            }
            .frame(maxWidth: 360)
            .padding(.horizontal, 20)
            .padding(.vertical, isShort ? Metrics.space8 : Metrics.space24)
            .frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background {
            Surfaces.brand.screen.color
                .onGeometryChange(for: Bool.self) { $0.size.height < 700 } action: { isShort = $0 }
                .ignoresSafeArea()
        }
        .environment(\.surfaces, .brand)
        .announces(notice)
        .sensoryFeedback(.error, trigger: model.cleared)
    }

    /// It keeps its room while it is empty, so the keys stay under the finger.
    /// At the largest text that room would push the keys off the screen.
    private var status: some View {
        ZStack(alignment: .top) {
            if !typeSize.isAccessibilitySize {
                StatusNote(.failed, title: "That PIN is not right.", detail: String(localized: "Five wrong tries in a row lock it for 15 minutes."))
                    .hidden()
            }
            if model.isChecking {
                WorkingLine("Opening the salon")
            } else if let notice {
                StatusNote(.failed, notice: isBrief ? Notice(head: notice.head, detail: "") : notice)
            }
        }
    }
}

/// Four marks that fill as the digits are pressed. Whoever stands beside the desk sees no digit.
private struct PinMarks: View {
    let count: Int
    @ScaledMetric(relativeTo: .title) private var size = 16.0

    var body: some View {
        HStack(spacing: Metrics.space16) {
            ForEach(0..<PIN.length, id: \.self) { index in
                Circle()
                    .strokeBorder(Palette.secondaryText.color, lineWidth: 1.5)
                    .background(Circle().fill(index < count ? Palette.text.color : .clear))
                    .frame(width: min(size, 28), height: min(size, 28))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("PIN")
        .accessibilityValue("\(count) of 4 digits")
    }
}

private struct Keypad: View {
    let isEnabled: Bool
    let isShort: Bool
    let onDigit: (Int) -> Void
    let onErase: () -> Void
    @Environment(\.surfaces) private var surfaces

    var body: some View {
        Grid(horizontalSpacing: Metrics.space12, verticalSpacing: Metrics.space12) {
            ForEach([1, 4, 7], id: \.self) { first in
                GridRow {
                    ForEach(first..<(first + 3), id: \.self) { digit in key(digit) }
                }
            }
            GridRow {
                Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                key(0)
                Button(action: onErase) {
                    Image(systemName: "delete.backward")
                        .font(.title2)
                        .frame(maxWidth: .infinity, minHeight: height)
                        .contentShape(Rectangle())
                }
                .buttonStyle(KeyStyle(fill: .clear))
                .accessibilityLabel("Delete")
            }
        }
        // The keys are large already. Past this they would push each other off the screen.
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .disabled(!isEnabled)
    }

    private var height: CGFloat { isShort ? 58 : 68 }

    private func key(_ digit: Int) -> some View {
        Button { onDigit(digit) } label: {
            Text(verbatim: String(digit))
                .font(.title.weight(.medium))
                .monospacedDigit()
                .frame(maxWidth: .infinity, minHeight: height)
                .contentShape(Rectangle())
        }
        .buttonStyle(KeyStyle(fill: surfaces.card.color))
    }
}

private struct KeyStyle: ButtonStyle {
    let fill: Color
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(isEnabled ? Palette.text.color : Palette.onFill.color)
            .background(
                configuration.isPressed ? Palette.fill.color : fill,
                in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous)
            )
    }
}
