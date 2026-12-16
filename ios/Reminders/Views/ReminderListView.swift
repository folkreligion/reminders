import SwiftUI
import MapKit

struct ReminderListView: View {
    let filter: ListFilter
    @Environment(Store.self) private var store
    @Environment(Router.self) private var router
    @State private var sort = SortPrefs()
    @State private var editingCategory: CategoryEditTarget?
    /// Tabs layout: which section is showing ("all", the category itself, or a section id).
    @State private var tab = "all"
    @State private var editMode: EditMode = .inactive
    /// Places to Go: which section's pins the map shows.
    @State private var mapShow = "all"
    /// The sort as last loaded, so loading it doesn't count as a new choice.
    @State private var loadedSort: SavedSort?

    private var category: Category? {
        if case .category(let id) = filter { return store.categories.first { $0.id == id } }
        return nil
    }

    private var title: String {
        switch filter {
        case .today: return "Today"
        case .upcoming: return "Upcoming"
        case .inbox: return "Inbox"
        case .all: return "All"
        case .completed: return "Done"
        case .focus: return "Focus"
        case .alarms: return "Alarms"
        case .places: return "Places"
        case .day(let d): return d.formatted(.dateTime.weekday(.wide).month(.abbreviated).day())
        case .category: return category?.name ?? "Category"
        }
    }

    /// Where new reminders typed on this screen go.
    private var addTarget: AddTarget {
        AddTarget(categoryId: category?.id, focused: filter == .focus, day: filterDay)
    }

    /// Today's list and a calendar day add to that day when no date is typed.
    private var filterDay: Date? {
        switch filter {
        case .today: return Date()
        case .day(let d): return d
        default: return nil
        }
    }

    private var groupable: Bool {
        switch filter {
        case .category, .completed: return false
        default: return true
        }
    }

    var body: some View {
        let items = filter == .completed ? store.items(filter) : sort.apply(store.items(filter)) { store.categories.label(for: $0) }
        Group {
        if let category, store.isNotes(category.id) {
            NotesView(category: category)
                .toolbar { ToolbarItem(placement: .topBarTrailing) { categoryMenu(category) } }
                .sheet(item: $editingCategory) { CategoryEditor(target: $0) }
        } else {
            list(items)
        }
        }
        .onAppear(perform: loadSort)
        .onChange(of: store.prefs.sorts?[filter.syncKey]) { _, _ in loadSort() }
    }

    /// This page's sort, saved to the account so the website and other devices use it too.
    private func loadSort() {
        let saved = store.prefs.sorts?[filter.syncKey]
        if loadedSort != nil && saved == nil { return }
        let next = SortPrefs.load(filter.key, groupedByDefault: filter == .all, saved: saved)
        loadedSort = next.saved
        if next.saved != sort.saved { sort = next }
    }

    private func saveSort() {
        guard loadedSort != nil, sort.saved != loadedSort else { return }
        loadedSort = sort.saved
        sort.save(filter.key)
        var all = store.prefs.sorts ?? [:]
        all[filter.syncKey] = sort.saved
        let json = all.mapValues(\.json)
        Task { await store.savePrefs(["sorts": json]) { $0.sorts = all } }
    }

    /// Edit the name, emblem and color; add sections.
    private func categoryMenu(_ category: Category) -> some View {
        Menu {
            Button("Edit name, emblem & color", systemImage: "pencil") {
                editingCategory = CategoryEditTarget(categoryId: category.id, parentId: category.parentId)
            }
            if category.parentId == nil {
                Button("Add section", systemImage: "plus") {
                    editingCategory = CategoryEditTarget(categoryId: nil, parentId: category.id)
                }
                if !store.categories.sections(of: category.id).isEmpty {
                    Picker("Show sections", selection: Binding(
                        get: { category.subLayout ?? "list" },
                        set: { v in Task { await store.updateCategory(category.id, ["subLayout": v]) } }
                    )) {
                        Label("Stacked", systemImage: "list.bullet").tag("list")
                        Label("As tabs", systemImage: "rectangle.split.3x1").tag("row")
                    }
                }
            }
        } label: { Image(systemName: "ellipsis.circle") }
    }

