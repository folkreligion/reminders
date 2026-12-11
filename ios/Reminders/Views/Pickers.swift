import SwiftUI
import PhotosUI

/// The add bar at the top of Home: type and press return. The menu at its right end picks the list.
struct QuickAddBar: View {
    var familyOf: String? = nil
    var defaultCategory: String? = nil
    @Environment(Store.self) private var store
    @Environment(Router.self) private var router
    @State private var text = ""
    @State private var categoryId: String?
    @State private var photo: PhotosPickerItem?
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "plus.circle.fill").foregroundStyle(Theme.tide).font(.title3)
            TextField("Add a reminder… “call mom 6pm”", text: $text)
                .focused($focused)
                .submitLabel(.done)
                .onSubmit(add)
            CategoryMenu(categoryId: $categoryId, familyOf: familyOf)
            PhotosPicker(selection: $photo, matching: .images) {
                Image(systemName: "photo.badge.plus").foregroundStyle(Theme.tide)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Add from a photo or screenshot")
            .onChange(of: photo) { _, item in
                guard let item else { return }
                photo = nil
                let typed = text
                text = ""
                let c = categoryId
                Task {
                    guard let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) else {
                        store.toast = "Couldn't open that photo"
                        return
                    }
                    await store.addPhoto(img, text: typed, categoryId: c)
                }
            }
            Button {
                router.adding = AddTarget(categoryId: categoryId, text: text)
                text = ""
            } label: { Image(systemName: "slider.horizontal.3").foregroundStyle(Theme.tide) }
            .buttonStyle(.borderless)
            .accessibilityLabel("More options")
        }
        .padding(.horizontal, 12).padding(.vertical, 10)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.line))
        .onAppear { categoryId = defaultCategory }
    }

    private func add() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        text = ""
        let c = categoryId
        Task { await store.add(t, categoryId: c) }
    }
}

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
                                } label: { Label(c.name, systemImage: Icons.symbol(c.icon) ?? "circle.fill") }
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
            Label(label ?? c.name, systemImage: categoryId == c.id ? "checkmark" : (Icons.symbol(c.icon) ?? "circle.fill"))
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
            ForEach([false, true], id: \.self) { col in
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
        .navigationTitle("Reorder")
    }

    private func move(_ list: [Category], _ from: IndexSet, _ to: Int) {
        var ids = list.map(\.id)
        ids.move(fromOffsets: from, toOffset: to)
        Task { await store.reorder("categories", ids: ids) }
    }
}
