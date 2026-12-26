import SwiftUI

/// The parts of an entry page that can be scrolled to.
enum EntryPart {
    static let notice = "notice"
}

/// The layout of every screen a person passes on the way into a salon: the
/// name, one question, one or two lines that explain it, and what to do.
struct EntryPage<Content: View>: View {
    let title: Text
    let text: Text?
    let showsWordmark: Bool
    /// Set on the first page after signing in, where Velo greets a new person.
    let welcomes: Session?
    /// What went wrong. The page brings it into view, also over the keyboard at the largest text.
    let notice: Notice?
    let content: Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// On the shortest phones the logo gives way, so the button stays in sight over the keyboard.
    @State private var isShort = false
    /// Whether the keyboard is up. On the shortest phones the logo then makes room for the whole form.
    @State private var isTyping = false

    private var isTight: Bool { isShort && isTyping }

    init(title: Text, text: Text? = nil, showsWordmark: Bool = true, welcomes: Session? = nil, notice: Notice? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.text = text
        self.showsWordmark = showsWordmark
        self.welcomes = welcomes
        self.notice = notice
        self.content = content()
    }

    var body: some View {
        ScrollViewReader { scroll in
            page.task(id: notice) {
                guard notice != nil else { return }
                // It cannot be scrolled to before it has its place.
                try? await Task.sleep(for: .milliseconds(80))
                guard !Task.isCancelled else { return }
                // With no anchor the page only moves when the notice is not in sight yet.
                withAnimation(reduceMotion ? nil : Motion.noticeIn.animation) { scroll.scrollTo(EntryPart.notice) }
            }
        }
    }

    private var page: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: isTight ? Metrics.space12 : Metrics.space24) {
                if showsWordmark, !isTight {
                    EntryLogo(welcomes: welcomes, isSmall: isShort)
                        .padding(.bottom, isShort ? 0 : Metrics.space8)
                        .padding(.horizontal, Metrics.space4)
                }
                VStack(alignment: .leading, spacing: Metrics.space8) {
                    title
                        .font(.largeTitle)
                        .fontWeight(.bold)
                        // One step under the largest, so a long word keeps its question mark on the smallest iPhone.
                        .dynamicTypeSize(...DynamicTypeSize.accessibility4)
                        .foregroundStyle(Palette.text.color)
                        .accessibilityAddTraits(.isHeader)
                    if let text {
                        text
                            .font(.body)
                            .foregroundStyle(Palette.secondaryText.color)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                // Words start a little inside the edge of the cards and fields, here as on every page.
                .padding(.horizontal, Metrics.space4)
                content
            }
            .frame(maxWidth: 520, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.top, showsWordmark && !isShort ? Metrics.space24 : Metrics.space8)
            .padding(.bottom, Metrics.space24)
            .frame(maxWidth: .infinity)
        }
        .tellsRoom()
        .scrollDismissesKeyboard(.interactively)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in isTyping = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in isTyping = false }
        // Behind the keyboard too, whose rounded corners let the page show.
        .background {
            Surfaces.brand.screen.color
                // The height of the phone. It stays the same when the keyboard opens.
                .onGeometryChange(for: Bool.self) { $0.size.height < 700 } action: { isShort = $0 }
                .ignoresSafeArea()
        }
        // With the keyboard up the page scrolls. This keeps its text from
        // passing behind the clock and the battery.
        .safeAreaInset(edge: .top, spacing: 0) {
            Color.clear
                .frame(height: 0)
                .background(Surfaces.brand.screen.color)
        }
        .environment(\.surfaces, .brand)
    }
}

/// The logo on a page on the way into a salon. On the first page after signing
/// in, Velo trots onto the name, once for each person.
struct EntryLogo: View {
    let welcomes: Session?
    var isSmall = false

    var body: some View {
        if let welcomes, let person = welcomes.person {
            PlayedOnce(.welcome, whose: person.id, in: welcomes.defaults) { plays in
                Wordmark(arrives: plays, isSmall: isSmall)
            }
        } else {
            Wordmark(isSmall: isSmall)
        }
    }
}

/// One text field with its label above it. With no prompt the field starts
/// empty, instead of repeating the label inside it.
struct EntryField: View {
    let label: LocalizedStringKey
    /// Plain words. A key would turn an example email into a blue link.
    var prompt: LocalizedStringResource?
    @Binding var text: String
    /// Opens the keyboard as soon as the field appears.
    var focusesOnAppear = false
    /// Raised when the field was emptied for another try. The keyboard comes back to it.
    var refocus = 0
    /// Spreads the characters apart, for a code read digit by digit.
    var isSpaced = false

