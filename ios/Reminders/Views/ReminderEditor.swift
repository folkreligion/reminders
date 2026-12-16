import SwiftUI
import MapKit

/// Edits one reminder. Changes are saved when you leave the screen.
struct ReminderEditor: View {
    let id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft: Reminder?
    @State private var original: Reminder?
    @State private var confirmDelete = false

    var body: some View {
        Group {
            if let binding = Binding($draft) {
                form(binding)
            } else {
                ContentUnavailableView("Reminder not found", systemImage: "questionmark")
            }
        }
        .navigationTitle("Details")
        .navigationBarTitleDisplayMode(.inline)
        .scrollContentBackground(.hidden)
        .background(Theme.page.ignoresSafeArea())
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                if draft != nil {
                    Button {
                        draft?.focused.toggle()
                    } label: {
                        Label(draft?.focused == true ? "Focus task" : "Add to Focus", systemImage: draft?.focused == true ? "star.fill" : "star")
                            .labelStyle(.titleAndIcon)
                            .foregroundStyle(draft?.focused == true ? Theme.amber : .secondary)
                    }
                }
            }
            ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.bold() }
        }
        .onAppear {
            if draft == nil, let r = store.reminders.first(where: { $0.id == id }) {
                draft = r
                original = r
            }
        }
        .onDisappear { save() }
    }

    private var allDayTime: String { store.me?.allDayTime ?? "09:00" }

    private func form(_ r: Binding<Reminder>) -> some View {
        Form {
            let media = MediaHead(notes: r.wrappedValue.notes).flatMap { MediaKind(rawValue: $0.kind) } ?? store.mediaKind(r.wrappedValue.categoryId)
            if let media {
                // Cover, title, author, links once, and "Find the right match".
                MediaEditSection(r: r, kind: media)
            } else {
                Section {
                    TextField("Title", text: r.title, axis: .vertical)
                        .font(.headline)
                    TextField("Notes", text: r.notes, axis: .vertical)
                        .lineLimit(3...10)
                }
            }

            let links = WebLink.inNotes(r.wrappedValue.notes + "\n" + (r.wrappedValue.url ?? ""))
            if !links.isEmpty && media == nil {
                Section("Links") {
                    ForEach(links) { l in
                        if let u = URL(string: l.url) {
                            Link(destination: u) { Label(l.label, systemImage: "arrow.up.right.square") }
                        }
                    }
                }
            }

            if store.isRecipes(r.wrappedValue.categoryId) {
                RecipeGroceriesSection(notes: r.wrappedValue.notes, parentId: r.wrappedValue.id)
            }

            if store.isPlaces(r.wrappedValue.categoryId) || r.wrappedValue.spot != nil {
                SpotSection(r: r)
            } else {
                let isRecipe = store.isRecipes(r.wrappedValue.categoryId)
                if isRecipe || (!(original?.url ?? "").isEmpty && media == nil) {
                    Section(isRecipe ? "Recipe link" : "Website") {
                        TextField("Paste a link from any website", text: Binding(
                            get: { r.wrappedValue.url ?? "" },
                            set: { v in
                                let t = v.trimmingCharacters(in: .whitespaces)
                                r.wrappedValue.url = t.isEmpty ? nil : t
                            }
                        ))
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        if isRecipe, let u = r.wrappedValue.url, !u.isEmpty {
                            let had = !store.steps(of: r.wrappedValue.id).isEmpty
                            Button(had ? "Read the recipe again" : "Get ingredients & steps from the link",
                                   systemImage: had ? "arrow.clockwise" : "square.and.arrow.down") {
                                let full = u.hasPrefix("http://") || u.hasPrefix("https://") ? u : "https://\(u)"
                                Task { await store.importRecipe(r.wrappedValue.id, url: full) }
                            }
                        }
                    }
                }
            }

            if store.categories.first(where: { $0.id == r.wrappedValue.categoryId })?.kind == "kitchen" {
                KitchenSection(r: r)
            }

            StepsSection(parent: r.wrappedValue)

            Section("When") {
                Toggle("Date", isOn: Binding(
                    get: { r.wrappedValue.dueAt != nil },
                    set: { on in
                        r.wrappedValue.dueAt = on ? nextHour() : nil
                        if !on { r.wrappedValue.recurrence = nil; r.wrappedValue.alerts = [] }
                    }
                ))
                if r.wrappedValue.dueAt != nil {
                    Toggle("All day", isOn: Binding(
                        get: { r.wrappedValue.allDay },
                        set: { on in
                            r.wrappedValue.allDay = on
                            if on, let d = r.wrappedValue.dueAt { r.wrappedValue.dueAt = atAllDayTime(d) }
                            // Minute alerts don't fit all-day reminders and vice versa.
                            r.wrappedValue.alerts = r.wrappedValue.alerts.filter { on ? $0 % 1440 == 0 : true }
                        }
                    ))
                    DatePicker("Date", selection: Binding(
                        get: { r.wrappedValue.dueAt ?? Date() },
                        set: { r.wrappedValue.dueAt = r.wrappedValue.allDay ? atAllDayTime($0) : $0 }
                    ), displayedComponents: r.wrappedValue.allDay ? [.date] : [.date, .hourAndMinute])
                    TimeChips(day: r.wrappedValue.dueAt) { d in
                        r.wrappedValue.allDay = false
                        r.wrappedValue.dueAt = d
                    }
                    if r.wrappedValue.allDay {
                        Text("Goes off at \(Alerts.clockLabel(allDayTime)). Change this in Settings.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    Picker("Repeat", selection: r.recurrence) {
                        ForEach(Recurrence.choices, id: \.self) { c in
                            Text(c?.label ?? "Never").tag(c)
                        }
                        if let c = r.wrappedValue.recurrence, !Recurrence.choices.contains(c) {
                            Text(c.label).tag(Optional(c))
                        }
                    }
                }
            }

            if r.wrappedValue.dueAt != nil {
                Section {
                    Toggle(isOn: r.alarm) {
                        Label("Alarm", systemImage: "alarm")
                    }
                    .onChange(of: r.wrappedValue.alarm) { _, on in
                        if on { Task { await Alarms.shared.requestPermission() } }
                    }
                    Toggle(isOn: r.nag) {
                        Label("Nudge me until it's done", systemImage: "bell.and.waves.left.and.right")
                    }
                    .onChange(of: r.wrappedValue.nag) { _, on in
                        if on && !Nudge.choices.contains(r.wrappedValue.nagMinutes) { r.wrappedValue.nagMinutes = 60 }
                    }
                    if r.wrappedValue.nag {
                        Picker("How often", selection: r.nagMinutes) {
                            ForEach(Array(Set(Nudge.choices + [r.wrappedValue.nagMinutes])).sorted(), id: \.self) {
                                Text(Nudge.label($0)).tag($0)
                            }
                        }
                    }
                } footer: {
                    Text(Alarms.shared.denied ? "Alarms are turned off for this app in iPhone Settings, so this is a regular notification." : "An alarm rings at the time, even on silent, until you tap Done or Snooze. A nudge repeats it until you mark it done.")
                }

                Section("Early alerts") {
                    ForEach(r.wrappedValue.alerts.sorted(by: >), id: \.self) { m in
                        HStack {
                            Text(Alerts.describe(m, allDayTime: r.wrappedValue.allDay ? allDayTime : nil))
                            Spacer()
                            Button {
                                r.wrappedValue.alerts.removeAll { $0 == m }
                            } label: { Image(systemName: "minus.circle.fill").foregroundStyle(.red) }
                            .buttonStyle(.plain)
                        }
                    }
                    let choices = (r.wrappedValue.allDay ? Alerts.allDayPresets : Alerts.presets)
                        .filter { !r.wrappedValue.alerts.contains($0) }
                    if !choices.isEmpty && r.wrappedValue.alerts.count < 10 {
                        Menu {
                            ForEach(choices, id: \.self) { m in
                                Button(Alerts.describe(m, allDayTime: r.wrappedValue.allDay ? allDayTime : nil)) {
                                    r.wrappedValue.alerts.append(m)
                                }
                            }
                        } label: { Label("Add alert", systemImage: "plus") }
                    }
                }
            }

            PlaceSection(place: r.place)

            Section {
                Picker("Category", selection: r.categoryId) {
                    Text("Inbox").tag(String?.none)
                    ForEach(store.categories.treeOrder(), id: \.category.id) { item in
                        Text(item.depth == 1 ? "    \(item.category.name)" : item.category.name)
                            .tag(Optional(item.category.id))
                    }
                }
            }

            Section {
                Button(r.wrappedValue.isDone ? "Mark not done" : "Mark done") {
                    r.wrappedValue.completedAt = r.wrappedValue.isDone ? nil : Date()
                    dismiss()
                }
                Button("Delete", role: .destructive) { confirmDelete = true }
            }
        }
        .confirmationDialog("Delete this reminder?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                if let d = draft {
                    draft = nil
                    original = nil
                    Task { await store.delete(d) }
                }
                dismiss()
            }
        }
    }

    private func nextHour() -> Date {
        let cal = Calendar.current
        let start = cal.dateInterval(of: .hour, for: Date())!.start
        return cal.date(byAdding: .hour, value: 1, to: start)!
    }

    private func atAllDayTime(_ d: Date) -> Date {
        let (h, m) = Alerts.parseHHMM(allDayTime) ?? (9, 0)
        return Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: d) ?? d
    }

    /// Sends only what changed.
    private func save() {
        guard let d = draft, let o = original else { return }
        var f: [String: Any] = [:]
        let title = d.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if title != o.title && !title.isEmpty { f["title"] = title }
        if d.notes != o.notes { f["notes"] = d.notes }
        if d.dueAt != o.dueAt { f["dueAt"] = d.dueAt.map(API.iso) ?? NSNull() }
        if d.allDay != o.allDay { f["allDay"] = d.allDay }
        if d.recurrence != o.recurrence {
            f["recurrence"] = d.recurrence.map { ["freq": $0.freq, "interval": $0.interval] as [String: Any] } ?? NSNull()
        }
        if d.alarm != o.alarm { f["alarm"] = d.alarm }
        if d.nag != o.nag { f["nag"] = d.nag }
        if d.nagMinutes != o.nagMinutes { f["nagMinutes"] = d.nagMinutes }
        if d.alerts.sorted() != o.alerts.sorted() { f["alerts"] = d.alerts.sorted(by: >) }
        if d.place != o.place { f["place"] = d.place?.json ?? NSNull() }
        if d.focused != o.focused { f["focused"] = d.focused }
        if d.categoryId != o.categoryId { f["categoryId"] = d.categoryId ?? NSNull() }
        if d.spot != o.spot { f["spot"] = d.spot?.json ?? NSNull() }
        if d.cover != o.cover { f["cover"] = d.cover ?? NSNull() }
        if d.cuisine != o.cuisine { f["cuisine"] = d.cuisine ?? NSNull() }
        if d.url != o.url {
            // "example.com/pasta" works as a link too.
            f["url"] = d.url.map { $0.hasPrefix("http://") || $0.hasPrefix("https://") ? $0 : "https://\($0)" } ?? NSNull()
        }
        if d.expiresOn != o.expiresOn { f["expiresOn"] = d.expiresOn ?? NSNull() }
        if d.storage != o.storage { f["storage"] = d.storage ?? NSNull() }
        if d.isDone != o.isDone { f["completed"] = d.isDone }
        original = d
        guard !f.isEmpty else { return }
        Task { await store.update(id, f) }
    }
}

