import Foundation

/// What each setup screen's one (i) explains. The screens themselves show only what a person fills in.
enum SetupInfo {
    private static var booked: ScreenInfo.Item {
        .init(text: String(localized: "Appointments that are booked stay as they are."))
    }

    private static var windows: ScreenInfo.Item {
        .init(
            head: String(localized: "Drop-off windows"),
            text: [
                String(localized: "Clients come at any time inside a window."),
                String(localized: "A window is offered on the days you are open for all of it."),
            ].joined(separator: " ")
        )
    }

    private static var exact: ScreenInfo.Item {
        .init(head: String(localized: "Exact times"), text: String(localized: "Clients come at one time, on the hour or half hour."))
    }

    private static var both: ScreenInfo.Item {
        .init(
            head: String(localized: "Both"),
            text: String(localized: "Each client takes a window or a time. A pet can walk in at any hour you are open.")
        )
    }

    private static var stopOffering: ScreenInfo.Item {
        .init(head: String(localized: "Stop offering it"), text: String(localized: "Past and booked visits keep it. You can bring it back."))
    }

    static var hours: ScreenInfo { ScreenInfo(title: String(localized: "About hours"), items: [booked]) }

    static var shifts: ScreenInfo { ScreenInfo(title: String(localized: "About shifts"), items: [booked]) }

    static var arrival: ScreenInfo { ScreenInfo(title: String(localized: "About arrivals"), items: [windows, exact, both, booked]) }

    static func service(isNew: Bool) -> ScreenInfo {
        ScreenInfo(title: String(localized: "About services"), items: [
            .init(
                head: String(localized: "Prices"),
                text: String(localized: "Leave a size empty when you do not offer it. Write a second price when it depends on the coat.")
            ),
            .init(
                head: String(localized: "Minutes"),
                text: isNew
                    ? String(localized: "These minutes are a start. Change them to how long you take.")
                    : String(localized: "The calendar uses these to plan the day.")
            ),
        ] + (isNew ? [] : [stopOffering]))
    }

    static func charge(isNew: Bool) -> ScreenInfo {
        ScreenInfo(title: String(localized: "About extra charges"), items: [
            .init(text: String(localized: "You add it to a visit's price when it is needed. It is never added by itself.")),
        ] + (isNew ? [] : [stopOffering]))
    }

    static var agreement: ScreenInfo {
        ScreenInfo(title: String(localized: "About agreements"), items: [
            .init(text: String(localized: "What clients sign, in your own words and in both languages. PomBop supplies no legal text. If you need advice, ask a lawyer.")),
            .init(
                head: String(localized: "Required before grooming starts"),
                text: String(localized: "Grooming cannot start until the client signs it.")
            ),
            .init(
                head: String(localized: "A new text"),
                text: String(localized: "Clients sign the new text from now on. Signed copies keep theirs.")
            ),
        ])
    }

    private static var roleItems: [ScreenInfo.Item] {
        [
            .init(head: String(localized: "Groomer"), text: String(localized: "Can be booked. Sees and works on their own visits.")),
            .init(head: String(localized: "Front desk"), text: String(localized: "Books, checks in and charges for everyone.")),
            .init(head: String(localized: "Owner"), text: String(localized: "Can do everything, including these settings.")),
        ]
    }

    static var roles: ScreenInfo { ScreenInfo(title: String(localized: "About roles"), items: roleItems) }

    static var invite: ScreenInfo {
        ScreenInfo(title: String(localized: "About inviting"), items: [
            .init(text: String(localized: "They get an email. They join after signing in with the same address and accepting.")),
            .init(
                head: String(localized: "To book them right away"),
                text: String(localized: "They can be booked before they sign in.")
            ),
        ] + roleItems)
    }

    static func timeOff(_ name: String) -> ScreenInfo {
        ScreenInfo(title: String(localized: "About days off"), items: [
            .init(text: String(localized: "No new bookings with \(name) on these days. Appointments already booked are not moved.")),
        ])
    }

    static func invited(_ name: String, _ email: String) -> ScreenInfo {
        ScreenInfo(title: String(localized: "About inviting"), items: [
            .init(text: String(localized: "\(name) joins after signing in with \(email) and accepting.")),
        ])
    }

    /// Each rule in one line that says what it changes.
    static func rules(canEdit: Bool) -> ScreenInfo {
        ScreenInfo(title: String(localized: "About the rules"), items: (canEdit ? [] : [
            .init(text: String(localized: "An owner can change this.")),
        ]) + [
            windows,
            exact,
            .init(head: String(localized: "Large dogs count double"), text: String(localized: "Each dog over 50 lb takes two places in the salon.")),
            .init(
                head: String(localized: "Limit after missed visits"),
                text: String(localized: "Past the limit, the front desk takes a deposit before booking the client again.")
            ),
            .init(
                head: String(localized: "Vaccination record required"),
                text: String(localized: "Grooming cannot start until the pet has a current record.")
            ),
            .init(
                head: String(localized: "Commission after discounts"),
                text: String(localized: "Commission is a share of what the client pays, after any discount.")
            ),
        ])
    }
}