    @FocusState private var isFocused: Bool
    @Environment(\.surfaces) private var surfaces

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            Text(label)
                .font(.subheadline)
                .fontWeight(.medium)
                .foregroundStyle(Palette.secondaryText.color)
                .padding(.horizontal, Metrics.space4)
                .accessibilityHidden(true)
            TextField(label, text: $text, prompt: Text(verbatim: prompt.map { String(localized: $0) } ?? ""))
                .accessibilityLabel(Text(label))
                .font(isSpaced ? .title3 : .body)
                .monospacedDigit()
                .tracking(isSpaced && !text.isEmpty ? 4 : 0)
                .foregroundStyle(Palette.text.color)
                .focused($isFocused)
                .padding(.horizontal, Metrics.space16)
                .frame(minHeight: Metrics.controlHeight)
                .background(surfaces.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
                .contentShape(Rectangle())
                .onTapGesture { isFocused = true }
        }
        .onAppear {
            if focusesOnAppear { isFocused = true }
        }
        .onChange(of: refocus) { isFocused = true }
    }
}

extension EnvironmentValues {
    /// On a page of cards the plain steps start where the words of the page start.
    /// Under a wide button they stay in the middle.
    @Entry var linksLead = false
}

/// Stands where the main button was while the server works on what it started.
struct WorkingLine: View {
    let title: Text
    @Environment(\.linksLead) private var leads

    init(_ title: LocalizedStringKey) {
        self.title = Text(title)
    }

    /// For words that are already in the person's language.
    init(verbatim title: String) {
        self.title = Text(verbatim: title)
    }

    var body: some View {
        HStack(spacing: Metrics.space8) {
            PawProgress(size: 22)
            title
                .font(.body)
        }
        .foregroundStyle(Palette.secondaryText.color)
        .padding(.horizontal, leads ? Metrics.space4 : 0)
        .frame(maxWidth: .infinity, minHeight: Metrics.controlHeight, alignment: leads ? .leading : .center)
        .accessibilityElement(children: .combine)
    }
}

/// A second choice under the main button, as plain text.
struct LinkButton: View {
    let title: LocalizedStringKey
    var isDestructive = false
    let action: () -> Void
    @Environment(\.linksLead) private var leads

    init(_ title: LocalizedStringKey, isDestructive: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.isDestructive = isDestructive
        self.action = action
    }

    var body: some View {
        Button(title, action: action)
            .font(.body)
            .tint(isDestructive ? Palette.danger.color : Palette.accentText.color)
            .multilineTextAlignment(leads ? .leading : .center)
            .padding(.horizontal, leads ? Metrics.space4 : 0)
            .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: leads ? .leading : .center)
    }
}

/// A label and its value inside a card, outside a list.
struct EntryRow: View {
    let label: Text
    let value: Text
    /// A second, quieter line under the value.
    var note: String?

    init(label: LocalizedStringKey, value: String, note: String? = nil) {
        self.label = Text(label)
        self.value = Text(verbatim: value)
        self.note = note
    }

    /// For a value with a part that stands out.
    init(label: LocalizedStringKey, value: Text) {
        self.label = Text(label)
        self.value = value
    }

    /// For a label that is already in the person's language.
    init(verbatim label: String, value: String, note: String? = nil) {
        self.label = Text(verbatim: label)
        self.value = Text(verbatim: value)
        self.note = note
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space16) {
                name
                Spacer(minLength: 0)
                values(.trailing)
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                name
                values(.leading)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.vertical, Metrics.space12)
        .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        label
            .foregroundStyle(Palette.secondaryText.color)
    }

    private func values(_ alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: Metrics.space4) {
            value
                .foregroundStyle(Palette.text.color)
            if let note {
                Text(verbatim: note)
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
            }
        }
        .multilineTextAlignment(alignment == .trailing ? .trailing : .leading)
    }
}

/// The card that holds rows on an entry page.
struct EntryCard<Content: View>: View {
    let content: Content
    @Environment(\.surfaces) private var surfaces

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        VStack(spacing: 0) {
            content
        }
        .background(surfaces.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }
}

/// The thin line between two rows of a card.
struct EntryDivider: View {
    @Environment(\.surfaces) private var surfaces

    var body: some View {
        Rectangle()
            .fill(surfaces.separator.color)
            .frame(height: 1)
            .padding(.leading, Metrics.space16)
    }
}

extension View {
    /// Reads a new problem aloud for a person using VoiceOver.
    func announces(_ notice: Notice?) -> some View {
        onChange(of: notice) { _, notice in
            if let notice {
                AccessibilityNotification.Announcement(notice.spoken).post()
            }
        }
    }
}

extension Roles {
    /// The roles as one phrase, such as "Front desk and groomer".
    var text: String {
        var names: [String] = []
        if owner { names.append(String(localized: "Owner")) }
        if frontDesk { names.append(String(localized: "Front desk")) }
        if groomer { names.append(String(localized: "Groomer")) }
        guard let first = names.first else { return String(localized: "Member") }
        return ListFormatter.localizedString(byJoining: [first] + names.dropFirst().map { $0.lowercased() })
    }
}
