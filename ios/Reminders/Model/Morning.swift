import Foundation
import UserNotifications

/// Today's weather, as the server or Open-Meteo gives it.
struct WeatherInfo: Codable, Sendable, Hashable {
    var temp: Int
    var high: Int
    var low: Int
    var rain: Int?
    var code: Int
    var text: String
    var icon: String
    var unit: String
    var place: String?

    /// "☁️ 54° · Cloudy · high 61° · 40% rain"
    var line: String {
        var parts = ["\(icon) \(temp)°", text, "high \(high)°"]
        if let rain, rain >= 20 { parts.append("\(rain)% rain") }
        return parts.joined(separator: " · ")
    }

    /// WMO weather codes → words and an emoji (same as the website).
    static func describe(_ code: Int) -> (text: String, icon: String) {
        switch code {
        case 0: return ("Clear", "☀️")
        case 1...2: return ("Partly cloudy", "⛅")
        case 3: return ("Cloudy", "☁️")
        case 4...48: return ("Foggy", "🌫️")
        case 49...57: return ("Drizzle", "🌦️")
        case 58...67: return ("Rain", "🌧️")
        case 68...77: return ("Snow", "🌨️")
        case 78...82: return ("Showers", "🌦️")
        case 83...86: return ("Snow showers", "🌨️")
        default: return ("Thunderstorms", "⛈️")
        }
    }

    static var fahrenheit: Bool { Locale.current.measurementSystem == .us }

    /// The forecast for a day (today or tomorrow), straight from Open-Meteo.
    static func forecast(lat: Double, lng: Double, on day: Date) async -> WeatherInfo? {
        var c = URLComponents(string: "https://api.open-meteo.com/v1/forecast")!
        c.queryItems = [
            .init(name: "latitude", value: String(lat)), .init(name: "longitude", value: String(lng)),
            .init(name: "daily", value: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code"),
            .init(name: "temperature_unit", value: fahrenheit ? "fahrenheit" : "celsius"),
            .init(name: "timezone", value: "auto"), .init(name: "forecast_days", value: "2"),
        ]
        guard let url = c.url else { return nil }
        struct Daily: Decodable {
            var time: [String]
            var temperature_2m_max: [Double]
            var temperature_2m_min: [Double]
            var precipitation_probability_max: [Int?]
            var weather_code: [Int]
        }
        struct Res: Decodable { var daily: Daily }
        var req = URLRequest(url: url)
        req.timeoutInterval = 6
        guard let got = try? await URLSession.shared.data(for: req), let d = try? JSONDecoder().decode(Res.self, from: got.0).daily else { return nil }
        let key = DateFormatter.day.string(from: day)
        let i = d.time.firstIndex(of: key) ?? 0
        guard i < d.weather_code.count else { return nil }
        let desc = describe(d.weather_code[i])
        let hi = Int(d.temperature_2m_max[i].rounded()), lo = Int(d.temperature_2m_min[i].rounded())
        // A morning notification: the day's low is closest to "now".
        return WeatherInfo(temp: lo, high: hi, low: lo, rain: d.precipitation_probability_max[i], code: d.weather_code[i],
                           text: desc.text, icon: desc.icon, unit: fahrenheit ? "F" : "C")
    }
}

struct Summary: Decodable, Sendable {
    var date: String
    var weather: WeatherInfo?
    var triggered: [Reminder]
    var focus: [Reminder]
    var allDay: [Reminder]
    var later: [Reminder]
}

/// The morning summary notification, scheduled on the phone for the next morning.
enum Morning {
    static let id = "morning-summary"

    /// What will still be waiting at `at`: built from what the phone knows now.
    static func text(_ open: [Reminder], at: Date, weather: WeatherInfo?) -> (title: String, body: String) {
        let cal = Calendar.current
        let items = open.filter { $0.parentId == nil }
        let triggered = items.filter { r in
            guard let d = r.dueAt, r.expiresOn == nil else { return false }
            return d <= at && !(r.allDay && cal.isDate(d, inSameDayAs: at))
        }
        let allDay = items.filter { r in r.allDay && r.dueAt.map { cal.isDate($0, inSameDayAs: at) } == true }
        let later = items.filter { r in !r.allDay && (r.dueAt.map { $0 > at && cal.isDate($0, inSameDayAs: at) } ?? false) }
        let focus = items.filter(\.focused)
        func list(_ xs: [Reminder], _ n: Int = 3) -> String {
            xs.prefix(n).map(\.title).joined(separator: ", ") + (xs.count > n ? " +\(xs.count - n)" : "")
        }
        var parts: [String] = []
        if !triggered.isEmpty { parts.append("\(triggered.count) still to do: \(list(triggered))") }
        if !focus.isEmpty { parts.append("★ \(list(focus, 2))") }
        if !allDay.isEmpty { parts.append("Today: \(list(allDay))") }
        if !later.isEmpty { parts.append("Later: \(list(later, 2))") }
        let title = weather.map { "Good morning · \($0.line)" } ?? "Good morning ☀️"
        return (title, parts.isEmpty ? "Nothing waiting on you. Enjoy the day!" : parts.joined(separator: " · "))
    }

    /// Next time the summary goes out (today if it's still ahead, else tomorrow).
    static func nextFire(_ hhmm: String, now: Date = Date()) -> Date? {
        guard let hm = Alerts.parseHHMM(hhmm) else { return nil }
        let (h, m) = hm
        let cal = Calendar.current
        guard let today = cal.date(bySettingHour: h, minute: m, second: 0, of: now) else { return nil }
        return today > now ? today : cal.date(byAdding: .day, value: 1, to: today)
    }

    static func schedule(_ open: [Reminder], prefs: Prefs) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [id])
        guard let m = prefs.morning, m.on, let at = nextFire(m.time) else { return }
        var weather: WeatherInfo?
        if let lat = m.lat, let lng = m.lng { weather = await WeatherInfo.forecast(lat: lat, lng: lng, on: at) }
        let t = text(open, at: at, weather: weather)
        let content = UNMutableNotificationContent()
        content.title = t.title
        content.body = t.body
        content.sound = .default
        content.userInfo = ["summary": true]
        let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: at)
        try? await center.add(UNNotificationRequest(identifier: id, content: content,
                                                     trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)))
    }
}
