import SwiftUI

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
    @FocusState private var typing: Bool

    private var category: Category? { categoryId.flatMap { id in store.categories.first { $0.id == id } } }
    private var allDayTime: String { store.me?.allDayTime ?? "09:00" }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Call mom Friday 5pm", text: $text, axis: .vertical)
                        .font(.system(.title3, design: .rounded))
                        .lineLimit(1...4)
                        .focused($typing)
                        .onChange(of: text) { _, t in detectDate(t) }
                    if let media = MediaKind(category) {
                        TextField(media.creatorLabel, text: $creator).textInputAutocapitalization(.words)
                    }
                } footer: {
                    Text("Type when, like “tomorrow 3pm” or “every Monday”: the date below fills in by itself.")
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

                Section("Put it in") {
                    TwoLevelChips(categoryId: $categoryId)
                    Toggle(isOn: $focusTask) { Label("Focus task", systemImage: "scope") }.tint(Theme.coral)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle("New reminder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { Task { await add() } }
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
