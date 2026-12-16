import SwiftUI

/// Which Home card is being edited: Collections, one of yours, or a new one.
enum HomeEdit: Identifiable, Hashable {
    case collections
    case group(String)
    case new(from: String?)

    var id: String {
        switch self {
        case .collections: return "collections"
        case .group(let id): return "g:\(id)"
        case .new(let from): return "new:\(from ?? "")"
        }
    }
}

/// Choose what a Home card shows. Collections: any category can be one. Your own sections
/// ("House"): a name, and the categories or sections in it. Same as the website.
struct HomeSectionEditor: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let edit: HomeEdit
    @State private var name = ""
    @State private var ids: [String] = []
    @State private var newName = ""
    @State private var loaded = false

    private var groups: [HomeGroup] { store.prefs.homeGroups ?? [] }
    private var existing: HomeGroup? {
        if case .group(let id) = edit { return groups.first { $0.id == id } }
        return nil
    }
    private var isCollections: Bool { edit == .collections }
    private var top: [Category] { store.categories.filter { $0.parentId == nil }.sorted { $0.position < $1.position } }

    var body: some View {
        NavigationStack {
            Form {
                if !isCollections {
                    Section("Name") { TextField("House", text: $name) }
                }
                if isCollections {
                    Section {
                        HStack {
                            TextField("New collection…", text: $newName)
                            Button("Add") { Task { await addCollection() } }.disabled(newName.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    } footer: { Text("Any category can be a collection. Tick what shows under Collections on Home.") }
                }
                Section {
                    ForEach(top) { c in
                        row(c, depth: 0)
                        if !isCollections {
                            ForEach(store.categories.sections(of: c.id)) { s in row(s, depth: 1) }
                        }
                    }
                } footer: {
                    if !isCollections { Text("The categories themselves don't change; this only arranges Home.") }
                }
                if existing != nil {
                    Section {
                        Button("Remove this home section", role: .destructive) { Task { await remove() } }
                    }
                }
            }
            .navigationTitle(isCollections ? "Collections on Home" : existing.map { "Edit \($0.name)" } ?? "New home section")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                        .bold()
                        .disabled(!isCollections && name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear(perform: start)
        }
    }

    private func row(_ c: Category, depth: Int) -> some View {
        Button {
            if let i = ids.firstIndex(of: c.id) { ids.remove(at: i) } else { ids.append(c.id) }
        } label: {
            HStack(spacing: 10) {
                Image(systemName: ids.contains(c.id) ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(ids.contains(c.id) ? Theme.tide : .secondary)
                CategoryMark(category: c, size: depth == 0 ? 16 : 13)
                Text(c.name).font(depth == 0 ? .body : .subheadline.bold()).foregroundStyle(.primary)
                Spacer()
                if c.isCollection && !isCollections && depth == 0 { Text("collection").font(.caption).foregroundStyle(.secondary) }
            }
            .padding(.leading, depth == 0 ? 0 : 26)
        }
    }

    private func start() {
        guard !loaded else { return }
        loaded = true
        switch edit {
        case .collections:
            ids = HomeLayout(store.categories, store.prefs).collections.map(\.id)
        case .group:
            name = existing?.name ?? ""
            ids = existing?.ids ?? []
        case .new(let from):
            if let from, let c = store.categories.first(where: { $0.id == from }) {
                name = c.name
                let secs = store.categories.sections(of: c.id)
                ids = secs.isEmpty ? [c.id] : secs.map(\.id)
            }
        }
    }

    private func save() async {
        if isCollections {
            let chosen = ids
            await store.savePrefs(["homeCollections": chosen]) { $0.homeCollections = chosen }
        } else {
            let g = HomeGroup(id: existing?.id ?? HomeGroup.newId(), name: name.trimmingCharacters(in: .whitespaces), ids: ids)
            let next = existing != nil ? groups.map { $0.id == g.id ? g : $0 } : groups + [g]
            var patch: [String: Any] = ["homeGroups": next.map(\.json)]
            var cards = store.homeCardKeys
            if existing == nil {
                // A new section goes just above Categories.
                cards.removeAll { $0 == "g:\(g.id)" }
                if let at = cards.firstIndex(of: "categories") { cards.insert("g:\(g.id)", at: at) } else { cards.append("g:\(g.id)") }
                patch["homeCards"] = cards
            }
            let newCards = cards
            await store.savePrefs(patch) {
                $0.homeGroups = next
                if existing == nil { $0.homeCards = newCards }
            }
        }
        dismiss()
    }

    private func remove() async {
        guard let e = existing else { return }
        let next = groups.filter { $0.id != e.id }
        await store.savePrefs(["homeGroups": next.map(\.json)]) { $0.homeGroups = next }
        dismiss()
    }

    private func addCollection() async {
        let n = newName.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty, let c = await store.addCategory(n) else { return }
        ids.append(c.id)
        newName = ""
    }
}

/// Settings: the Home page's cards, each with Edit, and a way to add your own.
struct HomeSectionsSettings: View {
    @Environment(Store.self) private var store
    @State private var editing: HomeEdit?
    @State private var from = ""

    var body: some View {
        let layout = HomeLayout(store.categories, store.prefs)
        Section {
            Button { editing = .collections } label: {
                HStack { Text("Collections").foregroundStyle(.primary); Spacer(); Text("\(layout.collections.count) shown").foregroundStyle(.secondary) }
            }
            ForEach(layout.groups, id: \.group.id) { g in
                Button { editing = .group(g.group.id) } label: {
                    HStack { Text(g.group.name).foregroundStyle(.primary); Spacer(); Text("\(g.items.count) in it").foregroundStyle(.secondary) }
                }
            }
            Picker("Start from", selection: $from) {
                Text("Empty").tag("")
                ForEach(store.categories.filter { $0.parentId == nil && !$0.isCollection }.sorted { $0.position < $1.position }) { c in
                    Text("“\(c.name)” and its sections").tag(c.id)
                }
            }
            Button("New home section", systemImage: "plus") { editing = .new(from: from.isEmpty ? nil : from) }
        } header: {
            Text("Home page")
        } footer: {
            Text("Choose what's under Collections, and make sections of your own (like a House section with its rooms) that show as a row of buttons on Home, the way Media does.")
        }
        .sheet(item: $editing) { e in HomeSectionEditor(edit: e) }
    }
}
