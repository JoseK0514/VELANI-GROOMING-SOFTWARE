import SwiftUI

/// For a person who works in more than one salon.
struct SalonPickerView: View {
    let session: Session
    let salons: [Membership]

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(salons) { salon in
                        Button {
                            session.choose(salon)
                        } label: {
                            VStack(alignment: .leading, spacing: Metrics.space4) {
                                Text(verbatim: salon.businessName)
                                    .font(.headline)
                                    .foregroundStyle(Palette.text.color)
                                Text(verbatim: salon.roles.text)
                                    .font(.subheadline)
                                    .foregroundStyle(Palette.secondaryText.color)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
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
