import SwiftUI

/// Creating a salon, which makes the person its owner.
struct CreateSalonView: View {
    @State private var model: CreateSalonModel

    init(session: Session) {
        _model = State(initialValue: CreateSalonModel(session: session))
    }

    init(model: CreateSalonModel) {
        _model = State(initialValue: model)
    }

    var body: some View {
        EntryPage(
            title: Text("Create a new salon"),
            text: Text("You become its owner. If your salon already uses VELANI, ask its owner to invite you, so you do not end up with two salons."),
            showsWordmark: false
        ) {
            if model.needsName {
                EntryField(label: "Your name", prompt: "First and last name", text: $model.yourName)
                    .textContentType(.name)
                    .textInputAutocapitalization(.words)
            }
            EntryField(label: "Salon name", text: $model.salonName)
                .textContentType(.organizationName)
                .textInputAutocapitalization(.words)

            VStack(alignment: .leading, spacing: Metrics.space8) {
                Stepper(value: $model.places, in: CreateSalonModel.placesRange) {
                    HStack(spacing: Metrics.space8) {
                        Text("Pets at one time")
                        Spacer(minLength: 0)
                        Text(model.places, format: .number)
                            .fontWeight(.semibold)
                            .monospacedDigit()
                    }
                    .foregroundStyle(Palette.text.color)
                }
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space8)
                .frame(minHeight: Metrics.controlHeight)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))

                Text("How many pets the salon can hold at once. You can change it later.")
                    .font(.footnote)
                    .foregroundStyle(Palette.secondaryText.color)
            }

            if let notice {
                StatusNote(.failed, notice: notice)
            }
            if model.isWorking {
                WorkingLine("Creating the salon")
            } else {
                Button("Create salon") { Task { await model.create() } }
                    .buttonStyle(.primary)
                    .disabled(!model.canCreate)
            }
        }
        .announces(notice)
    }

    private var notice: Notice? {
        guard let problem = model.problem else { return nil }
        let head = String(localized: "Not created.")
        switch problem {
        case .offline:
            return Notice(head: head, detail: String(localized: "Creating a salon needs a connection."))
        case .noAnswer:
            return Notice(head: head, detail: String(localized: "The server did not answer. Try again."))
        case .refused:
            return Notice(head: head, detail: String(localized: "The server did not accept those names. Check them and try again."))
        }
    }
}
