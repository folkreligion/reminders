import Foundation
import Observation
import UIKit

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
    /// Links shown with the toast for something just added from a photo.
    var toastLinks: [WebLink] = []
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
            // A reload that started before a delete finished mustn't bring it back.
            if !deleting.isEmpty { reminders.removeAll { deleting.contains($0.id) || deleting.contains($0.parentId ?? "") } }
            if me?.timezone != TimeZone.current.identifier {
                // Keep the server's time zone in step with the phone's.
                _ = try? await API.send("/api/me", method: "PATCH", body: ["timezone": TimeZone.current.identifier])
            }
            reschedule()
        } catch { show(error) }
    }

    func reschedule() {
        let open = reminders.filter { !$0.isDone }
        AlarmSounds.current = prefs.alarmSound ?? "classic"
        Task {
            // Ask for alarm permission the first time a reminder needs one.
            if open.contains(where: \.alarm) && Alarms.shared.undecided { await Alarms.shared.requestPermission() }
            if open.contains(where: { $0.place != nil }) && Places.shared.status == .notDetermined {
                _ = await Places.shared.requestPermission()
            }
            Notifications.shared.schedule(open, allDayTime: me?.allDayTime ?? "09:00", alarmsOnPhone: Alarms.shared.authorized)
            await Morning.schedule(open, prefs: prefs)
            await Alarms.shared.sync(open)
        }
    }

    // MARK: Changes

    /// Adds from typed text; the server reads dates, repeats and #tags.
    @discardableResult
    func add(_ text: String, categoryId: String?, creator: String? = nil, focused: Bool = false, day: Date? = nil, parentId: String? = nil,
             year: Int? = nil, locate shouldLocate: Bool = true) async -> Reminder? {
        var body: [String: Any] = ["text": text]
        if let parentId { body["parentId"] = parentId }
        // From a day's list: that day, unless the text names its own date.
        if let day { body["day"] = DateFormatter.day.string(from: day) }
        body["categoryId"] = categoryId ?? NSNull()
        if let creator, !creator.isEmpty { body["creator"] = creator }
        if let year { body["year"] = year }
        do {
            var r = try await API.get(Reminder.self, "/api/reminders", method: "POST", body: body)
            if focused {
                r.focused = true
                _ = try? await API.send("/api/reminders/\(r.id)", method: "PATCH", body: ["focused": true])
            }
            reminders.append(r)
            if r.categoryId != categoryId && parentId == nil { toast = "Added to \(categories.label(for: r.categoryId))" }
            if shouldLocate, isPlaces(r.categoryId), r.spot == nil { Task { await locate(r) } }
            if isRecipes(r.categoryId), parentId == nil, let u = r.url, !u.isEmpty { Task { await importRecipe(r.id) } }
            reschedule()
            return r
        } catch {
            show(error)
            return nil
        }
    }

    /// In Recipes (or one of its sections).
    func isRecipes(_ categoryId: String?) -> Bool {
        guard let c = categories.first(where: { $0.id == categoryId }) else { return false }
        if c.kind == "recipes" { return true }
        return categories.first { $0.id == c.parentId }?.kind == "recipes"
    }

    private struct RecipeResult: Decodable {
        var reminder: Reminder
        var steps: [Reminder]
        var ingredients: Int
        var stepCount: Int
    }

    /// Reads the recipe at the reminder's link (or the given one) and adds its
    /// ingredients and steps as the reminder's own items, like on the website.
    func importRecipe(_ id: String, url: String? = nil) async {
        toast = "Reading the recipe…"
        var body: [String: Any] = [:]
        if let url { body["url"] = url }
        do {
            let res = try await API.get(RecipeResult.self, "/api/reminders/\(id)/recipe", method: "POST", body: body)
            if let i = reminders.firstIndex(where: { $0.id == id }) { reminders[i] = res.reminder }
            let have = Set(reminders.map(\.id))
            reminders.append(contentsOf: res.steps.filter { !have.contains($0.id) })
            toast = res.steps.isEmpty
                ? "Nothing new in that recipe"
                : "Added \(res.ingredients) ingredient\(res.ingredients == 1 ? "" : "s") and \(res.stepCount) step\(res.stepCount == 1 ? "" : "s")"
        } catch {
            toast = nil
            show(error)
        }
    }

    /// A recipe's ingredients onto the grocery list.
    func addToGroceries(_ items: [String]) async {
        let groc = categories.first { $0.kind == "groceries" && $0.parentId == nil }
        var n = 0
        for t in items {
            let body: [String: Any] = ["text": t.replacingOccurrences(of: "#", with: ""), "title": t, "categoryId": groc?.id ?? NSNull()]
            if let r = try? await API.get(Reminder.self, "/api/reminders", method: "POST", body: body) {
                reminders.append(r)
                n += 1
            }
        }
        toast = "Added \(n) to \(groc?.name ?? "Inbox")"
    }

    /// Open reminders due within a minute of this one (it included), not alarms.
    func sameTime(_ id: String) -> [String] {
        guard let r = reminders.first(where: { $0.id == id }), let due = r.dueAt else { return [id] }
        let now = Date()
        let group = reminders.filter { x in
            guard !x.isDone, x.parentId == nil, !x.alarm, let d = x.dueAt else { return false }
            return abs(d.timeIntervalSince(due)) < 60 && d <= max(now, due)
        }.map(\.id)
        return group.contains(id) ? group : [id] + group
    }

    /// In Places to Go (or one of its sections).
    func isPlaces(_ categoryId: String?) -> Bool {
        guard let c = categories.first(where: { $0.id == categoryId }) else { return false }
        if c.kind == "places" { return true }
        return categories.first { $0.id == c.parentId }?.kind == "places"
    }

    /// Puts a new place on the map, with its website when Maps knows it.
    func locate(_ r: Reminder) async {
        let near = Spots.center(reminders.filter { isPlaces($0.categoryId) })
        guard let hit = await Spots.search(r.title, near: near).first else {
            toast = "Couldn't find “\(r.title)” on the map"
            return
        }
        var f: [String: Any] = ["spot": hit.spot.json]
        if r.url == nil, let w = hit.website { f["url"] = w }
        await update(r.id, f)
    }

    private struct PhotoResult: Decodable {
        var reminder: Reminder
        var place: String
        var detail: String?
        var links: [WebLink]
        enum CodingKeys: String, CodingKey { case reminder, place = "where", detail, links }
    }

    /// A reminder from a photo: the text is read on the phone, then the server
    /// looks up the book, movie, show, product or website it shows and files it
    /// in the matching Media section.
    func addPhoto(_ image: UIImage, text: String = "", categoryId: String?) async {
        toast = "Reading the photo…"
        let imageText = await Screenshots.readText(image)
        guard let jpeg = Screenshots.jpeg(image) else { error = "Couldn't read that photo"; return }
        toast = "Looking it up…"
        var fields = ["imageText": String(imageText.prefix(20_000)), "text": text]
        if let categoryId { fields["categoryId"] = categoryId }
        do {
            let data = try await API.upload("/api/reminders/photo", fields: fields, jpeg: jpeg)
            let res = try API.decoder.decode(PhotoResult.self, from: data)
            reminders.append(res.reminder)
            toastLinks = Array(res.links.prefix(4))
            toast = "Added “\(res.reminder.title)” to \(res.place)" + (res.detail.map { " · \($0)" } ?? "")
            reschedule()
        } catch {
            toast = nil
            show(error)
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

    /// Reminders being deleted right now, kept out of any reload that overlaps.
    private var deleting: Set<String> = []

    func delete(_ r: Reminder) async {
        deleting.insert(r.id)
        reminders.removeAll { $0.id == r.id || $0.parentId == r.id }
        do {
            try await API.send("/api/reminders/\(r.id)", method: "DELETE")
        } catch {
            // Didn't delete: show it again.
            deleting.remove(r.id)
            show(error)
            await load()
            return
        }
        // Keep hiding it a little longer, for a reload that started before the delete.
        Task {
            try? await Task.sleep(for: .seconds(15))
            deleting.remove(r.id)
        }
        reschedule()
    }

    /// Steps (subtasks) of a reminder, oldest first.
    func steps(of id: String) -> [Reminder] {
        reminders.filter { $0.parentId == id }.sorted { $0.createdAt < $1.createdAt }
    }

    /// Saves a hand-arranged order ("reminders" or "categories").
    func reorder(_ kind: String, ids: [String]) async {
        for (i, id) in ids.enumerated() {
            if kind == "reminders", let j = reminders.firstIndex(where: { $0.id == id }) { reminders[j].position = Double(i) }
            if kind == "categories", let j = categories.firstIndex(where: { $0.id == id }) { categories[j].position = i }
        }
        do { try await API.send("/api/reorder", method: "POST", body: ["kind": kind, "ids": ids]) } catch { show(error) }
    }

    var prefs: Prefs { me?.prefs ?? Prefs() }

    /// Changes account settings (shared with the website). Only the given keys change.
    func savePrefs(_ patch: [String: Any], apply: (inout Prefs) -> Void) async {
        var p = prefs
        apply(&p)
        me?.prefs = p
        do { try await API.send("/api/me", method: "PATCH", body: ["prefs": patch]) } catch { show(error) }
    }

    func isFolded(_ key: String) -> Bool { prefs.collapsed?.contains(key) ?? false }

    func toggleFolded(_ key: String) {
        var set = Set(prefs.collapsed ?? [])
        if set.contains(key) { set.remove(key) } else { set.insert(key) }
        let list = Array(set)
        Task { await savePrefs(["collapsed": list]) { $0.collapsed = list } }
    }

    @discardableResult
    func addCategory(_ name: String, parentId: String? = nil) async -> Category? {
        var body: [String: Any] = ["name": name]
        if let parentId { body["parentId"] = parentId }
        do {
            let c = try await API.get(Category.self, "/api/categories", method: "POST", body: body)
            categories.append(c)
            return c
        } catch {
            show(error)
            return nil
        }
    }

    /// Changes a category's name, color, symbol or type. NSNull() clears the symbol.
    func updateCategory(_ id: String, _ fields: [String: Any]) async {
        do {
            let c = try await API.get(Category.self, "/api/categories/\(id)", method: "PATCH", body: fields)
            if let i = categories.firstIndex(where: { $0.id == id }) { categories[i] = c }
        } catch { show(error) }
    }

    /// Its reminders move to the Inbox; its sections become categories.
    func deleteCategory(_ id: String) async {
        do {
            try await API.send("/api/categories/\(id)", method: "DELETE")
            await load()
        } catch { show(error) }
    }

    private func show(_ e: Error) {
        if case API.Failure.signedOut = e { signOut() }
        error = e.localizedDescription
    }
}
