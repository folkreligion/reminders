import SwiftUI
import PhotosUI

/// Adding a reminder: type it in plain English, and the date, time, alarm,
/// nudge and place are all right there to set or adjust.
struct AddSheet: View {
    let target: AddTarget
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var creator = ""
    @State private var categoryId: String?
    @State private var focusTask = false
    @State private var hasDate = false
    @State private var allDay = false
    @State private var due = Date()
    /// Set once you change the date yourself; until then it follows what you type.
    @State private var dateTouched = false
    @State private var alarm = false
    @State private var nudge = false
    @State private var nudgeMinutes = 60
    @State private var place: Place?
    @State private var busy = false
    @State private var photo: PhotosPickerItem?
    /// Books, Movies, Music…: the match picked from the title search.
    @State private var picked: MediaMatch?
    @State private var searched = false
    @FocusState private var typing: Bool

    /// The list the sheet was opened from, and its sections, come first in the menu.
    private var familyOf: String? {
        guard let id = target.categoryId, let c = store.categories.first(where: { $0.id == id }) else { return nil }
        return c.parentId ?? c.id
    }

    private var category: Category? { categoryId.flatMap { id in store.categories.first { $0.id == id } } }
    private var allDayTime: String { store.me?.allDayTime ?? "09:00" }

    var body: some View {
        NavigationStack {
            Group {
                if let media = MediaKind(category) {
                    Form {
                        MediaAddForm(kind: media, categoryId: $categoryId, familyOf: familyOf, title: $text, creator: $creator,
                                     picked: $picked, searched: $searched) { item in addFromPhoto(item) }
                    }
                } else {
                    reminderForm
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle(MediaKind(category).map { "New \($0.noun)" } ?? "New reminder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(MediaKind(category) == nil ? "Add" : picked != nil ? "Add this one" : searched ? "Add as typed" : "Add") {
                        Task { await add() }
                    }
                    .bold()
                    .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                }
            }
            .onAppear {
                // "Nudge new reminders automatically" (Settings) starts it on; you can still switch it off.
                nudgeMinutes = store.prefs.nudgeMinutes ?? 60
                nudge = store.prefs.autoNudge ?? false
                categoryId = target.categoryId
                focusTask = target.focused
                text = target.text
                if let day = target.day {
                    hasDate = true
                    allDay = true
                    due = atAllDayTime(day)
                }
                detectDate(text)
                typing = true
            }
        }
        .presentationDetents([.large])
    }