    @ViewBuilder private func list(_ items: [Reminder]) -> some View {
        List {
            if let category, category.kind == "places" {
                let sections = store.categories.sections(of: category.id)
                let showing = sections.contains { $0.id == mapShow } ? mapShow : "all"
                Section {
                    HStack(spacing: 6) {
                        if !sections.isEmpty {
                            Menu {
                                Picker("Show on the map", selection: $mapShow) {
                                    Text("All").tag("all")
                                    ForEach(sections) { Text($0.name).tag($0.id) }
                                }
                            } label: {
                                Label(showing == "all" ? "Map: All" : "Map: \(sections.first { $0.id == showing }?.name ?? "")", systemImage: "map")
                                    .font(.caption.weight(.bold))
                                    .padding(.horizontal, 10).padding(.vertical, 6)
                                    .background(Theme.tide.opacity(0.12), in: Capsule())
                            }
                        }
                        Spacer()
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                    PlacesMapView(items: showing == "all" ? items : items.filter { $0.categoryId == showing })
                        .frame(height: 260)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
                Section {
                    if items.isEmpty { Text("Add a place, like “Blue Bottle Coffee Oakland”. It's found on the map for you.").foregroundStyle(.secondary) }
                    placeRows(sections.isEmpty ? items : items.filter { $0.categoryId == category.id }, restaurants: category.isRestaurants)
                    InlineAdd(categoryId: category.id, placeholder: sections.isEmpty ? "Add a place" : "Add to \(category.name)")
                }
                // Sections, e.g. Restaurants, Parks, Day trips: all on the map above.
                ForEach(sections) { s in
                    Section {
                        placeRows(items.filter { $0.categoryId == s.id }, restaurants: s.isRestaurants)
                        InlineAdd(categoryId: s.id, placeholder: "Add a place to \(s.name)")
                    } header: {
                        HStack(spacing: 6) {
                            CategoryMark(category: s, size: 13)
                            Text(s.name).font(.system(.subheadline, design: .rounded, weight: .heavy)).foregroundStyle(.primary)
                        }
                        .textCase(nil)
                    }
                }
            } else if let category, category.kind == "groceries" {
                // Sorted into store aisles, in the order you'd walk them.
                let byAisle = Dictionary(grouping: items) { Aisles.of($0.title).key }
                if items.isEmpty {
                    Section { Text("Your list is empty. Add things and they're sorted by aisle.").foregroundStyle(.secondary) }
                }
                ForEach(Aisles.all.filter { byAisle[$0.key] != nil }) { a in
                    Section {
                        rows((byAisle[a.key] ?? []).sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending })
                    } header: {
                        Text("\(a.icon) \(a.name)").font(.system(.subheadline, design: .rounded, weight: .heavy)).foregroundStyle(.primary).textCase(nil)
                    }
                }
            } else if let category, category.subLayout == "row", !store.categories.sections(of: category.id).isEmpty {
                let sections = store.categories.sections(of: category.id)
                let ids = Set([category.id] + sections.map(\.id))
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            tabChip("all", "All", items.filter { $0.categoryId.map(ids.contains) ?? false }.count)
                            tabChip(category.id, "General", items.filter { $0.categoryId == category.id }.count)
                            ForEach(sections) { s in tabChip(s.id, s.name, items.filter { $0.categoryId == s.id }.count) }
                        }
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
                Section {
                    let shown = tab == "all" ? items : items.filter { $0.categoryId == tab }
                    if shown.isEmpty { empty }
                    rows(shown)
                    InlineAdd(categoryId: tab == "all" ? category.id : tab,
                              placeholder: "Add to \(store.categories.first { $0.id == (tab == "all" ? category.id : tab) }?.name ?? category.name)")
                }
            } else if let category {
                let sections = store.categories.sections(of: category.id)
                Section {
                    rows(items.filter { $0.categoryId == category.id })
                    InlineAdd(categoryId: category.id, placeholder: sections.isEmpty ? "Add a reminder" : "Add to \(category.name)")
                }
                ForEach(sections) { s in
                    Section {
                        rows(items.filter { $0.categoryId == s.id })
                        InlineAdd(categoryId: s.id, placeholder: "Add to \(s.name)")
                    } header: {
                        HStack(spacing: 6) {
                            CategoryMark(category: s, size: 13)
                            Text(s.name).font(.system(.subheadline, design: .rounded, weight: .heavy)).foregroundStyle(.primary)
                        }
                        .textCase(nil)
                    }
                }
            } else if sort.grouped && groupable {
                // Every category as its own section (Inbox first), each with its own add row.
                Section {
                    rows(items.filter { $0.categoryId == nil })
                    InlineAdd(target: AddTarget(categoryId: nil, focused: filter == .focus, day: filterDay), placeholder: "Add to Inbox")
                } header: { groupHeader(nil, "Inbox") }
                ForEach(store.categories.treeOrder(), id: \.category.id) { item in
                    let c = item.category
                    let mine = items.filter { $0.categoryId == c.id }
                    if filter == .all || !mine.isEmpty {
                        Section {
                            rows(mine)
                            InlineAdd(target: AddTarget(categoryId: c.id, focused: filter == .focus, day: filterDay), placeholder: "Add to \(c.name)")
                        } header: {
                            groupHeader(c, item.depth == 1 ? "\(store.categories.label(for: c.parentId)) › \(c.name)" : c.name)
                        }
                    }
                }
            } else {
                Section {
                    if items.isEmpty { empty }
                    rows(items)
                    if filter != .completed { InlineAdd(target: addTarget) }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.page.ignoresSafeArea())
        .navigationTitle(title)
        .environment(\.editMode, $editMode)
        .toolbar {
            if sort.order == .manual && filter != .completed {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(editMode.isEditing ? "Done" : "Arrange") {
                        withAnimation { editMode = editMode.isEditing ? .inactive : .active }
                    }
                }
            }
            if filter != .completed {
                ToolbarItem(placement: .topBarTrailing) { sortMenu }
            }
            if let category {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        editingCategory = CategoryEditTarget(categoryId: category.id, parentId: category.parentId)
                    } label: { Image(systemName: "pencil") }
                    .accessibilityLabel("Edit name, emblem and color")
                }
                ToolbarItem(placement: .topBarTrailing) { categoryMenu(category) }
            }
        }
        .refreshable { await store.load() }
        .addButton(addTarget)
        .sheet(item: $editingCategory) { CategoryEditor(target: $0) }
        .onChange(of: sort.order) { _, _ in saveSort() }
        .onChange(of: sort.triggeredFirst) { _, _ in saveSort() }
        .onChange(of: sort.grouped) { _, _ in saveSort() }
    }

    private func tabChip(_ id: String, _ name: String, _ n: Int) -> some View {
        Button { tab = id } label: {
            HStack(spacing: 4) {
                Text(name).bold()
                Text("\(n)").foregroundStyle(tab == id ? .white.opacity(0.8) : .secondary)
            }
            .font(.subheadline)
            .padding(.horizontal, 12).padding(.vertical, 7)
            .foregroundStyle(tab == id ? .white : .primary)
            .background(tab == id ? Theme.tide : Theme.card, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private func groupHeader(_ c: Category?, _ name: String) -> some View {
        HStack(spacing: 6) {
            CategoryMark(category: c, size: 13)
            Text(name).font(.system(.subheadline, design: .rounded, weight: .heavy)).foregroundStyle(.primary)
        }
        .textCase(nil)
    }

    private var empty: some View {
        HStack {
            Image(systemName: filter == .completed ? "checkmark.seal" : "water.waves")
            Text(filter == .completed ? "Nothing finished yet." : "All clear here.")
        }
        .foregroundStyle(.secondary)
    }

    private var sortMenu: some View {
        Menu {
            Picker("Sort by", selection: $sort.order) {
                ForEach(SortOrder.allCases.filter { $0 != .cuisine || hasRestaurants }) { o in Label(o.label, systemImage: o.icon).tag(o) }
            }
            Toggle(isOn: $sort.triggeredFirst) { Label("Due now at the top", systemImage: "bell.badge") }
            if groupable {
                Toggle(isOn: $sort.grouped) { Label(filter == .all ? "Show all categories" : "Group by category", systemImage: "square.grid.2x2") }
            }
        } label: {
            Image(systemName: "arrow.up.arrow.down.circle")
        }
        .accessibilityLabel("Sort")
    }

    /// Places to Go with a restaurants section: sorting by cuisine is offered.
    private var hasRestaurants: Bool {
        guard let category, category.kind == "places" else { return false }
        return ([category] + store.categories.sections(of: category.id)).contains(where: \.isRestaurants)
    }

    /// Places: one-line rows. Restaurants show their cuisine, and group by it when sorted by cuisine.
    @ViewBuilder private func placeRows(_ list: [Reminder], restaurants: Bool) -> some View {
        if restaurants && sort.order == .cuisine {
            let kinds = Array(Set(list.map { $0.cuisine ?? "" })).sorted { a, b in a.isEmpty ? false : b.isEmpty ? true : a < b }
            ForEach(kinds, id: \.self) { k in
                Text(k.isEmpty ? "No cuisine" : k)
                    .font(.caption2.weight(.heavy)).textCase(.uppercase).foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
                rows(list.filter { ($0.cuisine ?? "") == k }, compact: true, cuisine: true)
            }
        } else {
            rows(list, compact: true, cuisine: restaurants)
        }
    }

    private func rows(_ list: [Reminder], compact: Bool = false, cuisine: Bool = false) -> some View {
        ForEach(list) { r in
            ReminderRow(reminder: r, showCategory: category == nil, compact: compact, showCuisine: cuisine)
                .contentShape(Rectangle())
                .onTapGesture { router.editing = EditTarget(id: r.id) }
                // Swipe right: done. Swipe left: delete.
                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                    Button { Task { await store.complete(r, !r.isDone) } } label: {
                        Label(r.isDone ? "Not done" : "Done", systemImage: r.isDone ? "arrow.uturn.backward" : "checkmark")
                    }
                    .tint(Theme.kelp)
                }
                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                    Button(role: .destructive) { Task { await store.delete(r) } } label: { Label("Delete", systemImage: "trash") }
                    if !r.isDone {
                        Button { Task { await store.snooze(r, until: Date().addingTimeInterval(3600)) } } label: {
                            Label("1 hour", systemImage: "moon.zzz")
                        }
                        .tint(Theme.amber)
                    }
                }
                .contextMenu { RowMenu(r: r) }
        }
        .onMove(perform: sort.order == .manual ? { from, to in
            var ids = list.map(\.id)
            ids.move(fromOffsets: from, toOffset: to)
            Task { await store.reorder("reminders", ids: ids) }
        } : nil)
    }
}