/// Steps (subtasks): a checklist inside the reminder. Saved as you go.
struct StepsSection: View {
    let parent: Reminder
    @Environment(Store.self) private var store
    @State private var text = ""

    var body: some View {
        Section("Steps") {
            ForEach(store.steps(of: parent.id)) { s in
                HStack {
                    Button { Task { await store.complete(s, !s.isDone) } } label: { CheckBox(done: s.isDone, tint: Theme.tide) }
                        .buttonStyle(.plain)
                    Text(s.title).strikethrough(s.isDone).foregroundStyle(s.isDone ? .secondary : .primary)
                }
                .swipeActions { Button("Delete", role: .destructive) { Task { await store.delete(s) } } }
            }
            HStack {
                Image(systemName: "plus").foregroundStyle(Theme.tide)
                TextField("Add a step", text: $text)
                    .submitLabel(.next)
                    .onSubmit {
                        let t = text.trimmingCharacters(in: .whitespaces)
                        text = ""
                        guard !t.isEmpty else { return }
                        Task { await store.add(t, categoryId: parent.categoryId, parentId: parent.id) }
                    }
            }
        }
    }
}

/// Leftovers and food: where it's kept and when it expires (the reminder follows).
struct KitchenSection: View {
    @Binding var r: Reminder

    var body: some View {
        Section {
            Picker("Kept in", selection: Binding(get: { r.storage ?? "fridge" }, set: { r.storage = $0 })) {
                Text("🧊 Fridge").tag("fridge")
                Text("❄️ Freezer").tag("freezer")
                Text("🥫 Pantry").tag("pantry")
            }
            .pickerStyle(.segmented)
            Toggle("Expires", isOn: Binding(
                get: { r.expiresOn != nil },
                set: { on in r.expiresOn = on ? Self.inDays(4) : nil }
            ))
            if let e = r.expiresOn, let date = DateFormatter.day.date(from: e) {
                DatePicker("Date", selection: Binding(
                    get: { date },
                    set: { r.expiresOn = DateFormatter.day.string(from: $0) }
                ), displayedComponents: .date)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach([("3 days", 3), ("4 days", 4), ("5 days", 5), ("1 week", 7), ("1 month", 30), ("3 months", 90)], id: \.1) { label, days in
                        Button(label) { r.expiresOn = Self.inDays(days) }
                            .font(.subheadline.weight(.medium))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .background(Theme.tide.opacity(0.12), in: Capsule())
                            .buttonStyle(.plain)
                    }
                }
            }
        } header: {
            Text("Kitchen")
        } footer: {
            Text((r.storage ?? "fridge") == "fridge"
                 ? "You'll get a reminder the morning it expires."
                 : "You'll get a reminder a week before it expires.")
        }
    }

    static func inDays(_ n: Int) -> String {
        DateFormatter.day.string(from: Calendar.current.date(byAdding: .day, value: n, to: Date()) ?? Date())
    }
}