    private func addFromPhoto(_ item: PhotosPickerItem) {
        let typed = MediaKind(category) == nil ? text : ""
        let c = categoryId
        dismiss()
        Task {
            guard let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) else {
                store.toast = "Couldn't open that photo"
                return
            }
            await store.addPhoto(img, text: typed, categoryId: c)
        }
    }

    private var reminderForm: some View {
            Form {
                Section {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        TextField(MediaKind(category) == nil ? "Call mom Friday 5pm" : "Title", text: $text, axis: .vertical)
                            .font(.system(.title3, design: .rounded))
                            .lineLimit(1...4)
                            .focused($typing)
                            .onChange(of: text) { _, t in detectDate(t) }
                        // Which list, like the bar that used to sit at the top.
                        CategoryMenu(categoryId: $categoryId, familyOf: familyOf)
                        PhotosPicker(selection: $photo, matching: .images) {
                            Image(systemName: "photo.badge.plus").foregroundStyle(Theme.tide).font(.title3)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Add from a photo or screenshot")
                    }
                    .onChange(of: photo) { _, item in
                        guard let item else { return }
                        photo = nil
                        addFromPhoto(item)
                    }
                } footer: {
                    Text(isLink(text)
                         ? "A link: the page is read and filed (a book, movie or album gets its cover and links; a product goes to Things to buy; anything else to Websites)."
                         : "Type when, like “tomorrow 3pm” or “every Monday”: the date below fills in by itself.")
                }

                Section("When") {
                    Toggle(isOn: Binding(get: { hasDate }, set: { hasDate = $0; dateTouched = true })) {
                        Label("Date", systemImage: "calendar")
                    }
                    if !hasDate {
                        TimeChips(day: nil) { d in
                            due = d
                            hasDate = true
                            allDay = false
                            dateTouched = true
                        }
                    }
                    if hasDate {
                        Toggle(isOn: Binding(get: { allDay }, set: { allDay = $0; dateTouched = true })) {
                            Label("All day", systemImage: "sun.max")
                        }
                        DatePicker("Day",
                                   selection: Binding(get: { due }, set: { due = keepTime(of: due, on: $0); dateTouched = true }),
                                   displayedComponents: [.date])
                        if !allDay {
                            // Scroll the wheel, or tap a quick time.
                            DatePicker("Time", selection: Binding(get: { due }, set: { due = $0; dateTouched = true }),
                                       displayedComponents: [.hourAndMinute])
                                .datePickerStyle(.wheel)
                                .frame(maxHeight: 130)
                                .clipped()
                        }
                        TimeChips(day: due) { d in
                            due = d
                            allDay = false
                            dateTouched = true
                        }
                        if allDay {
                            Text("Goes off at \(Alerts.clockLabel(allDayTime)).").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }

                Section {
                    Toggle(isOn: $alarm) { Label("Alarm", systemImage: "alarm.fill") }
                        .onChange(of: alarm) { _, on in if on { Task { await Alarms.shared.requestPermission() } } }
                    Toggle(isOn: $nudge) { Label("Nudge me until it's done", systemImage: "bell.and.waves.left.and.right") }
                    if nudge {
                        Picker("How often", selection: $nudgeMinutes) {
                            ForEach(Nudge.choices, id: \.self) { Text(Nudge.label($0)).tag($0) }
                        }
                    }
                } footer: {
                    if (alarm || nudge) && !hasDate { Text("Alarms and nudges start at the reminder's time, so give it a date.") }
                }

                PlaceSection(place: $place)

                Section {
                    Toggle(isOn: $focusTask) { Label("Focus task", systemImage: "star.fill") }.tint(Theme.amber)
                }
            }
    }

    /// `day` with the time of day from `time`.
    private func keepTime(of time: Date, on day: Date) -> Date {
        let c = Calendar.current.dateComponents([.hour, .minute], from: time)
        return Calendar.current.date(bySettingHour: c.hour ?? 9, minute: c.minute ?? 0, second: 0, of: day) ?? day
    }

    /// Fills the date in from what's typed ("friday 3pm"), unless you've set it yourself.
    private func detectDate(_ t: String) {
        guard !dateTouched, let found = TypedDate.find(in: t) else { return }
        hasDate = true
        allDay = !found.hasTime
        due = found.hasTime ? found.date : atAllDayTime(found.date)
    }

    private func atAllDayTime(_ d: Date) -> Date {
        let (h, m) = Alerts.parseHHMM(allDayTime) ?? (9, 0)
        return Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: d) ?? d
    }

    private func add() async {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !busy else { return }
        busy = true
        defer { busy = false }
        // A pasted link: read the page and file it.
        let kind = category?.kind
        if isLink(t) && kind != "recipes" && !store.isPlaces(categoryId) {
            dismiss()
            await store.addLink(t, categoryId: categoryId)
            return
        }
        if MediaKind(category) != nil {
            let c = creator.trimmingCharacters(in: .whitespaces)
            let added: Reminder?
            if let p = picked { added = await store.addMedia(p, categoryId: categoryId) }
            // Searched, and none was right: as typed. Not searched: the server looks it up.
            else if searched { added = await store.addMediaAsTyped(t, creator: c, categoryId: categoryId) }
            else { added = await store.add(t, categoryId: categoryId, creator: c) }
            if added != nil { dismiss() }
            return
        }
        // The server reads dates from the text; a date you picked yourself wins.
        guard let r = await store.add(t, categoryId: categoryId, creator: creator, focused: focusTask,
                                      day: !dateTouched && hasDate && allDay ? due : nil) else { return }
        var f: [String: Any] = [:]
        if dateTouched {
            f["dueAt"] = hasDate ? API.iso(allDay ? atAllDayTime(due) : due) : NSNull()
            f["allDay"] = hasDate && allDay
        }
        if alarm { f["alarm"] = true }
        if nudge && hasDate { f["nag"] = true; f["nagMinutes"] = nudgeMinutes }
        else if !nudge && r.nag { f["nag"] = false }
        if let place { f["place"] = place.json }
        if !f.isEmpty { await store.update(r.id, f) }
        dismiss()
    }
}

/// Finds a date in typed text, for a live preview (the server does the real reading).
enum TypedDate {
    struct Found { var date: Date; var hasTime: Bool }

    static func find(in text: String) -> Found? {
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.date.rawValue) else { return nil }
        let range = NSRange(text.startIndex..., in: text)
        guard let m = detector.firstMatch(in: text, options: [], range: range), let date = m.date,
              let r = Range(m.range, in: text) else { return nil }
        let words = text[r].lowercased()
        let hasTime = words.range(of: #"\d\s*(am|pm|a\.m|p\.m)|\d:\d\d|noon|midnight|tonight|morning|afternoon|evening|\bat\s+\d"#,
                                  options: .regularExpression) != nil
        return Found(date: date, hasTime: hasTime)
    }
}
