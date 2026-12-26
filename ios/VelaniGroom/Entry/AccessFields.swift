import SwiftUI

/// The fields for what only the person knows: a password, an emailed code and
/// a PIN.

/// A password, with a way to look at it. The phone fills it in from the
/// person's own passwords, and offers a strong one where a new one is chosen.
struct PasswordField: View {
    let label: LocalizedStringKey
    @Binding var text: String
    /// The person is choosing it, so the phone may suggest one.
    var isNew = false
    var focusesOnAppear = false
    /// Raised when the field was emptied for another try. The keyboard comes back to it.
    var refocus = 0
    var onSubmit: () -> Void = {}

    private enum Way: Hashable {
        case hidden, shown
    }

    @State private var isShown = false
    @FocusState private var focus: Way?
    @Environment(\.surfaces) private var surfaces
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // Beside the largest text there is no room for a second word.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(spacing: Metrics.space8))
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(label)
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(Palette.secondaryText.color)
                .padding(.horizontal, Metrics.space4)
                .accessibilityHidden(true)
            layout {
                field
                    .font(.body)
                    .foregroundStyle(Palette.text.color)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit(onSubmit)
                    .accessibilityLabel(Text(label))
                Button {
                    isShown.toggle()
                } label: {
                    Text(isShown ? "Hide" : "Show").fingerRoom(typeSize.isAccessibilitySize ? .leading : .trailing)
                }
                .font(.body)
                .tint(Palette.accentText.color)
                .accessibilityLabel("Show password")
                .accessibilityAddTraits(isShown ? .isSelected : [])
            }
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, typeSize.isAccessibilitySize ? Metrics.space8 : 0)
            .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: .leading)
            .background(surfaces.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .contentShape(Rectangle())
            .onTapGesture { focus = way }
            if isNew {
                Text("At least 10 characters. Several words work well.")
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Metrics.space4)
            }
        }
        .onAppear {
            if focusesOnAppear { focus = way }
        }
        .onChange(of: refocus) { focus = way }
        // The words on screen change place with the dots, and the keyboard stays up.
        .onChange(of: isShown) { old, _ in
            if focus == (old ? .shown : .hidden) { focus = way }
        }
    }

    private var kind: UITextContentType { isNew ? .newPassword : .password }

    private var way: Way { isShown ? .shown : .hidden }

    private var field: some View {
        ZStack {
            // Both stay in place, so the keyboard can move from one to the other.
            SecureField(label, text: $text, prompt: Text(verbatim: ""))
                .textContentType(isShown ? nil : kind)
                .focused($focus, equals: .hidden)
                .opacity(isShown ? 0 : 1)
                .accessibilityHidden(isShown)
                .allowsHitTesting(!isShown)
            TextField(label, text: $text, prompt: Text(verbatim: ""))
                .textContentType(isShown ? kind : nil)
                .focused($focus, equals: .shown)
                .opacity(isShown ? 1 : 0)
                .accessibilityHidden(!isShown)
                .allowsHitTesting(isShown)
        }
    }
}

/// The eight digits from an email.
struct CodeField: View {
    @Binding var code: String
    var refocus = 0

    var body: some View {
        EntryField(label: "Code", prompt: "8 digits", text: $code, focusesOnAppear: true, refocus: refocus, isSpaced: true)
            .textContentType(.oneTimeCode)
            .keyboardType(.numberPad)
    }
}

/// The four digits of a PIN that is being made, and what is wrong with them
/// before the server has to say it. It is shown, because the person has to
/// remember it.
struct NewPinField: View {
    let model: PinModel
    var label: LocalizedStringKey = "New PIN"
    var focusesOnAppear = true

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            EntryField(
                label: label,
                prompt: "4 digits",
                text: Binding(get: { model.pin }, set: { model.type($0) }),
                focusesOnAppear: focusesOnAppear,
                isSpaced: true
            )
            .keyboardType(.numberPad)
            Text(note)
                .font(.footnote)
                .foregroundStyle(model.isEasy ? Palette.danger.color : Palette.secondaryText.color)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, Metrics.space4)
        }
        .onChange(of: model.isEasy) { _, isEasy in
            if isEasy { AccessibilityNotification.Announcement(String(localized: note)).post() }
        }
    }

    private var note: LocalizedStringResource {
        model.isEasy ? "Anybody would try that one first. Choose another." : "Four digits that nobody would guess."
    }
}

/// One quiet choice in a line, for what most people never change.
struct QuietCheck: View {
    let title: LocalizedStringKey
    @Binding var isOn: Bool

    var body: some View {
        Button {
            isOn.toggle()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
                Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(isOn ? Palette.text.color : Palette.secondaryText.color)
                    .accessibilityHidden(true)
                Text(title)
                    .foregroundStyle(Palette.secondaryText.color)
                    .multilineTextAlignment(.leading)
            }
            .font(.subheadline)
            .fingerRoom()
        }
        .buttonStyle(.plain)
        .padding(.horizontal, Metrics.space4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// Two or three plain steps beside each other, or under each other when they do not fit.
struct Ways<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Metrics.space16) { content }
            VStack(alignment: .leading, spacing: 0) { content }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