/// Long-press menu on a reminder.
struct RowMenu: View {
    let r: Reminder
    @Environment(Store.self) private var store

    var body: some View {
        Button(r.isDone ? "Not done" : "Mark done", systemImage: "checkmark") { Task { await store.complete(r, !r.isDone) } }
        Button(r.focused ? "Remove from Focus" : "Add to Focus", systemImage: r.focused ? "star.slash" : "star") {
            Task { await store.update(r.id, ["focused": !r.focused]) }
        }
        if !r.isDone {
            Menu("Snooze", systemImage: "moon.zzz") {
                Button("10 minutes") { snooze(600) }
                Button("1 hour") { snooze(3600) }
                Button("3 hours") { snooze(3 * 3600) }
                Button("Tomorrow morning") {
                    let t = Calendar.current.date(byAdding: .day, value: 1, to: Date())!
                    let (h, m) = Alerts.parseHHMM(store.me?.allDayTime ?? "09:00") ?? (9, 0)
                    Task { await store.snooze(r, until: Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: t)!) }
                }
            }
        }
        Button("Delete", systemImage: "trash", role: .destructive) { Task { await store.delete(r) } }
    }

    private func snooze(_ seconds: Double) {
        Task { await store.snooze(r, until: Date().addingTimeInterval(seconds)) }
    }
}