/// Places to Go: where it is, its website, and directions.
struct SpotSection: View {
    @Binding var r: Reminder
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var search = PlaceSearch()
    @State private var searching = false

    var body: some View {
        Section {
            if let s = r.spot {
                VStack(alignment: .leading, spacing: 2) {
                    Label(s.name, systemImage: "mappin.circle.fill").font(.body.weight(.medium))
                    if let a = s.address { Text(a).font(.caption).foregroundStyle(.secondary) }
                }
            }
            if searching {
                TextField("Search Maps", text: $search.query)
                    .textInputAutocapitalization(.words)
                ForEach(search.results.prefix(6), id: \.self) { c in
                    Button {
                        Task {
                            if let f = await Spots.resolve(c) {
                                r.spot = f.spot
                                if (r.url ?? "").isEmpty, let w = f.website { r.url = w }
                            }
                            searching = false
                            search.query = ""
                        }
                    } label: {
                        VStack(alignment: .leading) {
                            Text(c.title).foregroundStyle(.primary)
                            if !c.subtitle.isEmpty { Text(c.subtitle).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }
            } else {
                Button(r.spot == nil ? "Find on the map" : "Change location", systemImage: "magnifyingglass") {
                    search.query = r.title
                    searching = true
                }
                if r.spot != nil {
                    Button("Remove location", systemImage: "xmark.circle", role: .destructive) { r.spot = nil }
                }
            }
            if store.categories.first(where: { $0.id == r.categoryId })?.isRestaurants ?? false {
            HStack {
                TextField("Cuisine", text: Binding(
                    get: { r.cuisine ?? "" },
                    set: { v in
                        let t = v.trimmingCharacters(in: .whitespaces)
                        r.cuisine = t.isEmpty ? nil : t
                    }
                ))
                .textInputAutocapitalization(.words)
                Menu {
                    ForEach(Spots.cuisines, id: \.self) { c in Button(c) { r.cuisine = c } }
                } label: { Image(systemName: "fork.knife.circle") }
                .accessibilityLabel("Pick a cuisine")
            }
            }
            TextField("Website", text: Binding(
                get: { r.url ?? "" },
                set: { v in
                    let t = v.trimmingCharacters(in: .whitespaces)
                    r.url = t.isEmpty ? nil : t
                }
            ))
            .keyboardType(.URL)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            HStack {
                if let u = Spots.directions(r) {
                    Button("Directions", systemImage: "arrow.triangle.turn.up.right.diamond.fill") { openURL(u) }
                        .buttonStyle(.borderless)
                }
                Spacer()
                if let s = r.url, let u = URL(string: s.hasPrefix("http") ? s : "https://\(s)") {
                    Button("Website", systemImage: "globe") { openURL(u) }
                        .buttonStyle(.borderless)
                }
            }
        } header: {
            Text("Place")
        } footer: {
            Text("Directions open in Google Maps.")
        }
    }
}

/// Recipes: tick the ingredients you need and add them to Groceries.
struct RecipeGroceriesSection: View {
    let notes: String
    var parentId: String? = nil
    @Environment(Store.self) private var store
    @State private var off: Set<String> = []
    @State private var busy = false

    var body: some View {
        // Ingredients in the notes, plus the recipe's own items that aren't "Step N:" steps.
        let kids = parentId.map { store.steps(of: $0).map(\.title).filter { $0.range(of: #"^Step \d+:"#, options: .regularExpression) == nil } } ?? []
        var seen = Set<String>()
        let lines = (Aisles.ingredientLines(notes) + kids).filter { seen.insert($0.lowercased()).inserted }
        Section {
            if lines.isEmpty {
                Text("Put the ingredients in the notes, one per line, to add them to Groceries.").foregroundStyle(.secondary)
            } else {
                ForEach(lines, id: \.self) { l in
                    Button {
                        if off.contains(l) { off.remove(l) } else { off.insert(l) }
                    } label: {
                        Label(l, systemImage: off.contains(l) ? "circle" : "checkmark.circle.fill")
                            .foregroundStyle(.primary)
                    }
                }
                let picked = lines.filter { !off.contains($0) }
                Button(busy ? "Adding…" : "Add \(picked.count) to Groceries", systemImage: "basket") {
                    busy = true
                    Task { await store.addToGroceries(picked); busy = false }
                }
                .disabled(picked.isEmpty || busy)
            }
        } header: {
            Text("Ingredients")
        }
    }
}
