import SwiftUI

/// One line that tells a person what happened to the change they just made.
///
/// The app shows "Saved" only after the server confirms. Until then the line
/// reads "Saving", and a failure keeps the change on screen with a way to
/// send it again.
struct StatusNote: View {
    enum Kind: Sendable {
        /// Sent, no answer yet.
        case working
        /// The server confirmed it.
        case done
        /// It did not reach the server, or the server refused it.
        case failed
        /// It went through, and someone should look at a conflict.
        case review
    }

    let kind: Kind
    let title: Text
    /// What the title is about, already in the person's language.
    var detail: String?
    var actionTitle: LocalizedStringKey?
    var action: (() -> Void)?

    init(
        _ kind: Kind,
        title: LocalizedStringKey,
        detail: String? = nil,
        actionTitle: LocalizedStringKey? = nil,
        action: (() -> Void)? = nil
    ) {
        self.kind = kind
        self.title = Text(title)
        self.detail = detail
        self.actionTitle = actionTitle
        self.action = action
    }

    /// For words that are already in the person's language.
    init(_ kind: Kind, notice: Notice, link: NoticeLink? = nil) {
        self.kind = kind
        self.title = Text(verbatim: notice.head)
        self.detail = notice.detail
        self.actionTitle = link?.title
        self.action = link?.action
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
                message
                Spacer(minLength: 0)
                button
            }
            VStack(alignment: .leading, spacing: Metrics.space4) {
                message
                button
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var message: some View {
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space8) {
            mark
            text
                .font(.body)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var mark: some View {
        switch kind {
        case .working:
            PawProgress(size: 22)
                .foregroundStyle(Palette.secondaryText.color)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
        case .done:
            Image(systemName: "checkmark")
                .fontWeight(.semibold)
                .foregroundStyle(Palette.positive.color)
                .accessibilityHidden(true)
        case .failed:
            Image(systemName: "exclamationmark.circle")
                .fontWeight(.medium)
                .foregroundStyle(Palette.danger.color)
                .accessibilityHidden(true)
        case .review:
            Image(systemName: "exclamationmark.circle")
                .fontWeight(.medium)
                .foregroundStyle(Palette.caution.color)
                .accessibilityHidden(true)
        }
    }

    private var text: Text {
        let head = title.fontWeight(kind == .working ? .regular : .semibold).foregroundStyle(titleColor)
        guard let detail else { return head }
        return Text("\(head) \(Text(verbatim: detail).foregroundStyle(Palette.secondaryText.color))")
    }

    /// Only the mark is in color. The first sentence is in bold and the rest is quieter, as in `SavingLine`.
    private var titleColor: Color {
        kind == .working ? Palette.secondaryText.color : Palette.text.color
    }

    @ViewBuilder private var button: some View {
        if let actionTitle, let action {
            Button(action: action) {
                Text(actionTitle)
                    .font(.body.weight(.semibold))
                    .multilineTextAlignment(.leading)
                    .fingerRoom()
            }
        }
    }
}
