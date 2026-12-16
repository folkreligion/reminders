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
    @State private var year = ""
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
    /// "Date and time" switched on (it also shows when a date is typed or picked).
    @State private var whenOpen = false
    /// Places to Go: the spot picked on the map, and what to save with it.
    @State private var spot: Spots.Found?
    @State private var spotResults: [Spots.Found] = []
    @State private var finding = false
    @State private var cuisine = ""
    @State private var website = ""
    @State private var placeNotes = ""

    /// Places to Go (or one of its sections): the place form.
    private var placesRoot: Category? {
        guard let c = category else { return nil }
        let root = c.parentId.flatMap { pid in store.categories.first { $0.id == pid } } ?? c
        return root.kind == "places" ? root : nil
    }
    private var showWhen: Bool { whenOpen || hasDate }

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
                                     year: $year, picked: $picked, searched: $searched) { item in addFromPhoto(item) }
                    }
                } else if let root = placesRoot {
                    placeForm(root)
                } else {
                    reminderForm
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle(MediaKind(category).map { "New \($0.noun)" } ?? (placesRoot != nil ? "New place" : "New reminder"))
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

                dateToggle
                if showWhen { whenSections }

                PlaceSection(place: $place)

                Section {
                    Toggle(isOn: $focusTask) { Label("Focus task", systemImage: "star.fill") }.tint(Theme.amber)
                }
            }
    }

    /// Date, time, alarm and nudge stay out of the way until you want them.
    private var dateToggle: some View {
        Section {
            Toggle(isOn: Binding(get: { showWhen }, set: { on in
                whenOpen = on
                if !on {
                    hasDate = false
                    dateTouched = true
                    alarm = false
                    nudge = false
                }
            })) { Label("Date and time", systemImage: "calendar.badge.clock") }
        }
    }

    @ViewBuilder private var whenSections: some View {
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

    }

    /// Places to Go: where, which section, found on the map, cuisine (restaurants), website and notes.
    private func placeForm(_ root: Category) -> some View {
        let family = [root] + store.categories.sections(of: root.id)
        return Form {
            Section {
                TextField("Blue Bottle Coffee Oakland", text: $text, axis: .vertical)
                    .font(.system(.title3, design: .rounded))
                    .lineLimit(1...3)
                    .focused($typing)
                    .onChange(of: text) { _, _ in spotResults = [] }
                Picker("List", selection: $categoryId) {
                    ForEach(family) { c in Text(c.id == root.id ? "\(c.name) (general)" : c.name).tag(Optional(c.id)) }
                }
                if let f = spot {
                    HStack {
                        Image(systemName: "mappin.circle.fill").foregroundStyle(Theme.tide)
                        VStack(alignment: .leading) {
                            Text(f.spot.name).font(.subheadline.weight(.semibold))
                            if let a = f.spot.address { Text(a).font(.caption).foregroundStyle(.secondary) }
                        }
                        Spacer()
                        Button("Change") { spot = nil }.buttonStyle(.borderless).font(.caption)
                    }
                } else {
                    Button {
                        Task { await findSpots() }
                    } label: {
                        HStack {
                            Label("Find it on the map", systemImage: "magnifyingglass")
                            if finding { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty || finding)
                    ForEach(Array(spotResults.enumerated()), id: \.offset) { _, f in
                        Button {
                            spot = f
                            if text.trimmingCharacters(in: .whitespaces).isEmpty { text = f.spot.name }
                            if website.isEmpty, let w = f.website { website = w }
                            spotResults = []
                        } label: {
                            VStack(alignment: .leading) {
                                Text(f.spot.name).foregroundStyle(.primary)
                                if let a = f.spot.address { Text(a).font(.caption).foregroundStyle(.secondary) }
                            }
                        }
                    }
                }
            } header: {
                Text("Where would you like to go?")
            } footer: {
                if spot == nil { Text("Not picked? It's found on the map for you when you add it.") }
            }

            Section {
                if category?.isRestaurants ?? false {
                    HStack {
                        TextField("Cuisine (Thai, Pizza…)", text: $cuisine)
                        Menu {
                            ForEach(Spots.cuisines, id: \.self) { c in Button(c) { cuisine = c } }
                        } label: { Image(systemName: "fork.knife") }
                        .accessibilityLabel("Pick a cuisine")
                    }
                }
                TextField("Website", text: $website)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Notes", text: $placeNotes, axis: .vertical).lineLimit(2...6)
            }

            dateToggle
            if showWhen { whenSections }

            Section {
                Toggle(isOn: $focusTask) { Label("Focus task", systemImage: "star.fill") }.tint(Theme.amber)
            }
        }
    }

    private func findSpots() async {
        let q = text.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return }
        finding = true
        defer { finding = false }
        let near = Spots.center(store.reminders.filter { store.isPlaces($0.categoryId) })
        spotResults = await Spots.search(q, near: near)
        if spotResults.isEmpty { store.toast = "Couldn't find “\(q)” on the map" }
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
            let y = Int(year).flatMap { (1000...2200).contains($0) ? $0 : nil }
            let added: Reminder?
            if var p = picked {
                if p.year == nil { p.year = y }
                added = await store.addMedia(p, categoryId: categoryId)
            }
            // Searched, and none was right: as typed. Not searched: the server looks it up.
            else if searched { added = await store.addMediaAsTyped(t, creator: c, year: y, categoryId: categoryId) }
            else { added = await store.add(t, categoryId: categoryId, creator: c, year: y) }
            if added != nil { dismiss() }
            return
        }
        let isPlace = placesRoot != nil
        // The server reads dates from the text; a date you picked yourself wins.
        guard let r = await store.add(t, categoryId: categoryId, creator: creator, focused: focusTask,
                                      day: !dateTouched && hasDate && allDay ? due : nil,
                                      locate: !isPlace || spot == nil) else { return }
        var f: [String: Any] = [:]
        if isPlace {
            if let spot { f["spot"] = spot.spot.json }
            let w = website.trimmingCharacters(in: .whitespaces)
            if !w.isEmpty { f["url"] = w.hasPrefix("http") ? w : "https://\(w)" }
            let c = cuisine.trimmingCharacters(in: .whitespaces)
            if !c.isEmpty, category?.isRestaurants ?? false { f["cuisine"] = c }
            let n = placeNotes.trimmingCharacters(in: .whitespacesAndNewlines)
            if !n.isEmpty { f["notes"] = n }
        }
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
