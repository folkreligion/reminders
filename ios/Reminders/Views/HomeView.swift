import SwiftUI

/// What a list screen shows.
enum ListFilter: Hashable {
    case today, upcoming, inbox, all, completed, focus, alarms, places
    case category(String)
    case day(Date)

    /// Remembers each screen's sort order.
    var key: String {
        switch self {
        case .category(let id): return "cat.\(id)"
        case .day: return "day"
        default: return "\(self)"
        }
    }

    /// The tile's name in the Home order saved to the account (the website's names).
    var homeId: String { self == .completed ? "logbook" : key }

    /// The page's name in the sort choices saved to the account (the website's names).
    var syncKey: String {
        if case .category(let id) = self { return "c/\(id)" }
        return homeId
    }
}

struct HomeView: View {
    @Environment(Store.self) private var store
    @State private var path = NavigationPath()
    @State private var editingCategory: CategoryEditTarget?
    @State private var editingHome: HomeEdit?

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    header
                    CalendarCard { day in path.append(ListFilter.day(day)) }
                    tiles
                    ForEach(cardOrder, id: \.self) { key in
                        switch key {
                        case "collections": categoriesCard(collections: true)
                        case "media": mediaCard
                        case "categories": categoriesCard(collections: false)
                        default: groupCard(String(key.dropFirst(2)))
                        }
                    }
                    Text("Tap ↕︎ to rearrange anything on this page.")
                        .font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 96)
            }
            .background(Theme.page.ignoresSafeArea())
            .navigationDestination(for: ListFilter.self) { ReminderListView(filter: $0) }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) { Wordmark() }
                ToolbarItem(placement: .topBarLeading) {
                    NavigationLink { CategoryOrderView() } label: { Image(systemName: "arrow.up.arrow.down") }
                        .accessibilityLabel("Rearrange Home")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink { SettingsView() } label: { Image(systemName: "gearshape.fill") }
                }
            }
            .refreshable { await store.load() }
            .addButton()
            .sheet(item: $editingCategory) { t in CategoryEditor(target: t) }
            .sheet(item: $editingHome) { e in HomeSectionEditor(edit: e) }
        }
        .tint(Theme.tide)
        .overlay(alignment: .bottom) { ToastView() }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(Date().formatted(.dateTime.weekday(.wide)))
                    .font(.system(.largeTitle, design: .rounded, weight: .bold))
                Text(Date().formatted(.dateTime.month(.wide).day().year()))
                    .font(.system(.subheadline, design: .rounded))
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button { Router.shared.summary = true } label: {
                Label("Summary", systemImage: "sun.max.fill")
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Theme.amber.opacity(0.18), in: Capsule())
            }
            .buttonStyle(.plain)
            .foregroundStyle(.orange)
        }
        .padding(.top, 4)
    }

    // MARK: Smart lists

    struct Tile: Identifiable {
        var filter: ListFilter
        var title: String
        var icon: String
        var color: Color
        var id: String { filter.homeId }
    }

    private var tileList: [Tile] {
        inOrder(HomeView.allTiles, store.prefs.homeTiles, id: \.id)
    }

    /// Collections, Media and Categories, in the order you put them (the website uses the same order).
    private var cardOrder: [String] {
        store.homeCardKeys.filter { $0 != "media" || !mediaSections.isEmpty }
    }

    private var layout: HomeLayout { HomeLayout(store.categories, store.prefs) }

    /// One of your own home sections ("House"): its categories as a row of buttons, like Media.
    @ViewBuilder private func groupCard(_ id: String) -> some View {
        if let g = layout.groups.first(where: { $0.group.id == id }) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(g.group.name).font(.system(.headline, design: .rounded))
                    Spacer()
                    Button { editingHome = .group(id) } label: { Image(systemName: "pencil").font(.subheadline.weight(.semibold)) }
                        .accessibilityLabel("Edit \(g.group.name)")
                }
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(g.items) { c in collectionTile(c, section: c.parentId != nil) }
                }
                if g.items.isEmpty {
                    Text("Nothing in it yet. Tap the pencil to choose.").font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var mediaTop: Category? {
        store.categories.filter { $0.parentId == nil && $0.kind == "media" }.sorted { $0.position < $1.position }.first
    }

    private var mediaSections: [Category] {
        guard let m = mediaTop else { return [] }
        return store.categories.sections(of: m.id)
    }

    /// Media's own row of buttons: Books, Movies, Shows, Music…
    @ViewBuilder private var mediaCard: some View {
        if let m = mediaTop {
            VStack(alignment: .leading, spacing: 8) {
                NavigationLink(value: ListFilter.category(m.id)) {
                    HStack(spacing: 6) {
                        Text(m.name).font(.system(.headline, design: .rounded)).foregroundStyle(.primary)
                        Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(.tertiary)
                    }
                }
                .buttonStyle(.plain)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(mediaSections) { c in collectionTile(c, section: true) }
                }
            }
        }
    }

    static var allTiles: [Tile] {
        [
            Tile(filter: .today, title: "Today", icon: "sun.max.fill", color: Theme.amber),
            Tile(filter: .upcoming, title: "Upcoming", icon: "calendar", color: Theme.tide),
            Tile(filter: .focus, title: "Focus", icon: "star.fill", color: Theme.amber),
            Tile(filter: .alarms, title: "Alarms", icon: "alarm.fill", color: Color(hex: "#7c3aed")),
            Tile(filter: .places, title: "Places", icon: "mappin.and.ellipse", color: Theme.kelp),
            Tile(filter: .inbox, title: "Inbox", icon: "tray.fill", color: Color(hex: "#64748b")),
            Tile(filter: .all, title: "All", icon: "square.stack.3d.up.fill", color: Theme.navy),
            Tile(filter: .completed, title: "Done", icon: "checkmark.seal.fill", color: Color(hex: "#16a34a")),
        ]
    }

    private var tiles: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            ForEach(tileList) { t in
                NavigationLink(value: t.filter) {
                    let items = store.items(t.filter)
                    let hot = items.filter(\.isTriggered).count
                    HStack(spacing: 10) {
                        Image(systemName: t.icon)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 34, height: 34)
                            .background(t.color, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        Text(t.title)
                            .font(.system(.subheadline, design: .rounded, weight: .semibold))
                            .foregroundStyle(.primary)
                        Spacer(minLength: 0)
                        VStack(alignment: .trailing, spacing: 0) {
                            if t.filter != .completed {
                                Text("\(items.count)").font(.system(.title3, design: .rounded, weight: .bold)).foregroundStyle(.primary)
                            }
                            if hot > 0 && t.filter != .completed {
                                Text("\(hot) due").font(.caption2.weight(.semibold)).foregroundStyle(Theme.coral)
                            }
                        }
                    }
                    .card(padding: 12)
                }
                .buttonStyle(.plain)
            }
        }
    }

    // MARK: Categories

    /// Collections, or (below them) Categories. The title folds the block away; the arrow on a
    /// category folds its sections. Folding is saved to the account, so the website matches.
    private func categoriesCard(collections: Bool) -> some View {
        let key = collections ? "collections" : "categories"
        let folded = store.isFolded(key)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Button {
                    withAnimation { store.toggleFolded(key) }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.bold))
                            .rotationEffect(.degrees(folded ? 0 : 90))
                        Text(collections ? "Collections" : "Categories").font(.system(.headline, design: .rounded))
                    }
                    .foregroundStyle(.primary)
                }
                .buttonStyle(.plain)
                Spacer()
                if collections {
                    Button { editingHome = .collections } label: { Image(systemName: "pencil").font(.subheadline.weight(.semibold)) }
                        .accessibilityLabel("Choose collections")
                }
                if !collections {
                    NavigationLink { CategoryOrderView() } label: {
                        Image(systemName: "arrow.up.arrow.down").font(.subheadline.weight(.semibold))
                    }
                    .accessibilityLabel("Reorder categories")
                    Menu {
                        Button("New category", systemImage: "folder.badge.plus") { editingCategory = CategoryEditTarget(categoryId: nil, parentId: nil) }
                        Button("New home section", systemImage: "square.grid.2x2") { editingHome = .new(from: nil) }
                    } label: { Label("New", systemImage: "plus.circle.fill").font(.subheadline.weight(.semibold)) }
                }
            }
            if !folded {
                let top = collections ? layout.collections : layout.plain
                if collections {
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                        ForEach(top) { c in collectionTile(c) }
                    }
                } else {
                    VStack(spacing: 0) {
                        ForEach(Array(top.enumerated()), id: \.element.id) { i, c in
                            if i > 0 { Divider().overlay(Theme.line) }
                            categoryRow(c, depth: 0)
                            if !store.isFolded(c.id) {
                                ForEach(store.categories.sections(of: c.id)) { s in categoryRow(s, depth: 1) }
                            }
                        }
                        if top.isEmpty {
                            Text("No categories yet. Tap New to make one, like Work or House.")
                                .font(.footnote).foregroundStyle(.secondary).padding(.vertical, 8)
                        }
                    }
                    .card(padding: 6)
                }
            }
        }
    }

    private func collectionTile(_ c: Category, section: Bool = false) -> some View {
        let n = store.items(.category(c.id)).count
        return NavigationLink(value: ListFilter.category(c.id)) {
            HStack(spacing: 10) {
                CategoryMark(category: c, size: 18)
                    .frame(width: 34, height: 34)
                    .background(Theme.card, in: Circle())
                VStack(alignment: .leading, spacing: 1) {
                    Text(c.name).font(.system(.subheadline, design: .rounded, weight: .bold)).foregroundStyle(.primary).lineLimit(1)
                    Text("\(n) item\(n == 1 ? "" : "s")").font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .background(Color(hex: c.color).opacity(0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button("Edit", systemImage: "pencil") { editingCategory = CategoryEditTarget(categoryId: c.id, parentId: c.parentId) }
            if !section {
                Button("Add section", systemImage: "plus") { editingCategory = CategoryEditTarget(categoryId: nil, parentId: c.id) }
            }
        }
    }

    private func categoryRow(_ c: Category, depth: Int) -> some View {
        let n = store.items(.category(c.id)).count
        return NavigationLink(value: ListFilter.category(c.id)) {
            HStack(spacing: 10) {
                CategoryMark(category: c, size: depth == 0 ? 17 : 14)
                Text(c.name)
                    .font(.system(depth == 0 ? .body : .subheadline, design: .rounded, weight: depth == 0 ? .regular : .bold))
                    .foregroundStyle(.primary)
                Spacer()
                if n > 0 { Text("\(n)").foregroundStyle(.secondary).font(.subheadline) }
                if depth == 0 && !store.categories.sections(of: c.id).isEmpty {
                    Button {
                        withAnimation { store.toggleFolded(c.id) }
                    } label: {
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.bold))
                            .rotationEffect(.degrees(store.isFolded(c.id) ? 0 : 90))
                            .frame(width: 28, height: 28)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(store.isFolded(c.id) ? "Show sections" : "Hide sections")
                } else {
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                }
            }
            .padding(.vertical, depth == 0 ? 11 : 8)
            .padding(.leading, depth == 0 ? 8 : 34)
            .padding(.trailing, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button("Edit", systemImage: "pencil") { editingCategory = CategoryEditTarget(categoryId: c.id, parentId: c.parentId) }
            if depth == 0 {
                Button("Add section", systemImage: "plus") { editingCategory = CategoryEditTarget(categoryId: nil, parentId: c.id) }
            }
        }
    }
}

extension Store {
    /// A Notes category, or a section of one.
    func isNotes(_ categoryId: String?) -> Bool {
        guard let id = categoryId, let c = categories.first(where: { $0.id == id }) else { return false }
        return c.kind == "notes" || categories.first(where: { $0.id == c.parentId })?.kind == "notes"
    }
    func isNote(_ r: Reminder) -> Bool { isNotes(r.categoryId) }

    /// The cards on Home, in the order you put them (the website uses the same order).
    var homeCardKeys: [String] {
        let groups = (prefs.homeGroups ?? []).map { "g:\($0.id)" }
        return inOrder(["collections", "media"] + groups + ["categories"], prefs.homeCards, id: { $0 })
    }

    func items(_ f: ListFilter) -> [Reminder] {
        let cal = Calendar.current
        let endOfToday = cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: Date()))!
        // Steps (subtasks) show inside their reminder, not in lists.
        // Notes have no dates or checkboxes: they stay on the Notes page.
        let open = reminders.filter { !$0.isDone && $0.parentId == nil && !isNote($0) }
        switch f {
        case .today: return open.filter { ($0.dueAt ?? .distantFuture) < endOfToday }
        case .upcoming: return open.filter { ($0.dueAt ?? .distantPast) >= endOfToday }
        case .inbox: return open.filter { $0.categoryId == nil }
        case .all: return open
        case .focus: return open.filter(\.focused)
        case .alarms: return open.filter(\.alarm)
        case .places: return open.filter { $0.place != nil }
        case .completed:
            return reminders.filter { $0.isDone && $0.parentId == nil }.sorted { ($0.completedAt ?? .distantPast) > ($1.completedAt ?? .distantPast) }
        case .day(let d): return open.filter { $0.dueAt.map { cal.isDate($0, inSameDayAs: d) } ?? false }
        case .category(let id):
            let ids = Set([id] + categories.sections(of: id).map(\.id))
            let pool = isNotes(id) ? reminders.filter { !$0.isDone && $0.parentId == nil } : open
            return pool.filter { $0.categoryId.map(ids.contains) ?? false }
        }
    }
}

struct ToastView: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        let text = store.error ?? store.toast
        if let text {
            VStack(spacing: 8) {
                Text(text)
                    .font(.subheadline)
                    .foregroundStyle(store.error != nil ? .red : .primary)
                    .multilineTextAlignment(.center)
                if store.error == nil, !store.toastLinks.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(store.toastLinks) { l in
                            Button {
                                if let u = URL(string: l.url) { openURL(u) }
                            } label: {
                                Text("\(l.label) ↗").font(.caption.weight(.semibold))
                                    .padding(.horizontal, 10).padding(.vertical, 5)
                                    .background(Theme.tide.opacity(0.15), in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .padding(.horizontal, 16)
            .padding(.bottom, 90)
            .task(id: text) {
                // Busy messages ("Looking it up…") stay until replaced.
                if text.hasSuffix("…") { return }
                try? await Task.sleep(for: .seconds(store.toastLinks.isEmpty ? 3 : 10))
                store.toast = nil
                store.error = nil
                store.toastLinks = []
            }
            .onTapGesture { store.toast = nil; store.error = nil; store.toastLinks = [] }
        }
    }
}

extension Color {
    /// "#2563eb" → Color.
    init(hex: String) {
        let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let v = UInt64(s, radix: 16) ?? 0x888888
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}