/// "+ Add a reminder" row at the bottom of a section: type and press return, then keep going.
/// The slider button opens the full add sheet (date, alarm, place) with what you typed.
struct InlineAdd: View {
    var target: AddTarget
    var placeholder = "Add a reminder"
    @Environment(Store.self) private var store
    @Environment(Router.self) private var router
    @State private var text = ""
    @FocusState private var focused: Bool

    init(categoryId: String?, placeholder: String) {
        target = AddTarget(categoryId: categoryId)
        self.placeholder = placeholder
    }

    init(target: AddTarget, placeholder: String = "Add a reminder") {
        self.target = target
        self.placeholder = placeholder
    }

    var body: some View {
        if let kind = store.mediaKind(target.categoryId) {
            // Books, Movies, Music…: its own add button, which searches the title.
            Button {
                router.adding = target
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "plus")
                        .font(.system(size: 12, weight: .semibold))
                        .frame(width: 22, height: 22)
                        .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [3])).foregroundStyle(.tertiary))
                    Text("Add a \(kind.noun)…").font(.subheadline)
                    Spacer(minLength: 0)
                }
                .foregroundStyle(.secondary)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .opacity(0.7)
        } else {
            plain
        }
    }

    private var plain: some View {
        HStack(spacing: 12) {
            // Tapping + adds what's typed, or starts typing.
            Button {
                if text.trimmingCharacters(in: .whitespaces).isEmpty { focused = true } else { add() }
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 22, height: 22)
                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [3])).foregroundStyle(.tertiary))
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(text.isEmpty ? placeholder : "Add")
            TextField(placeholder, text: $text)
                .font(.subheadline)
                .focused($focused)
                .submitLabel(.next)
                .onSubmit(add)
            if focused || !text.isEmpty {
                Button {
                    var t = target
                    t.text = text
                    text = ""
                    router.adding = t
                } label: {
                    Image(systemName: "slider.horizontal.3").foregroundStyle(.secondary)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel("More options: date, alarm, place")
            }
        }
        .opacity(focused || !text.isEmpty ? 1 : 0.6)
    }

    private func add() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        text = ""
        focused = true // stay ready for the next line
        let target = target
        Task { await store.add(t, categoryId: target.categoryId, focused: target.focused, day: target.day) }
    }
}

