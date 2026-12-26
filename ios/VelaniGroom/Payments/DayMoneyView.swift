import SwiftUI

/// What the salon received on one day, by the way it was paid. Owners and front desk count the drawer with it.
struct DayMoneyView: View {
    @State private var model: DayMoneyModel
    @Environment(\.scenePhase) private var scenePhase

    init(session: Session, salon: Membership) {
        self.init(model: DayMoneyModel(session: session, salon: salon))
    }

    /// For a debug scene.
    init(model: DayMoneyModel) {
        _model = State(initialValue: model)
    }

    var body: some View {
        ClientsPage(title: String(localized: "Day's money"), info: about) {
            ClientsHead(title: String(localized: "Day's money"), lines: [])
            if model.locations.count > 1, let location = model.location {
                LocationMenu(locations: model.locations, current: location) { id in
                    Task { await model.chooseLocation(id) }
                }
            }
            if let day = model.day, model.location != nil {
                total(day)
                if let failure = model.failure {
                    UnreadPart(notice: BookingWords.unread(failure)) { Task { await model.load() } }
                        .transition(.opacity)
                }
                ForEach(model.money?.inCountingOrder ?? []) { method($0) }
                    .id(day)
                    .transition(.opacity)
            } else if let failure = model.failure {
                NothingRead(failure: failure, offline: "The day's money needs a connection to be read.") {
                    Task { await model.load() }
                }
            } else {
                WaitingCard(title: "Getting the day's money")
            }
        }
        .motion(Motion.noticeIn, value: model.failure)
        .motion(Motion.swap, value: model.money)
        .refreshable { await model.load() }
        .task { await model.load() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await model.load() }
            }
        }
    }

    private var about: ScreenInfo {
        ScreenInfo(title: String(localized: "About the day's money"), items: [
            .init(
                head: String(localized: "The day it was received"),
                text: String(localized: "Money counts on the day it was received, even when the visit was on another day.")
            ),
            .init(
                head: String(localized: "Undone entries"),
                text: String(localized: "A payment, tip or refund that was undone does not count.")
            ),
            .init(
                head: String(localized: "The total"),
                text: String(localized: "Payments and tips, less refunds. Deposits are payments.")
            ),
        ])
    }

    // MARK: The day and its total

    private func total(_ day: String) -> some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            HStack(spacing: 0) {
                Text(verbatim: BookingWords.dayTitle(day))
                    .font(.headline)
                    .foregroundStyle(Palette.text.color)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                TurnButton(symbol: "chevron.backward", label: "Previous day") { Task { await model.move(by: -1) } }
                TurnButton(symbol: "chevron.forward", label: "Next day", isOn: model.canGoForward) { Task { await model.move(by: 1) } }
            }
            .padding(.trailing, -Metrics.space12)
            net
            if !model.isToday {
                Button {
                    Task { await model.show(model.today) }
                } label: {
                    Text("Go to today")
                        .font(.body)
                        .frame(minHeight: Metrics.minimumTarget)
                        .contentShape(Rectangle())
                }
                .tint(Palette.accentText.color)
            }
        }
        .padding(.horizontal, Metrics.space16)
        .padding(.top, Metrics.space8)
        .padding(.bottom, model.isToday ? Metrics.space16 : Metrics.space4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
    }

    @ViewBuilder private var net: some View {
        if let money = model.money {
            if money.methods.isEmpty {
                Group {
                    if model.isToday {
                        Text("No money recorded yet today.")
                    } else {
                        Text("No money was recorded this day.")
                    }
                }
                .font(.body)
                .foregroundStyle(Palette.text.color)
                .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Total for the day")
                        .font(.subheadline)
                        .foregroundStyle(Palette.secondaryText.color)
                    Text(verbatim: DayWords.signedMoney(money.netCents))
                        .font(.largeTitle)
                        .fontWeight(.bold)
                        .monospacedDigit()
                        .foregroundStyle(Palette.text.color)
                        // An amount is never broken over two lines and never cut. It has the whole width of the
                        // card, so only one of five figures at the largest text is drawn a little smaller.
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .accessibilityElement(children: .combine)
            }
        } else if model.failure == nil {
            WorkingLine("Getting the day's money")
                .environment(\.linksLead, true)
        }
    }

    // MARK: One way of paying

    private func method(_ one: DayMethod) -> some View {
        EntryCard {
            AmountLine(title: one.method.name, amount: DayWords.signedMoney(one.netCents), amountFont: .headline)
                .padding(.horizontal, Metrics.space16)
                .padding(.vertical, Metrics.space12)
                .frame(maxWidth: .infinity, minHeight: Metrics.minimumTarget, alignment: .leading)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
            if one.paymentCents > 0 { line("Payments", one.paymentCents) }
            if one.tipCents > 0 { line("Tips", one.tipCents) }
            if one.refundCents > 0 { line("Refunds", -one.refundCents) }
        }
    }

    @ViewBuilder
    private func line(_ label: LocalizedStringKey, _ cents: Int) -> some View {
        EntryDivider()
        EntryRow(label: label, value: Text(verbatim: DayWords.signedMoney(cents)).monospacedDigit())
    }
}
