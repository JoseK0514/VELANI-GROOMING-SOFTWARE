import SwiftUI

/// For a person who works in more than one salon.
struct SalonPickerView: View {
    let session: Session
    let salons: [Membership]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    // As on every page on the way into a salon: the logo, then the title.
                    VStack(alignment: .leading, spacing: Metrics.space24) {
                        EntryLogo(welcomes: session)
                            .padding(.bottom, Metrics.space8)
                        Text("Choose a salon")
                            .font(.largeTitle)
                            .fontWeight(.bold)
                            .foregroundStyle(Palette.text.color)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.isHeader)
                    }
                    .listRowInsets(EdgeInsets(top: Metrics.space8, leading: Metrics.space4, bottom: 0, trailing: Metrics.space4))
                    .listRowBackground(Color.clear)
                }
                Section {
                    ForEach(salons) { salon in
                        Button {
                            session.choose(salon)
                        } label: {
                            HStack(spacing: Metrics.space12) {
                                VStack(alignment: .leading, spacing: Metrics.space4) {
                                    Text(verbatim: salon.businessName)
                                        .font(.headline)
                                        .foregroundStyle(Palette.text.color)
                                    Text(verbatim: salon.roles.text)
                                        .font(.subheadline)
                                        .foregroundStyle(Palette.secondaryText.color)
                                }
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.forward")
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(Palette.secondaryText.color)
                                    .accessibilityHidden(true)
                            }
                            .contentShape(Rectangle())
                        }
                    }
                    .listRowBackground(Surfaces.brand.card.color)
                    .listRowSeparatorTint(Surfaces.brand.separator.color)
                }
                Section {
                    SignOutButton(session: session)
                        .listRowBackground(Surfaces.brand.card.color)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Surfaces.brand.screen.color)
            .navigationTitle("Choose a salon")
            .toolbar(.hidden, for: .navigationBar)
        }
    }
}
