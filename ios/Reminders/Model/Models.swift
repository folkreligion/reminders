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
    /// Hand-arranged order within its list ("My order").
    var position: Double = 0
    /// Set for a step (subtask): the reminder it belongs to.
    var parentId: String?
    /// A web page for it (a place's site, a product, an article).
    var url: String?
    /// Where it is on the map (Places to Go).
    var spot: Spot?
    /// A book cover or movie poster.
    var cover: String?
    /// Restaurants: the kind of food ("Thai").
    var cuisine: String?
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

/// A location on the map, without a reminder attached (Places to Go).
struct Spot: Codable, Hashable, Sendable {
    var name: String
    var address: String?
    var lat: Double
    var lng: Double

    var json: [String: Any] {
        var d: [String: Any] = ["name": name, "lat": lat, "lng": lng]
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
    /// Sections shown stacked ("list") or as tabs ("row").
    var subLayout: String?

    /// Long-term, Daily, Media, Places to Go, Recipes, Groceries and Leftovers get their own block on Home.
    var isCollection: Bool { Category.collectionKinds.contains(kind) }
    static let collectionKinds = ["longterm", "daily", "media", "places", "recipes", "groceries", "kitchen", "notes"]
    static let kindLabels: [(String, String)] = [
        ("normal", "Reminders"), ("list", "List (dates hidden)"), ("kitchen", "Leftovers / kitchen"),
        ("longterm", "Long-term"), ("daily", "Daily"), ("media", "Media & screenshots"),
        ("places", "Places to go"), ("recipes", "Recipes"), ("groceries", "Groceries"), ("notes", "Notes"),
    ]

    /// Restaurants (and cafés, bars…) show and sort by cuisine; other places don't. Same rule as the website.
    var isRestaurants: Bool {
        name.range(of: #"restaurant|dining|\beat(s|ing)?\b|\bfood|brunch|lunch|dinner|caf[eé]s?\b|coffee|bars?\b|pubs?\b|bistro|takeout|take-out"#,
                   options: [.regularExpression, .caseInsensitive]) != nil
    }
}

/// Settings kept on the account, shared with the website and other devices.
struct Prefs: Codable, Sendable, Equatable {
    /// Folded groups on Home: "categories", "collections", or a category id (its sections).
    var collapsed: [String]?
    var autoNudge: Bool?
    var nudgeMinutes: Int?
    var alarmSound: String?
    var leftoverDays: Int?
    var morning: MorningPrefs?
    /// Order of the smart-list tiles and of the cards on Home (shared with the website).
    var homeTiles: [String]?
    var homeCards: [String]?
    /// Your own home sections ("House"), each showing the categories put in it.
    var homeGroups: [HomeGroup]?
    /// What Collections shows on Home (nil: every collection).
    var homeCollections: [String]?
    /// Sort choices for each list or category page ("c/<id>", "today"…), shared with the website.
    var sorts: [String: SavedSort]?
}

struct HomeGroup: Codable, Sendable, Equatable, Identifiable, Hashable {
    var id: String
    var name: String
    var ids: [String]

    var json: [String: Any] { ["id": id, "name": name, "ids": ids] }
    static func newId() -> String { String(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(10)) }
}

struct SavedSort: Codable, Sendable, Equatable {
    var order: String
    var triggeredFirst: Bool
    var grouped: Bool
    var json: [String: Any] { ["order": order, "triggeredFirst": triggeredFirst, "grouped": grouped] }
}

/// Saved ids first, in their saved order; anything new after them.
func inOrder<T>(_ items: [T], _ saved: [String]?, id: (T) -> String) -> [T] {
    guard let saved, !saved.isEmpty else { return items }
    let rank = Dictionary(saved.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
    return items.enumerated().sorted {
        (rank[id($0.element)] ?? saved.count + $0.offset, $0.offset) < (rank[id($1.element)] ?? saved.count + $1.offset, $1.offset)
    }.map(\.element)
}

/// The morning summary: on or off, when, and where the weather is for.
struct MorningPrefs: Codable, Sendable, Equatable {
    var on: Bool
    var time: String
    var lat: Double?
    var lng: Double?
    var place: String?

    var json: [String: Any] {
        var d: [String: Any] = ["on": on, "time": time]
        if let lat { d["lat"] = lat }
        if let lng { d["lng"] = lng }
        if let place { d["place"] = place }
        return d
    }
}

struct Me: Codable, Sendable {
    var email: String
    var timezone: String
    var allDayTime: String
    var signupsOpen: Bool?
    /// Email (or text) reminders to this address; nil until email-in is set up.
    var inboxEmail: String?
    var prefs: Prefs?
}

/// What each card on Home shows. Same rules as the website (src/lib/home.ts).
struct HomeLayout {
    var collections: [Category]
    var groups: [(group: HomeGroup, items: [Category])]
    /// Categories not placed in Collections or a home section.
    var plain: [Category]

    init(_ cats: [Category], _ prefs: Prefs) {
        let byId = Dictionary(cats.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let top = cats.filter { $0.parentId == nil }.sorted { $0.position < $1.position }
        let pick = { (ids: [String]) in ids.compactMap { byId[$0] } }
        collections = prefs.homeCollections.map(pick) ?? top.filter(\.isCollection)
        groups = (prefs.homeGroups ?? []).map { ($0, pick($0.ids)) }
        var placed = Set<String>()
        for c in collections + groups.flatMap(\.items) { placed.insert(c.parentId ?? c.id) }
        plain = top.filter { !placed.contains($0.id) && !$0.isCollection }
    }
}

extension Array where Element == Category {
    /// Top-level categories in order, each followed by its sections.
    /// Top-level categories (not collections), or collections, each with sections.
    func treeOrder(collections: Bool) -> [(category: Category, depth: Int)] {
        treeOrder().filter { item in
            let top = item.depth == 0 ? item.category : first { $0.id == item.category.parentId }
            return (top?.isCollection ?? false) == collections
        }
    }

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
