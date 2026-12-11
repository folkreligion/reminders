import ActivityKit
import AlarmKit
import AppIntents
import CryptoKit
import Foundation
import SwiftUI

/// What an alarm on the phone belongs to.
struct ReminderAlarm: AlarmMetadata {
    var reminderId: String
    /// Set for an early alarm ("1 hour before"): when it was meant to ring, in ms.
    var alertAt: Int?
}

/// Real alarms for reminders marked "Alarm": they ring like the Clock app, through
/// silent mode and Focus, until you mark the reminder done or snooze it.
@MainActor
final class Alarms {
    static let shared = Alarms()
    private let manager = AlarmManager.shared
    /// Only the soonest few are set on the phone; the rest follow as these pass.
    private let limit = 30
    nonisolated static let snoozeMinutes = 10

    var authorized: Bool { manager.authorizationState == .authorized }
    var undecided: Bool { manager.authorizationState == .notDetermined }
    var denied: Bool { manager.authorizationState == .denied }

    @discardableResult
    func requestPermission() async -> Bool {
        if undecided { _ = try? await manager.requestAuthorization() }
        return authorized
    }

    private struct Planned {
        var id: UUID
        var at: Date
        var reminder: Reminder
        var alertAt: Int?
    }

    private func plan(_ reminders: [Reminder], now: Date) -> [Planned] {
        var out: [Planned] = []
        for r in reminders where r.alarm && !r.isDone {
            guard let due = r.dueAt else { continue }
            if due > now { out.append(Planned(id: Self.uuid("\(r.id)@\(Int(due.timeIntervalSince1970))"), at: due, reminder: r)) }
            // Nudges ring as alarms too, until it's done.
            if r.nag {
                for t in Nudge.upcoming(due: due, every: r.nagMinutes, after: now, count: 4) {
                    out.append(Planned(id: Self.uuid("\(r.id)@\(Int(t.timeIntervalSince1970))"), at: t, reminder: r))
                }
            }
            guard r.snoozedFrom == nil else { continue }
            let done = Set((r.alertsDone ?? []).map { Int($0) })
            for a in Notifications.shared.alertTimes(r, due: due) where a.at > now {
                let ms = Int(a.at.timeIntervalSince1970 * 1000)
                if done.contains(ms) { continue }
                out.append(Planned(id: Self.uuid("\(r.id)#\(ms)"), at: a.at, reminder: r, alertAt: ms))
            }
        }
        return Array(out.sorted { $0.at < $1.at }.prefix(limit))
    }

    /// Makes the phone's alarms match the reminders: adds new ones, removes stale ones.
    func sync(_ reminders: [Reminder]) async {
        guard authorized else { return }
        let wanted = plan(reminders, now: Date())
        let ids = Set(wanted.map(\.id))
        let existing = (try? manager.alarms) ?? []
        for a in existing where !ids.contains(a.id) && a.state != .alerting && !Self.isFallback(a.id) {
            try? manager.cancel(id: a.id)
        }
        let have = Set(existing.map(\.id))
        // Forget offline snoozes that have already rung.
        let fallback = (UserDefaults.standard.stringArray(forKey: "fallbackAlarms") ?? []).filter { s in have.contains { $0.uuidString == s } }
        UserDefaults.standard.set(fallback, forKey: "fallbackAlarms")
        for p in wanted where !have.contains(p.id) {
            await schedule(id: p.id, at: p.at, reminder: p.reminder, alertAt: p.alertAt)
        }
    }

    func schedule(id: UUID, at: Date, reminder r: Reminder, alertAt: Int?) async {
        let stop = AlarmButton(text: alertAt == nil ? "Done" : "Stop", textColor: .white, systemImageName: alertAt == nil ? "checkmark" : "stop.fill")
        let snooze = AlarmButton(text: "Snooze \(Self.snoozeMinutes) min", textColor: .white, systemImageName: "moon.zzz.fill")
        let title = alertAt == nil ? r.title : "\(r.title) · \(r.dueText ?? "soon")"
        let alert = AlarmPresentation.Alert(
            title: LocalizedStringResource(stringLiteral: title),
            stopButton: stop,
            secondaryButton: snooze,
            secondaryButtonBehavior: .custom
        )
        let attributes = AlarmAttributes<ReminderAlarm>(
            presentation: AlarmPresentation(alert: alert),
            metadata: ReminderAlarm(reminderId: r.id, alertAt: alertAt),
            tintColor: .accentColor
        )
        let config = AlarmManager.AlarmConfiguration<ReminderAlarm>.alarm(
            schedule: .fixed(at),
            attributes: attributes,
            stopIntent: AlarmStopIntent(reminderId: r.id, alertAt: alertAt ?? 0),
            secondaryIntent: AlarmSnoozeIntent(reminderId: r.id, alertAt: alertAt ?? 0, title: r.title),
            sound: .named(AlarmSounds.file(AlarmSounds.current))
        )
        _ = try? await manager.schedule(id: id, configuration: config)
    }

