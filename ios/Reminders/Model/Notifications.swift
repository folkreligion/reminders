import Foundation
import UserNotifications
import CoreLocation

extension Notification.Name {
    /// A notification button changed a reminder; screens should reload.
    static let remindersChanged = Notification.Name("remindersChanged")
}

/// Schedules each reminder's notifications on the phone itself, so they arrive
/// on time even without a connection: one at its time, one per early alert,
/// and repeats for nagging and alarms.
final class Notifications: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    static let shared = Notifications()
    private let center = UNUserNotificationCenter.current()

    /// iOS keeps at most 64 pending notifications per app; leave a little room.
    private let limit = 60

    func setUp() {
        center.delegate = self
        let done = UNNotificationAction(identifier: "done", title: "Mark done", options: [])
        let snoozeHour = UNNotificationAction(identifier: "snooze", title: "Snooze 1 hour", options: [])
        let snoozeShort = UNNotificationAction(identifier: "snooze", title: "Snooze 10 min", options: [])
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "reminder", actions: [done, snoozeHour], intentIdentifiers: []),
            UNNotificationCategory(identifier: "alarm", actions: [done, snoozeShort], intentIdentifiers: []),
            UNNotificationCategory(identifier: "early", actions: [done, snoozeShort], intentIdentifiers: []),
            UNNotificationCategory(identifier: "place", actions: [done], intentIdentifiers: []),
        ])
    }

    @discardableResult
    func requestPermission() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    func permissionStatus() async -> UNAuthorizationStatus {
        await center.notificationSettings().authorizationStatus
    }

    func clearAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    // MARK: Scheduling

    private struct Planned {
        var at: Date
        var id: String
        var content: UNMutableNotificationContent
    }

    func schedule(_ reminders: [Reminder], allDayTime: String, alarmsOnPhone: Bool = false) {
        let now = Date()
        var plans: [Planned] = []
        for r in reminders where !r.isDone {
            guard let due = r.dueAt else { continue }
            // Real alarms ring for these instead (see Alarms).
            if r.alarm && alarmsOnPhone { continue }
            plans += plan(r, due: due, now: now)
        }
        // Places come first: iOS watches at most 20 of them per app.
        let places = Places.canWatch ? reminders.filter { !$0.isDone && $0.place != nil }.prefix(Places.limit) : []
        plans.sort { $0.at < $1.at }
        let chosen = plans.prefix(limit - places.count - 1) // one kept for the morning summary
        center.removeAllPendingNotificationRequests()
        for r in places { center.add(placeRequest(r, r.place!)) }
        for p in chosen {
            let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: p.at)
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
            center.add(UNNotificationRequest(identifier: p.id, content: p.content, trigger: trigger))
        }
    }

    /// Fires every time you arrive (or leave) until the reminder is done, even when the app isn't running.
    private func placeRequest(_ r: Reminder, _ p: Place) -> UNNotificationRequest {
        let region = CLCircularRegion(center: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng),
                                      radius: min(p.radius, 5000), identifier: r.id)
        region.notifyOnEntry = p.arriving
        region.notifyOnExit = !p.arriving
        let c = content(r, category: "place")
        c.interruptionLevel = .timeSensitive
        c.body = p.arriving ? "You're at \(p.name)" : "You left \(p.name)"
        return UNNotificationRequest(identifier: "\(r.id).place", content: c,
                                     trigger: UNLocationNotificationTrigger(region: region, repeats: true))
    }

    private func plan(_ r: Reminder, due: Date, now: Date) -> [Planned] {
        var out: [Planned] = []
        let timeText = r.allDay ? due.formatted(.dateTime.weekday(.abbreviated).month().day())
                                : due.formatted(date: .omitted, time: .shortened)

        // At its time, plus repeats: alarms every minute for a bit, nagging every N minutes.
        var times = [due]
        if r.alarm { times += [1, 2, 3, 5, 10].map { due.addingTimeInterval(Double($0) * 60) } }
        if r.nag { times += Nudge.upcoming(due: due, every: r.nagMinutes, after: now, count: 8) }
        for (i, t) in times.enumerated() where t > now {
            let c = content(r, category: r.alarm ? "alarm" : "reminder")
            if r.expiresOn != nil {
                c.body = "Expires \(expiryText(r)). Use it soon."
            } else {
                c.body = i == 0 ? (firstLine(r.notes) ?? (r.alarm ? "Alarm" : "Due now")) : "Nudge: still not done. Mark it done or snooze."
            }
            out.append(Planned(at: t, id: "\(r.id).\(i)", content: c))
        }

        // Early alerts ("1 hour before"), not for snoozed reminders.
        if r.snoozedFrom == nil {
            let done = Set(r.alertsDone ?? [])
            for a in alertTimes(r, due: due) where a.at > now && !done.contains(a.at.timeIntervalSince1970 * 1000) {
                let c = content(r, category: "early")
                c.body = "\(lead(a.minutes, allDay: r.allDay)) · \(timeText)"
                c.userInfo["alertAt"] = a.at.timeIntervalSince1970 * 1000
                out.append(Planned(at: a.at, id: "\(r.id).early.\(a.minutes)", content: c))
            }
        }
        return out
    }

    /// Same rules as the server: all-day alerts are whole days before at the same clock time.
    func alertTimes(_ r: Reminder, due: Date) -> [(minutes: Int, at: Date)] {
        var list: [(Int, Date)] = r.alerts.map { m in
            if r.allDay, m % 1440 == 0, let d = Calendar.current.date(byAdding: .day, value: -(m / 1440), to: due) { return (m, d) }
            return (m, due.addingTimeInterval(-Double(m) * 60))
        }
        if let s = r.alertSnoozedUntil, s < due { list.append((max(1, Int(due.timeIntervalSince(s) / 60)), s)) }
        return list
    }

    private func content(_ r: Reminder, category: String) -> UNMutableNotificationContent {
        let c = UNMutableNotificationContent()
        c.title = r.alarm ? "⏰ \(r.title)" : r.title
        c.sound = r.alarm ? UNNotificationSound(named: UNNotificationSoundName(AlarmSounds.file(AlarmSounds.current))) : .default
        c.categoryIdentifier = category
        c.interruptionLevel = r.alarm ? .timeSensitive : .active
        c.threadIdentifier = r.id
        c.userInfo = ["reminderId": r.id, "alarm": r.alarm]
        return c
    }

    private func firstLine(_ s: String) -> String? {
        let line = s.split(separator: "\n").first.map(String.init)?.trimmingCharacters(in: .whitespaces)
        return line?.isEmpty == false ? line : nil
    }

    private func expiryText(_ r: Reminder) -> String {
        guard let s = r.expiresOn, let d = DateFormatter.day.date(from: s) else { return "soon" }
        return d.formatted(.dateTime.weekday(.wide).month().day())
    }

    func lead(_ minutes: Int, allDay: Bool) -> String {
        if minutes == 1440 { return "Tomorrow" }
        return "In \(Alerts.describe(minutes).replacingOccurrences(of: " before", with: ""))"
    }

    // MARK: Showing and buttons

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let info = notification.request.content.userInfo
        // A reminder going off while the app is open: if others share its time, list them together.
        if let id = info["reminderId"] as? String, info["alertAt"] == nil {
            await MainActor.run { Router.shared.dueAnchor = DueAnchor(id: id, tapped: false) }
        }
        return [.banner, .sound, .list]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        if info["summary"] as? Bool == true {
            await MainActor.run { Router.shared.summary = true }
            return
        }
        guard let id = info["reminderId"] as? String else { return }
        let alarm = info["alarm"] as? Bool ?? false
        switch response.actionIdentifier {
        case "done":
            _ = try? await API.send("/api/reminders/\(id)", method: "PATCH", body: ["completed": true])
        case "snooze":
            if let alertAt = info["alertAt"] as? Double {
                // Snoozing an early alert leaves the reminder's own time alone.
                let until = Date().addingTimeInterval(600)
                _ = try? await API.send("/api/reminders/\(id)", method: "PATCH",
                                    body: ["dismissAlert": Int(alertAt), "alertSnoozeUntil": API.iso(until)])
            } else {
                let until = Date().addingTimeInterval(alarm ? 600 : 3600)
                _ = try? await API.send("/api/reminders/\(id)", method: "PATCH", body: ["snoozeUntil": API.iso(until)])
            }
        default:
            await MainActor.run { Router.shared.dueAnchor = DueAnchor(id: id, tapped: true) }
        }
        await MainActor.run { NotificationCenter.default.post(name: .remindersChanged, object: nil) }
    }
}

extension DateFormatter {
    /// "2026-12-20" for kitchen dates.
    static let day: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
}
