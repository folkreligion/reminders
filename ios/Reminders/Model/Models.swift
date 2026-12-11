import Foundation

/// How a reminder repeats, e.g. every 2 weeks.
struct Recurrence: Codable, Hashable, Sendable {
    var freq: String // daily, weekdays, weekly, monthly, yearly
    var interval: Int

    var label: String {
        switch (freq, interval) {
        case ("daily", 1): return "Every day"
        case ("weekdays", _): return "Every weekday"
        case ("weekly", 1): return "Every week"
        case ("weekly", 2): return "Every 2 weeks"
        case ("monthly", 1): return "Every month"
        case ("yearly", 1): return "Every year"
        case ("daily", let n): return "Every \(n) days"
        case ("weekly", let n): return "Every \(n) weeks"
        case ("monthly", let n): return "Every \(n) months"
        case ("yearly", let n): return "Every \(n) years"
        default: return "Repeats"
        }
    }

    static let choices: [Recurrence?] = [
        nil,
        Recurrence(freq: "daily", interval: 1),
        Recurrence(freq: "weekdays", interval: 1),
        Recurrence(freq: "weekly", interval: 1),
        Recurrence(freq: "weekly", interval: 2),
        Recurrence(freq: "monthly", interval: 1),
        Recurrence(freq: "yearly", interval: 1),
    ]
}

struct Reminder: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var categoryId: String?
    var title: String
    var notes: String
    var dueAt: Date?
    var allDay: Bool
    var recurrence: Recurrence?
    var nag: Bool
    var nagMinutes: Int
    var alarm: Bool
    /// Extra alerts, in minutes before the due time.
    var alerts: [Int]
    /// Times (ms since 1970) of early alarms already stopped.
    var alertsDone: [Double]?
    var alertSnoozedUntil: Date?
    var completedAt: Date?
    var source: String
    var snoozedFrom: Date?
    /// Kitchen items: "YYYY-MM-DD" it expires, and where it's kept.
    var expiresOn: String?
    var storage: String?
    /// Remind on arriving at or leaving a place.
    var place: Place?
    /// Starred as a focus task.
    var focused: Bool = false
    var createdAt: Date

    var isDone: Bool { completedAt != nil }
}


struct Place: Codable, Hashable, Sendable {
    var name: String
    var address: String?
    var lat: Double
    var lng: Double
    /// Meters.
    var radius: Double
    /// "arrive" or "leave".
    var on: String

    var arriving: Bool { on == "arrive" }

    var json: [String: Any] {
        var d: [String: Any] = ["name": name, "lat": lat, "lng": lng, "radius": radius, "on": on]
        if let address, !address.isEmpty { d["address"] = address }
        return d
    }
}

struct Category: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var name: String
    var color: String
    var position: Int
    /// normal · list (books, movies: dates tucked away) · kitchen (expiration dates)
    var kind: String
    /// Set for a section of another category.
    var parentId: String?
    /// One-color symbol name (see Icons), or nil for a dot.
    var icon: String?
}

struct Me: Codable, Sendable {
    var email: String
    var timezone: String
    var allDayTime: String
    var signupsOpen: Bool?
    /// Email (or text) reminders to this address; nil until email-in is set up.
    var inboxEmail: String?
}

extension Array where Element == Category {
    /// Top-level categories in order, each followed by its sections.
    func treeOrder() -> [(category: Category, depth: Int)] {
        let ids = Set(map(\.id))
        let top = filter { $0.parentId == nil || !ids.contains($0.parentId!) }.sorted { $0.position < $1.position }
        var out: [(Category, Int)] = []
        for p in top {
            out.append((p, 0))
            for s in filter({ $0.parentId == p.id }).sorted(by: { $0.position < $1.position }) { out.append((s, 1)) }
        }
        return out
    }

    func sections(of id: String) -> [Category] {
        filter { $0.parentId == id }.sorted { $0.position < $1.position }
    }

    /// "House Work › Basement", or just the name.
    func label(for id: String?) -> String {
        guard let id, let c = first(where: { $0.id == id }) else { return "Inbox" }
        if let pid = c.parentId, let p = first(where: { $0.id == pid }) { return "\(p.name) › \(c.name)" }
        return c.name
    }
}