    func cancelAll() {
        for a in (try? manager.alarms) ?? [] { try? manager.cancel(id: a.id) }
    }

    // MARK: Snoozes made without a connection

    /// A snooze that couldn't reach the server rings again anyway; kept until it has rung.
    func fallbackSnooze(reminderId: String, title: String) async {
        let id = UUID()
        var ids = UserDefaults.standard.stringArray(forKey: "fallbackAlarms") ?? []
        ids.append(id.uuidString)
        UserDefaults.standard.set(ids, forKey: "fallbackAlarms")
        let r = Reminder(id: reminderId, categoryId: nil, title: title, notes: "", dueAt: nil, allDay: false,
                         recurrence: nil, nag: false, nagMinutes: 10, alarm: true, alerts: [], alertsDone: nil,
                         alertSnoozedUntil: nil, completedAt: nil, source: "app", snoozedFrom: nil,
                         expiresOn: nil, storage: nil, place: nil, focused: false, createdAt: Date())
        await schedule(id: id, at: Date().addingTimeInterval(Double(Self.snoozeMinutes) * 60), reminder: r, alertAt: nil)
    }

    private static func isFallback(_ id: UUID) -> Bool {
        (UserDefaults.standard.stringArray(forKey: "fallbackAlarms") ?? []).contains(id.uuidString)
    }

    /// The same text always gives the same id, so each alarm is set only once.
    static func uuid(_ s: String) -> UUID {
        var b = Array(SHA256.hash(data: Data(s.utf8)).prefix(16))
        b[6] = (b[6] & 0x0f) | 0x50
        b[8] = (b[8] & 0x3f) | 0x80
        return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]))
    }
}

/// Brings the phone's notifications and alarms up to date from the server,
/// without the screens (used by alarm buttons and background refresh).
@MainActor
enum Sync {
    static func refresh() async {
        guard API.token != nil, let list = try? await API.get([Reminder].self, "/api/reminders") else { return }
        let me = try? await API.get(Me.self, "/api/me")
        let open = list.filter { !$0.isDone }
        Notifications.shared.schedule(open, allDayTime: me?.allDayTime ?? "09:00", alarmsOnPhone: Alarms.shared.authorized)
        await Alarms.shared.sync(open)
        NotificationCenter.default.post(name: .remindersChanged, object: nil)
    }
}

// MARK: Alarm buttons

/// "Done" marks the reminder done; "Stop" on an early alarm just stops that alarm.
struct AlarmStopIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Stop alarm"
    static let isDiscoverable = false

    @Parameter(title: "Reminder") var reminderId: String
    @Parameter(title: "Early alarm time") var alertAt: Int

    init() {}
    init(reminderId: String, alertAt: Int) {
        self.reminderId = reminderId
        self.alertAt = alertAt
    }

    func perform() async throws -> some IntentResult {
        let body: [String: Any] = alertAt > 0 ? ["dismissAlert": alertAt] : ["completed": true]
        _ = try? await API.send("/api/reminders/\(reminderId)", method: "PATCH", body: body)
        await Sync.refresh()
        return .result()
    }
}

struct AlarmSnoozeIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Snooze alarm"
    static let isDiscoverable = false

    @Parameter(title: "Reminder") var reminderId: String
    @Parameter(title: "Early alarm time") var alertAt: Int
    @Parameter(title: "Title") var reminderTitle: String

    init() {}
    init(reminderId: String, alertAt: Int, title: String) {
        self.reminderId = reminderId
        self.alertAt = alertAt
        self.reminderTitle = title
    }

    func perform() async throws -> some IntentResult {
        let until = API.iso(Date().addingTimeInterval(Double(Alarms.snoozeMinutes) * 60))
        // An early alarm's snooze leaves the reminder's own time alone.
        let body: [String: Any] = alertAt > 0 ? ["dismissAlert": alertAt, "alertSnoozeUntil": until] : ["snoozeUntil": until]
        do {
            try await API.send("/api/reminders/\(reminderId)", method: "PATCH", body: body)
            await Sync.refresh()
        } catch {
            await Alarms.shared.fallbackSnooze(reminderId: reminderId, title: reminderTitle)
        }
        return .result()
    }
}
