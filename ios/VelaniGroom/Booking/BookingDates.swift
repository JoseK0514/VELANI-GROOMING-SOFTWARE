import Foundation

/// Dates the way the server names them, such as "2026-12-24". A date is a day
/// on the salon's calendar and not a moment, so none of this needs a time zone.
enum BookingDates {
    private static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    /// Noon of the date in UTC, to hand to a formatter that is also set to UTC.
    static func moment(_ date: String) -> Date {
        TodayModel.noon(of: date, in: .gmt) ?? .distantPast
    }

    private static func written(_ date: Date) -> String {
        TodayModel.serviceDate(at: date, in: .gmt)
    }

    static func adding(days: Int, to date: String) -> String {
        written(calendar.date(byAdding: .day, value: days, to: moment(date)) ?? moment(date))
    }

    /// The same day some months away, or that month's last day when it is shorter.
    static func adding(months: Int, to date: String) -> String {
        written(calendar.date(byAdding: .month, value: months, to: moment(date)) ?? moment(date))
    }

    /// 0 is Sunday, as the server counts.
    static func weekday(of date: String) -> Int {
        calendar.component(.weekday, from: moment(date)) - 1
    }

    static func dayNumber(_ date: String) -> Int {
        calendar.component(.day, from: moment(date))
    }

    /// The seven days of the date's week, Sunday first.
    static func week(of date: String) -> [String] {
        let first = adding(days: -weekday(of: date), to: date)
        return (0..<7).map { adding(days: $0, to: first) }
    }

    /// Every day of the date's month.
    static func month(of date: String) -> [String] {
        let first = adding(days: 1 - dayNumber(date), to: date)
        let count = calendar.range(of: .day, in: .month, for: moment(date))?.count ?? 0
        return (0..<count).map { adding(days: $0, to: first) }
    }
}
