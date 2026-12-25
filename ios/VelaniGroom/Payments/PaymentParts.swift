import SwiftUI

/// Said once the server confirmed it: a check draws itself beside what was saved.
struct DoneNote: View {
    let notice: Notice

    @State private var ring: CGFloat = 0
    @State private var tick: CGFloat = 0
    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 20
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            ZStack {
                Circle()
                    .trim(from: 0, to: ring)
                    .stroke(style: line)
                    .rotationEffect(.degrees(-90))
                Tick()
                    .trim(from: 0, to: tick)
                    .stroke(style: line)
            }
            .foregroundStyle(Palette.positive.color)
            .frame(width: size, height: size)
            .alignmentGuide(.firstTextBaseline) { [size] mark in mark[.bottom] - size * 0.2 }
            .accessibilityHidden(true)
            text
                .font(.body)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .onAppear {
            guard !reduceMotion else {
                ring = 1
                tick = 1
                return
            }
            withAnimation(.easeOut(duration: 0.3)) { ring = 1 }
            withAnimation(.easeOut(duration: 0.22).delay(0.24)) { tick = 1 }
        }
    }

    private var line: StrokeStyle { StrokeStyle(lineWidth: size * 0.09, lineCap: .round, lineJoin: .round) }

    private var text: Text {
        let head = Text(verbatim: notice.head).fontWeight(.semibold).foregroundStyle(Palette.text.color)
        return Text("\(head) \(Text(verbatim: notice.detail).foregroundStyle(Palette.secondaryText.color))")
    }

    private struct Tick: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.width * 0.29, y: rect.height * 0.52))
                path.addLine(to: CGPoint(x: rect.width * 0.44, y: rect.height * 0.67))
                path.addLine(to: CGPoint(x: rect.width * 0.73, y: rect.height * 0.35))
            }
        }
    }
}

/// Shows a row that was just saved coming into its place.
struct Arriving: ViewModifier {
    let isNew: Bool

    @State private var arrivals = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .keyframeAnimator(initialValue: 1.0, trigger: arrivals) { [reduceMotion] row, value in
                row
                    .opacity(value)
                    .offset(y: reduceMotion ? 0 : (1 - value) * 10)
            } keyframes: { _ in
                KeyframeTrack {
                    MoveKeyframe(0.0)
                    CubicKeyframe(1.0, duration: 0.36)
                }
            }
            .onChange(of: isNew) { _, isNew in
                if isNew { arrivals += 1 }
            }
    }
}

/// Smooth moves for what opens, closes and changes places. With Reduce Motion things only fade.
struct Settling<Value: Equatable>: ViewModifier {
    let value: Value

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.animation(reduceMotion ? .easeOut(duration: 0.15) : .snappy(duration: 0.28), value: value)
    }
}

extension EnvironmentValues {
    /// Opens a money sheet at its end, for a picture of what is below the first screen.
    @Entry var moneySheetStartsAtEnd = false
}

extension View {
    func settles<Value: Equatable>(with value: Value) -> some View {
        modifier(Settling(value: value))
    }

    /// Closes the keyboard. The number pad has no key for it.
    func closesKeyboard() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}

/// An amount of money typed on one line.
struct AmountField: View {
    let label: LocalizedStringKey
    @Binding var text: String
    var prompt = ""
    var problem: String?

    @FocusState private var isFocused: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Chosen by text size and not by width, so typing never moves the field and closes the keyboard.
            let line = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: Metrics.space4))
                : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Metrics.space16))
            line {
                name
                if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                value
            }
            .padding(.vertical, Metrics.space12)
            if let problem {
                Text(verbatim: problem)
                    .font(.subheadline)
                    .foregroundStyle(Palette.danger.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.bottom, Metrics.space12)
                    .transition(.opacity)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture { isFocused = true }
        .onChange(of: isFocused) { _, isFocused in
            // The whole amount is chosen, so typing replaces it.
            guard isFocused else { return }
            Task { @MainActor in
                UIApplication.shared.sendAction(#selector(UIResponder.selectAll(_:)), to: nil, from: nil, for: nil)
            }
        }
        .settles(with: problem)
    }

    private var name: some View {
        Text(label)
            .font(.body)
            .foregroundStyle(Palette.text.color)
            .accessibilityHidden(true)
    }

    private var value: some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text(verbatim: "$")
                .foregroundStyle(text.isEmpty ? Palette.secondaryText.color : Palette.text.color)
                .accessibilityHidden(true)
            // The field alone stays as wide as its prompt, which leaves a gap after the dollar sign.
            Text(verbatim: [text, prompt, "0"].first { !$0.isEmpty } ?? "0")
                .lineLimit(1)
                .padding(.leading, Metrics.space4)
                .hidden()
                .overlay {
                    TextField(label, text: $text, prompt: Text(verbatim: prompt).foregroundStyle(Palette.secondaryText.color))
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.trailing)
                        .foregroundStyle(Palette.text.color)
                        .focused($isFocused)
                        .accessibilityHint(Text(verbatim: problem ?? ""))
                }
        }
        .font(.body)
        .monospacedDigit()
    }
}

struct ChoiceOption<ID: Hashable>: Identifiable {
    let id: ID
    let title: String
}

/// A choice that stays on one line until it is opened.
struct ChoiceRow<ID: Hashable>: View {
    let label: LocalizedStringKey
    let options: [ChoiceOption<ID>]
    let chosen: ID?
    let choose: (ID) -> Void

    var body: some View {
        Menu {
            ForEach(options) { option in
                Button {
                    choose(option.id)
                } label: {
                    if option.id == chosen {
                        Label {
                            Text(verbatim: option.title)
                        } icon: {
                            Image(systemName: "checkmark")
                        }
                    } else {
                        Text(verbatim: option.title)
                    }
                }
            }
        } label: {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                    name
                    Spacer(minLength: 0)
                    value
                }
                VStack(alignment: .leading, spacing: Metrics.space4) {
                    name
                    value
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space12)
            .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(label))
        .accessibilityValue(Text(verbatim: title))
    }

    private var title: String {
        options.first { $0.id == chosen }?.title ?? String(localized: "Choose")
    }

    private var name: some View {
        Text(label)
            .font(.body)
            .foregroundStyle(Palette.text.color)
    }

    private var value: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space4) {
            Text(verbatim: title)
                .font(.body)
            Image(systemName: "chevron.up.chevron.down")
                .font(.footnote.weight(.semibold))
        }
        .foregroundStyle(Palette.accentText.color)
    }
}
