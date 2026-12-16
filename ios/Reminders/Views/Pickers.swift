import SwiftUI
import PhotosUI

/// A compact menu of where a reminder goes: main categories, each opening its sections.
/// With `familyOf`, just that category and its sections.
struct CategoryMenu: View {
    @Binding var categoryId: String?
    var familyOf: String? = nil
    @Environment(Store.self) private var store

    var body: some View {
        let current = store.categories.first { $0.id == categoryId }
        Menu {
            if let fid = familyOf, let fam = store.categories.first(where: { $0.id == fid }) {
                item(fam)
                ForEach(store.categories.sections(of: fid)) { item($0) }
            } else {
                Button { categoryId = nil } label: { Label("Inbox", systemImage: categoryId == nil ? "checkmark" : "tray") }
                ForEach([false, true], id: \.self) { col in
                    Section(col ? "Collections" : "Categories") {
                        ForEach(store.categories.treeOrder(collections: col).filter { $0.depth == 0 }.map(\.category)) { c in
                            let secs = store.categories.sections(of: c.id)
                            if secs.isEmpty {
                                item(c)
                            } else {
                                Menu {
                                    item(c, label: "\(c.name) (main)")
                                    ForEach(secs) { item($0) }
                                } label: { CategoryLabel(text: c.name, category: c) }
                            }
                        }
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                CategoryMark(category: current, size: 12)
                Text(current?.name ?? "Inbox").lineLimit(1)
                Image(systemName: "chevron.down").font(.caption2.weight(.bold))
            }
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8).padding(.vertical, 6)
            .background(Theme.tide.opacity(0.12), in: Capsule())
            .frame(maxWidth: 140)
        }
        .accessibilityLabel("Where it goes: \(current?.name ?? "Inbox")")
    }

    private func item(_ c: Category, label: String? = nil) -> some View {
        Button { categoryId = c.id } label: {
            if categoryId == c.id {
                Label(label ?? c.name, systemImage: "checkmark")
            } else {
                CategoryLabel(text: label ?? c.name, category: c)
            }
        }
    }
}

/// Main categories as chips; picking one with sections shows them. No section picked = the main category.
struct TwoLevelChips: View {
    @Binding var categoryId: String?
    @Environment(Store.self) private var store

    var body: some View {
        let current = store.categories.first { $0.id == categoryId }
        let mainId = current.map { $0.parentId ?? $0.id }
        VStack(alignment: .leading, spacing: 8) {
            ForEach([false, true], id: \.self) { col in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        if !col { chip(nil, "Inbox", selected: categoryId == nil) }
                        ForEach(store.categories.treeOrder(collections: col).filter { $0.depth == 0 }.map(\.category)) { c in
                            chip(c, store.categories.sections(of: c.id).isEmpty ? c.name : "\(c.name) ›", selected: mainId == c.id)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
            if let mainId, case let secs = store.categories.sections(of: mainId), !secs.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        Text("In \(store.categories.label(for: mainId)):").font(.caption).foregroundStyle(.secondary)
                        chip(store.categories.first { $0.id == mainId }, "(main)", selected: categoryId == mainId, small: true)
                        ForEach(secs) { s in chip(s, s.name, selected: categoryId == s.id, small: true) }
                    }
                    .padding(8)
                }
                .background(Theme.tide.opacity(0.07), in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    private func chip(_ c: Category?, _ label: String, selected: Bool, small: Bool = false) -> some View {
        Button { categoryId = c?.id } label: {
            HStack(spacing: 4) {
                CategoryMark(category: c, size: small ? 10 : 12)
                Text(label).font((small ? Font.caption : .subheadline).weight(selected ? .bold : .regular))
            }
            .padding(.horizontal, small ? 8 : 10).padding(.vertical, small ? 5 : 7)
            .background(selected ? Theme.tide.opacity(0.18) : Theme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Theme.tide : Theme.line))
        }
        .buttonStyle(.plain)
    }
}

/// Quick time chips: "In 1 hr", "9 AM", "Noon"… They set the time on `day` (or the next one).
struct TimeChips: View {
    var day: Date?
    var onPick: (Date) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(TimePicks.all, id: \.label) { p in
                    Button(p.label) { onPick(TimePicks.date(hour: p.hour, minute: p.minute, on: day)) }
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10).padding(.vertical, 6)
                        .background(Theme.tide.opacity(0.12), in: Capsule())
                        .buttonStyle(.plain)
                }
            }
        }
    }
}

/// Drag categories, and sections within their category, into the order you like.
struct CategoryOrderView: View {
    @Environment(Store.self) private var store

    var body: some View {
        List {
            Section("Home") {
                ForEach(cards, id: \.self) { k in
                    if k.hasPrefix("g:") {
                        Label(store.prefs.homeGroups?.first { "g:\($0.id)" == k }?.name ?? "Section", systemImage: "square.grid.2x2")
                    } else {
                        Label(k == "media" ? "Media" : k.capitalized, systemImage: k == "collections" ? "square.grid.2x2" : k == "media" ? "play.rectangle" : "list.bullet")
                    }
                }
                .onMove { from, to in
                    var ids = cards
                    ids.move(fromOffsets: from, toOffset: to)
                    Task { await store.savePrefs(["homeCards": ids]) { $0.homeCards = ids } }
                }
            }
            Section("Lists at the top") {
                ForEach(tiles) { t in
                    Label { Text(t.title) } icon: { Image(systemName: t.icon).foregroundStyle(t.color) }
                }
                .onMove { from, to in
                    var ids = tiles.map(\.id)
                    ids.move(fromOffsets: from, toOffset: to)
                    Task { await store.savePrefs(["homeTiles": ids]) { $0.homeTiles = ids } }
                }
            }
            ForEach([true, false], id: \.self) { col in
                let top = store.categories.treeOrder(collections: col).filter { $0.depth == 0 }.map(\.category)
                Section(col ? "Collections" : "Categories") {
                    ForEach(top) { c in
                        HStack { CategoryMark(category: c, size: 15); Text(c.name) }
                    }
                    .onMove { from, to in move(top, from, to) }
                }
                ForEach(top.filter { !store.categories.sections(of: $0.id).isEmpty }) { c in
                    let secs = store.categories.sections(of: c.id)
                    Section("Sections of \(c.name)") {
                        ForEach(secs) { s in
                            HStack { CategoryMark(category: s, size: 13); Text(s.name).bold() }
                        }
                        .onMove { from, to in move(secs, from, to) }
                    }
                }
            }
        }
        .environment(\.editMode, .constant(.active))
        .navigationTitle("Rearrange")
    }

    private var tiles: [HomeView.Tile] { inOrder(HomeView.allTiles, store.prefs.homeTiles, id: \.id) }
    private var cards: [String] { store.homeCardKeys }

    private func move(_ list: [Category], _ from: IndexSet, _ to: Int) {
        var ids = list.map(\.id)
        ids.move(fromOffsets: from, toOffset: to)
        Task { await store.reorder("categories", ids: ids) }
    }
}

/// A menu item with the category's own symbol (the same drawing as on the web).
struct CategoryLabel: View {
    let text: String
    let category: Category
    var body: some View {
        if let image = Icons.image(category.icon) {
            Label(text, image: image)
        } else {
            Label(text, systemImage: "circle.fill")
        }
    }
}