struct ReminderRow: View {
    let reminder: Reminder
    var showCategory = true
    /// One line (Places to Go).
    var compact = false
    /// Restaurants show their cuisine.
    var showCuisine = false
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var showingAbout = false

    /// Books, movies, shows and music get a cover, About and their pages.
    private var mediaKind: MediaKind? {
        let r = reminder
        if let h = MediaHead(notes: r.notes) { return MediaKind(rawValue: h.kind) }
        return store.mediaKind(r.categoryId)
    }

    var body: some View {
        let r = reminder
        let hot = r.isTriggered
        Group {
            if let kind = mediaKind {
                HStack(alignment: .center, spacing: 12) {
                    Button {
                        Task { await store.complete(r, !r.isDone) }
                    } label: { CheckBox(done: r.isDone, tint: hot ? Theme.coral : Theme.tide) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(r.isDone ? "Mark not done" : "Mark done")
                    MediaRowBody(reminder: r, kind: kind,
                                 category: showCategory && r.categoryId != nil ? store.categories.label(for: r.categoryId) : nil,
                                 onAbout: { showingAbout = true })
                    if hot {
                        Text("Due").font(.caption2.weight(.bold)).foregroundStyle(.white)
                            .padding(.horizontal, 7).padding(.vertical, 3)
                            .background(Theme.coral, in: Capsule())
                    }
                }
                .padding(.vertical, 4)
            } else if compact {
                placeLine
            } else {
                standard
            }
        }
        .sheet(isPresented: $showingAbout) { AboutView(reminder: r) }
        .listRowBackground(
            HStack(spacing: 0) {
                if hot { Theme.coral.frame(width: 4) }
                Theme.card
            }
        )
    }

    private var standard: some View {
        let r = reminder
        let hot = r.isTriggered
        return HStack(alignment: .top, spacing: 12) {
            Button {
                Task { await store.complete(r, !r.isDone) }
            } label: { CheckBox(done: r.isDone, tint: hot ? Theme.coral : Theme.tide) }
            .buttonStyle(.plain)
            .accessibilityLabel(r.isDone ? "Mark not done" : "Mark done")

            if let c = r.cover, let u = URL(string: c) {
                let img = AsyncImage(url: u) { img in img.resizable().scaledToFill() } placeholder: { Color.secondary.opacity(0.15) }
                    .frame(width: 32, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                img.accessibilityHidden(true)
            }

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    if r.focused && !r.isDone { Image(systemName: "star.fill").foregroundStyle(Theme.amber).font(.caption.weight(.bold)) }
                    Text(r.title)
                        .font(.system(compact ? .subheadline : .body, design: .rounded, weight: hot ? .semibold : .regular))
                        .strikethrough(r.isDone)
                        .foregroundStyle(r.isDone ? .secondary : .primary)
                }
                meta
                links
                let steps = store.steps(of: r.id)
                if !steps.isEmpty {
                    Label("\(steps.filter(\.isDone).count)/\(steps.count) steps", systemImage: "checklist")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Theme.tide)
                }
            }
            Spacer(minLength: 0)
            if hot {
                Text("Due").font(.caption2.weight(.bold)).foregroundStyle(.white)
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(Theme.coral, in: Capsule())
            }
        }
        .padding(.vertical, compact ? 0 : 2)
    }

    /// Places to Go: everything on one line. Name, cuisine (restaurants), when, directions and website.
    private var placeLine: some View {
        let r = reminder
        let hot = r.isTriggered
        return HStack(spacing: 8) {
            Button {
                Task { await store.complete(r, !r.isDone) }
            } label: { CheckBox(done: r.isDone, tint: hot ? Theme.coral : Theme.tide) }
            .buttonStyle(.plain)
            .accessibilityLabel(r.isDone ? "Mark not done" : "Mark done")
            if r.focused && !r.isDone { Image(systemName: "star.fill").foregroundStyle(Theme.amber).font(.caption.weight(.bold)) }
            Text(r.title)
                .font(.system(.subheadline, design: .rounded, weight: hot ? .semibold : .regular))
                .strikethrough(r.isDone)
                .foregroundStyle(r.isDone ? .secondary : .primary)
                .lineLimit(1).truncationMode(.tail)
                .layoutPriority(1)
            if showCuisine, let c = r.cuisine, !c.isEmpty {
                Text(c).font(.caption2.weight(.bold)).lineLimit(1)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Theme.tide.opacity(0.12), in: Capsule())
                    .foregroundStyle(Theme.tide)
            }
            Spacer(minLength: 0)
            if let due = r.dueText {
                Text(due).font(.caption).lineLimit(1).foregroundStyle(hot ? Theme.coral : .secondary)
            }
            if let u = Spots.directions(r), r.spot != nil {
                Button { openURL(u) } label: { Image(systemName: "arrow.triangle.turn.up.right.diamond.fill") }
                    .buttonStyle(.borderless).foregroundStyle(Theme.tide)
                    .accessibilityLabel("Directions")
            }
            if let w = r.url, !w.isEmpty, let u = URL(string: w.hasPrefix("http") ? w : "https://\(w)") {
                Button { openURL(u) } label: { Image(systemName: "globe") }
                    .buttonStyle(.borderless).foregroundStyle(Theme.tide)
                    .accessibilityLabel("Website")
            }
        }
    }

    private var meta: some View {
        let r = reminder
        return HStack(spacing: 8) {
            if let due = r.dueText {
                Label(due, systemImage: r.allDay ? "calendar" : "clock")
                    .foregroundStyle(r.isTriggered ? Theme.coral : .secondary)
            }
            if r.alarm { Image(systemName: "alarm.fill").foregroundStyle(Color(hex: "#7c3aed")) }
            if r.nag { Image(systemName: "bell.and.waves.left.and.right").foregroundStyle(Theme.amber) }
            if r.recurrence != nil { Image(systemName: "repeat") }
            if let p = r.place { Label(p.name, systemImage: "mappin").lineLimit(1) }
            if r.spot != nil, let u = Spots.directions(r) {
                Button { openURL(u) } label: { Label("Directions", systemImage: "arrow.triangle.turn.up.right.diamond.fill") }
                    .buttonStyle(.borderless).foregroundStyle(Theme.tide)
            }
            if let e = r.expiresOn { Text("Expires \(e)") }
            if let c = r.cuisine, store.categories.first(where: { $0.id == r.categoryId })?.isRestaurants ?? false {
                Label(c, systemImage: "fork.knife").foregroundStyle(.primary.opacity(0.75))
            }
            if let line = MediaHead(notes: r.notes)?.rowLine {
                Text(line).fontWeight(.medium).foregroundStyle(.primary.opacity(0.75)).lineLimit(1)
            }
            if showCategory, r.categoryId != nil {
                let c = store.categories.first { $0.id == r.categoryId }
                HStack(spacing: 2) {
                    CategoryMark(category: c, size: 10)
                    Text(store.categories.label(for: r.categoryId)).lineLimit(1)
                }
            }
        }
        .labelStyle(.titleAndIcon)
        .font(.caption)
        .foregroundStyle(.secondary)
    }
}

