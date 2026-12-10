import Foundation
import Observation

/// Everything the screens show, kept in sync with the server.
@MainActor
@Observable
final class Store {
    var reminders: [Reminder] = []
    var categories: [Category] = []
    var me: Me?
    var signedIn = API.token != nil
    var loading = false
    /// Shown briefly at the bottom of the screen ("Added to Work").
    var toast: String?
    var error: String?

    private struct PatchResult: Decodable {
        var reminder: Reminder
        var spawned: Reminder?
    }

    private struct TokenResult: Decodable { var token: String }

    // MARK: Account

    func signIn(email: String, password: String, newAccount: Bool) async throws {
        var body: [String: Any] = ["email": email, "password": password]
        if newAccount { body["timezone"] = TimeZone.current.identifier }
        API.token = nil
        let res = try await API.get(TokenResult.self, newAccount ? "/api/auth/signup" : "/api/auth/login", method: "POST", body: body)
        guard !res.token.isEmpty else { throw API.Failure.server("Sign-in didn't complete. Try again.") }
        API.token = res.token
        signedIn = true
        await load()
    }

    func signOut() {
        API.token = nil
        signedIn = false
        reminders = []
        categories = []
        me = nil
        Notifications.shared.clearAll()
        Alarms.shared.cancelAll()
    }

    func deleteAccount() async throws {
        try await API.send("/api/me", method: "DELETE")
        signOut()
    }

    func setAllDayTime(_ hhmm: String) async {
        do {
            try await API.send("/api/me", method: "PATCH", body: ["allDayTime": hhmm])
            me?.allDayTime = hhmm
            await load()
        } catch { show(error) }
    }

    // MARK: Loading

    func load() async {
        guard signedIn else { return }
        loading = true
        defer { loading = false }
        do {
            async let r = API.get([Reminder].self, "/api/reminders")
            async let c = API.get([Category].self, "/api/categories")
            async let m = API.get(Me.self, "/api/me")
            (reminders, categories, me) = try await (r, c, m)
            if me?.timezone != TimeZone.current.identifier {
                // Keep the server's time zone in step with the phone's.
                _ = try? await API.send("/api/me", method: "PATCH", body: ["timezone": TimeZone.current.identifier])
            }
            reschedule()
        } catch { show(error) }
    }

    func reschedule() {
        let open = reminders.filter { !$0.isDone }
        Task {
            // Ask for alarm permission the first time a reminder needs one.
            if open.contains(where: \.alarm) && Alarms.shared.undecided { await Alarms.shared.requestPermission() }
            if open.contains(where: { $0.place != nil }) && Places.shared.status == .notDetermined {
                _ = await Places.shared.requestPermission()
            }
            Notifications.shared.schedule(open, allDayTime: me?.allDayTime ?? "09:00", alarmsOnPhone: Alarms.shared.authorized)
            await Alarms.shared.sync(open)
        }
    }

    // MARK: Changes

    /// Adds from typed text; the server reads dates, repeats and #tags.
    func add(_ text: String, categoryId: String?, creator: String? = nil) async -> Bool {
        var body: [String: Any] = ["text": text]
        body["categoryId"] = categoryId ?? NSNull()
        if let creator, !creator.isEmpty { body["creator"] = creator }
        do {
            let r = try await API.get(Reminder.self, "/api/reminders", method: "POST", body: body)
            reminders.append(r)
            if r.categoryId != categoryId { toast = "Added to \(categories.label(for: r.categoryId))" }
            reschedule()
            return true
        } catch {
            show(error)
            return false
        }
    }

    /// Changes some fields. Use NSNull() to clear one (e.g. "dueAt").
    func update(_ id: String, _ fields: [String: Any]) async {
        do {
            let res = try await API.get(PatchResult.self, "/api/reminders/\(id)", method: "PATCH", body: fields)
            if let i = reminders.firstIndex(where: { $0.id == id }) { reminders[i] = res.reminder }
            if let next = res.spawned { reminders.append(next) }
            reschedule()
        } catch { show(error) }
    }

    func complete(_ r: Reminder, _ done: Bool = true) async {
        if let i = reminders.firstIndex(where: { $0.id == r.id }) {
            reminders[i].completedAt = done ? Date() : nil // feels instant
        }
        await update(r.id, ["completed": done])
    }

    func snooze(_ r: Reminder, until: Date) async {
        await update(r.id, ["snoozeUntil": API.iso(until)])
        toast = "Snoozed until \(until.formatted(date: .omitted, time: .shortened))"
    }

    func delete(_ r: Reminder) async {
        reminders.removeAll { $0.id == r.id }
        do {
            try await API.send("/api/reminders/\(r.id)", method: "DELETE")
        } catch { show(error) }
        reschedule()
    }

    func addCategory(_ name: String, parentId: String? = nil) async {
        var body: [String: Any] = ["name": name]
        if let parentId { body["parentId"] = parentId }
        do {
            let c = try await API.get(Category.self, "/api/categories", method: "POST", body: body)
            categories.append(c)
        } catch { show(error) }
    }

    private func show(_ e: Error) {
        if case API.Failure.signedOut = e { signOut() }
        error = e.localizedDescription
    }
}
