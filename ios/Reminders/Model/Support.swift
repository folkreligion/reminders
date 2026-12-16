import Foundation
import Observation

/// Sheets shown over any screen: a reminder's details, or adding a new one.
@MainActor
@Observable
final class Router {
    static let shared = Router()
    var editing: EditTarget?
    var adding: AddTarget?
    /// The morning summary sheet.
    var summary = false
    /// A reminder that just went off (tapped, or arrived while the app is open):
    /// if others share its time, they're shown together.
    var dueAnchor: DueAnchor?
    /// Several reminders due together.
    var group: GroupTarget?
    /// Kept for notification taps.
    var openReminderId: String? {
        get { editing?.id }
        set { editing = newValue.map(EditTarget.init) }
    }
}

struct EditTarget: Identifiable, Hashable { var id: String }

struct DueAnchor: Hashable { var id: String; var tapped: Bool }

struct GroupTarget: Identifiable, Hashable { var ids: [String]; var id: String { ids.joined(separator: ",") } }

struct AddTarget: Identifiable, Hashable {
    var categoryId: String?
    var focused = false
    /// Text already typed (e.g. in a section's add row).
    var text = ""
    /// Added from a day's list: the day to use when none is typed.
    var day: Date?
    var id: String { "\(categoryId ?? "inbox")\(focused)\(text)\(day?.timeIntervalSince1970 ?? 0)" }
}

/// Quick time picks when adding or editing (hour nil = an hour from now).
enum TimePicks {
    static let all: [(label: String, hour: Int?, minute: Int)] = [
        ("In 1 hr", nil, 0), ("9 AM", 9, 0), ("Noon", 12, 0), ("3 PM", 15, 0),
        ("6 PM", 18, 0), ("9 PM", 21, 0), ("Midnight", 0, 0),
    ]

    /// That time on `day`, or the next time it comes around when no day is set.
    static func date(hour: Int?, minute: Int, on day: Date?) -> Date {
        let now = Date()
        guard let hour else { return now.addingTimeInterval(3600) }
        let cal = Calendar.current
        let base = day ?? now
        var d = cal.date(bySettingHour: hour, minute: minute, second: 0, of: base) ?? base
        if day == nil && d <= now { d = cal.date(byAdding: .day, value: 1, to: d) ?? d }
        if day != nil && hour == 0 { d = cal.date(byAdding: .day, value: 1, to: d) ?? d } // midnight ends the day
        return d
    }
}

/// How often "Nudge until done" repeats, in minutes (matches the web).
enum Nudge {
    static let choices = [15, 30, 60, 120, 180, 240, 360, 480, 720, 1440]

    static func label(_ m: Int) -> String {
        if m == 1440 { return "Every day" }
        if m >= 60 && m % 60 == 0 { return m == 60 ? "Every hour" : "Every \(m / 60) hours" }
        return "Every \(m) min"
    }

    /// The next `count` nudges after now (or after the due time, if that's later).
    static func upcoming(due: Date, every minutes: Int, after now: Date, count: Int) -> [Date] {
        let step = Double(max(1, minutes)) * 60
        let first = max(1, Int((now.timeIntervalSince(due) / step).rounded(.down)) + 1)
        return (first..<(first + count)).map { due.addingTimeInterval(Double($0) * step) }
    }
}

/// How a list is ordered. Remembered per screen.
enum SortOrder: String, CaseIterable, Identifiable {
    case manual, due, newest, oldest, title, category, cuisine
    var id: String { rawValue }
    var label: String {
        switch self {
        case .manual: return "My order (drag)"
        case .due: return "Due date"
        case .newest: return "Newest added"
        case .oldest: return "Oldest added"
        case .title: return "Title (A–Z)"
        case .category: return "Category"
        case .cuisine: return "Cuisine"
        }
    }
    var icon: String {
        switch self {
        case .manual: return "hand.draw"
        case .due: return "calendar"
        case .newest: return "arrow.down"
        case .oldest: return "arrow.up"
        case .title: return "textformat"
        case .category: return "folder"
        case .cuisine: return "fork.knife"
        }
    }
}

struct SortPrefs {
    var order: SortOrder = .due
    var triggeredFirst = true
    /// Show every category as its own section.
    var grouped = false