extension ReminderRow {
    /// IMDb, Wikipedia, the website, a recipe's page… as chips right on the row.
    @ViewBuilder var links: some View {
        let r = reminder
        let kind = store.categories.first { $0.id == r.categoryId }?.kind
        let found = WebLink.forRow(url: r.url, notes: r.notes, kind: kind)
        if !found.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(found) { l in
                        if let u = URL(string: l.url.hasPrefix("http") ? l.url : "https://\(l.url)") {
                            Button { openURL(u) } label: {
                                Label(l.label, systemImage: l.label == "Recipe" ? "link" : l.label == "Website" ? "globe" : "arrow.up.right.square")
                                    .labelStyle(.titleAndIcon)
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 8).padding(.vertical, 3)
                                    .background(Theme.tide.opacity(0.12), in: Capsule())
                            }
                            .buttonStyle(.borderless)
                            .foregroundStyle(Theme.tide)
                        }
                    }
                }
            }
        }
    }
}

/// Places to Go: every saved place as a pin; tapping one opens it.
struct PlacesMapView: View {
    let items: [Reminder]
    @Environment(Router.self) private var router
    @State private var selected: String?
    @State private var position: MapCameraPosition = .automatic

    var body: some View {
        let spots = items.filter { $0.spot != nil }
        Map(position: $position, selection: $selected) {
            ForEach(spots) { r in
                Marker(r.title, systemImage: "mappin", coordinate: CLLocationCoordinate2D(latitude: r.spot!.lat, longitude: r.spot!.lng))
                    .tint(Theme.tide)
                    .tag(r.id)
            }
            UserAnnotation()
        }
        .mapControls { MapUserLocationButton(); MapCompass() }
        .overlay(alignment: .bottom) {
            if spots.isEmpty {
                Text("Add a place and it shows up here")
                    .font(.caption).padding(.horizontal, 10).padding(.vertical, 5)
                    .background(.thinMaterial, in: Capsule()).padding(.bottom, 10)
            }
        }
        .onChange(of: selected) { _, id in
            guard let id else { return }
            router.editing = EditTarget(id: id)
            selected = nil
        }
        .onChange(of: spots.map(\.id)) { _, _ in position = .automatic }
    }
}
