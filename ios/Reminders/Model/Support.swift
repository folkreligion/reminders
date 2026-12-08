import Foundation
import Observation

/// Which reminder to open, e.g. after tapping a notification.
@MainActor
@Observable
final class Router {
    static let shared = Router()
    var openReminderId: String?
}

/// Early alert wording and choices, matching the web app.
enum Alerts {
    static let presets = [5, 10, 15, 30, 60, 120, 1440, 2880, 10080]
    static let allDayPresets = [1440, 2880, 4320, 10080, 20160]

    static func describe(_ min: Int, allDayTime: String? = nil) -> String {
        if let allDayTime, min % 1440 == 0 { return "\(describe(min)) at \(clockLabel(allDayTime))" }
        func unit(_ n: Int, _ w: String) -> String { "\(n) \(w)\(n == 1 ? "" : "s")" }
        if min % 10080 == 0 { return "\(unit(min / 10080, "week")) before" }
        if min % 1440 == 0 { return "\(unit(min / 1440, "day")) before" }
        if min % 60 == 0 { return "\(unit(min / 60, "hour")) before" }
        if min > 60 { return "\(min / 60) hr \(min % 60) min before" }
        return "\(min) min before"
    }

    /// "09:00" → "9 AM", "13:30" → "1:30 PM".
    static func clockLabel(_ hhmm: String) -> String {
        guard let (h, m) = parseHHMM(hhmm) else { return hhmm }
        let hour12 = h % 12 == 0 ? 12 : h % 12
        let ampm = h < 12 ? "AM" : "PM"
        return m == 0 ? "\(hour12) \(ampm)" : String(format: "%d:%02d %@", hour12, m, ampm)
    }

    static func parseHHMM(_ s: String) -> (Int, Int)? {
        let parts = s.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2, (0..<24).contains(parts[0]), (0..<60).contains(parts[1]) else { return nil }
        return (parts[0], parts[1])
    }
}

/// Books, movies and shows lists get an author / director box.
enum MediaKind: String {
    case book, movie, show

    init?(_ c: Category?) {
        guard let c, c.kind == "list" else { return nil }
        let n = c.name.lowercased()
        func has(_ words: [String]) -> Bool {
            words.contains { w in n.range(of: "\\b\(w)\\b", options: .regularExpression) != nil }
        }
        if has(["books?", "read", "reading", "novels?"]) { self = .book }
        else if has(["movies?", "films?", "cinema"]) { self = .movie }
        else if has(["tv", "shows?", "series", "television"]) { self = .show }
        else { return nil }
    }

    var creatorLabel: String {
        switch self {
        case .book: return "Author"
        case .movie: return "Director"
        case .show: return "Created by"
        }
    }
}

extension Reminder {
    /// "Today 3:00 PM", "Tomorrow", "Fri, Dec 12 9:00 AM".
    var dueText: String? {
        guard let d = dueAt else { return nil }
        let cal = Calendar.current
        let day: String
        if cal.isDateInToday(d) { day = "Today" }
        else if cal.isDateInTomorrow(d) { day = "Tomorrow" }
        else if cal.isDateInYesterday(d) { day = "Yesterday" }
        else { day = d.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) }
        return allDay ? day : "\(day) \(d.formatted(date: .omitted, time: .shortened))"
    }

    var isOverdue: Bool {
        guard let d = dueAt, !isDone else { return false }
        return allDay ? d < Calendar.current.startOfDay(for: Date()) : d < Date()
    }

    /// Open reminders with a date first, soonest first; undated ones after, newest first.
    static func order(_ a: Reminder, _ b: Reminder) -> Bool {
        switch (a.dueAt, b.dueAt) {
        case let (x?, y?): return x < y
        case (.some, nil): return true
        case (nil, .some): return false
        default: return a.createdAt > b.createdAt
        }
    }
}
