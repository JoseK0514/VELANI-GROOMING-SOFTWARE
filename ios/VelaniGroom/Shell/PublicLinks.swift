import SwiftUI

/// Under the sign-in form.
struct PublicLinks: View {
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Metrics.space24) { links }
            VStack(alignment: .leading, spacing: 0) { links }
        }
        .padding(.horizontal, Metrics.space4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("About PomBop"))
    }

    private var links: some View {
        ForEach(PublicPage.allCases, id: \.self) { page in
            Link(destination: page.address()) {
                Text(page.title)
                    .font(.body)
                    .frame(minHeight: Metrics.minimumTarget)
                    .contentShape(Rectangle())
            }
            .tint(Palette.accentText.color)
        }
    }
}

/// At the end of More.
struct PublicRows: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        SetupGroup(title: String(localized: "About PomBop")) {
            RowCard {
                ForEach(PublicPage.allCases, id: \.self) { page in
                    if page != PublicPage.allCases.first { EntryDivider() }
                    Button { openURL(page.address()) } label: { SetupRow(title: page.title) }
                        .buttonStyle(RowPressStyle())
                        .accessibilityRemoveTraits(.isButton)
                        .accessibilityAddTraits(.isLink)
                }
            }
        }
    }
}
