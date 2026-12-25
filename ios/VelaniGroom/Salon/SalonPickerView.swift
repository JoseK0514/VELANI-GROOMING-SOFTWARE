import SwiftUI

/// For a person who works in more than one salon.
struct SalonPickerView: View {
    let session: Session
    let salons: [Membership]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Wordmark()
                        .listRowInsets(EdgeInsets(top: 0, leading: Metrics.space4, bottom: 0, trailing: 0))
                        .listRowBackground(Color.clear)
                }
                if let person = session.person {
                    PlayedOnce(.firstBrush, whose: person.id, in: session.defaults) { plays in
                        if plays {
                            Section {
                                FirstBrush(width: 88)
                                    .listRowInsets(EdgeInsets())
                                    .listRowBackground(Color.clear)
                            }
                        }
                    }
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
                }
                Section {
                    SignOutButton(session: session)
                }
            }
            .navigationTitle("Choose a salon")
        }
    }
}