    /// The page's saved sort: from the account (shared with the website), else this phone's older choice.
    static func load(_ key: String, groupedByDefault: Bool = false, saved: SavedSort? = nil) -> SortPrefs {
        if let saved {
            return SortPrefs(order: SortOrder(rawValue: saved.order) ?? .due, triggeredFirst: saved.triggeredFirst, grouped: saved.grouped)
        }
        let d = UserDefaults.standard
        return SortPrefs(order: SortOrder(rawValue: d.string(forKey: "sort.\(key)") ?? "") ?? .due,
                         triggeredFirst: d.object(forKey: "triggered.\(key)") as? Bool ?? true,
                         grouped: d.object(forKey: "grouped.\(key)") as? Bool ?? groupedByDefault)
    }

    func save(_ key: String) {
        UserDefaults.standard.set(order.rawValue, forKey: "sort.\(key)")
        UserDefaults.standard.set(triggeredFirst, forKey: "triggered.\(key)")
        UserDefaults.standard.set(grouped, forKey: "grouped.\(key)")
    }

    var saved: SavedSort { SavedSort(order: order.rawValue, triggeredFirst: triggeredFirst, grouped: grouped) }

    func apply(_ list: [Reminder], label: (String?) -> String) -> [Reminder] {
        let sorted: [Reminder]
        switch order {
        case .manual: return list.sorted { $0.position == $1.position ? $0.createdAt < $1.createdAt : $0.position < $1.position }
        case .due: sorted = list.sorted(by: Reminder.order)
        case .newest: sorted = list.sorted { $0.createdAt > $1.createdAt }
        case .oldest: sorted = list.sorted { $0.createdAt < $1.createdAt }
        case .title: sorted = list.sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
        case .category:
            sorted = list.sorted {
                let a = label($0.categoryId), b = label($1.categoryId)
                return a == b ? Reminder.order($0, $1) : a.localizedCaseInsensitiveCompare(b) == .orderedAscending
            }
        case .cuisine:
            // No cuisine last, then by name.
            sorted = list.sorted {
                let a = $0.cuisine ?? "", b = $1.cuisine ?? ""
                if a == b { return $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
                if a.isEmpty || b.isEmpty { return !a.isEmpty }
                return a.localizedCaseInsensitiveCompare(b) == .orderedAscending
            }
        }
        guard triggeredFirst else { return sorted }
        return sorted.filter(\.isTriggered) + sorted.filter { !$0.isTriggered }
    }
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
    case book, movie, show, music

    init?(_ c: Category?) {
        guard let c, c.kind == "list" || c.kind == "media" else { return nil }
        let n = c.name.lowercased()
        func has(_ words: [String]) -> Bool {
            words.contains { w in n.range(of: "\\b\(w)\\b", options: .regularExpression) != nil }
        }
        if has(["books?", "read", "reading", "novels?"]) { self = .book }
        else if has(["movies?", "films?", "cinema"]) { self = .movie }
        else if has(["tv", "shows?", "series", "television"]) { self = .show }
        else if has(["music", "albums?", "songs?", "bands?", "artists?", "listen", "hear", "records?", "vinyl"]) { self = .music }
        else { return nil }
    }

    var creatorLabel: String {
        switch self {
        case .book: return "Author"
        case .movie: return "Director"
        case .show: return "Created by"
        case .music: return "Artist or band"
        }
    }

    /// "a book", "a movie"… for the add button.
    var noun: String {
        switch self {
        case .book: return "book"
        case .movie: return "movie"
        case .show: return "show"
        case .music: return "album or band"
        }
    }

    var symbol: String {
        switch self {
        case .book: return "book.closed"
        case .movie: return "film"
        case .show: return "tv"
        case .music: return "music.note"
        }
    }

    /// The word at the start of its notes: "Book · Andy Weir · 2021".
    var label: String {
        switch self {
        case .book: return "Book"
        case .movie: return "Movie"
        case .show: return "TV show"
        case .music: return "Music"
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

    /// Its time has come (or passed) and it isn't done.
    var isTriggered: Bool {
        guard let d = dueAt, !isDone else { return false }
        return allDay ? Calendar.current.startOfDay(for: d) <= Date() : d <= Date()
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
