import SwiftUI

/// Edit a category (categoryId set), or make a new one / a new section (parentId set).
struct CategoryEditTarget: Identifiable, Hashable {
    var categoryId: String?
    var parentId: String?
    var id: String { "\(categoryId ?? "new").\(parentId ?? "")" }
}

struct CategoryEditor: View {
    let target: CategoryEditTarget
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var color = Theme.palette[0]
    @State private var icon: String?
    @State private var kind = "normal"
    @State private var confirmDelete = false
    @State private var saving = false
    @State private var askSections = false

    private var existing: Category? { target.categoryId.flatMap { id in store.categories.first { $0.id == id } } }
    private var parent: Category? { target.parentId.flatMap { id in store.categories.first { $0.id == id } } }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 12) {
                        CategoryMark(category: Category(id: "", name: name, color: color, position: 0, kind: kind, parentId: nil, icon: icon), size: 22)
                        TextField(parent != nil ? "Section name" : "Category name", text: $name)
                            .font(.system(.title3, design: .rounded, weight: .semibold))
                    }
                    if let parent { Text("Section of \(parent.name)").font(.footnote).foregroundStyle(.secondary) }
                }
                Section("Color") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6), spacing: 12) {
                        ForEach(Theme.palette, id: \.self) { hex in
                            Circle().fill(Color(hex: hex)).frame(width: 30, height: 30)
                                .overlay(Circle().strokeBorder(.white, lineWidth: color == hex ? 3 : 0))
                                .overlay(Circle().strokeBorder(Color(hex: hex), lineWidth: color == hex ? 1 : 0).padding(-3))
                                .onTapGesture { color = hex }
                                .accessibilityLabel(hex)
                        }
                    }
                    .padding(.vertical, 4)
                }
                Section("Symbol") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 7), spacing: 10) {
                        Button { icon = nil } label: {
                            Circle().fill(Color(hex: color)).frame(width: 12, height: 12)
                                .frame(width: 36, height: 36)
                                .background(icon == nil ? Color(hex: color).opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 9))
                        }
                        .accessibilityLabel("No symbol")
                        ForEach(Icons.all, id: \.name) { item in
                            Button { icon = item.name } label: {
                                Image("cat-\(item.name)").renderingMode(.template).resizable().scaledToFit()
                                    .frame(width: 20, height: 20)
                                    .foregroundStyle(Color(hex: color))
                                    .frame(width: 36, height: 36)
                                    .background(icon == item.name ? Color(hex: color).opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 9))
                            }
                            .accessibilityLabel(item.name)
                        }
                    }
                    .buttonStyle(.plain)
                    .padding(.vertical, 4)
                }
                if parent == nil && existing?.parentId == nil {
                    Section {
                        Picker("Type", selection: $kind) {
                            ForEach(Category.kindLabels, id: \.0) { Text($0.1).tag($0.0) }
                        }
                    } footer: {
                        Text("Lists suit books and movies. Leftovers tracks food by expiration date. Collections (long-term, daily, media, places, recipes, groceries) get their own block on Home.")
                    }
                }
                if existing != nil {
                    Section {
                        Button("Delete", role: .destructive) { confirmDelete = true }
                    }
                }
            }
            .navigationTitle(existing == nil ? (parent == nil ? "New category" : "New section") : "Edit")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        // A main category's new color: ask whether its sections follow.
                        if let c = existing, c.parentId == nil, color != c.color,
                           store.categories.sections(of: c.id).contains(where: { $0.color != color }) {
                            askSections = true
                        } else {
                            Task { await save() }
                        }
                    }
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || saving)
                }
            }
            .confirmationDialog("Use this color for its sections too?", isPresented: $askSections, titleVisibility: .visible) {
                Button("Sections too") { Task { await save(sectionsToo: true) } }
                Button("Just \(existing?.name ?? "this one")") { Task { await save() } }
            }
            .confirmationDialog("Delete \(existing?.name ?? "")?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    if let id = existing?.id { Task { await store.deleteCategory(id); dismiss() } }
                }
            } message: {
                Text("Its reminders move to the Inbox.")
            }
            .onAppear {
                if let c = existing {
                    name = c.name; color = c.color; icon = c.icon; kind = c.kind
                } else if let p = parent {
                    color = p.color
                }
            }
        }
    }

    private func save(sectionsToo: Bool = false) async {
        saving = true
        defer { saving = false }
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        var id = existing?.id
        var fields: [String: Any] = [:]
        if id == nil {
            guard let c = await store.addCategory(trimmed, parentId: target.parentId) else { return }
            id = c.id
            fields = ["color": color, "icon": icon ?? NSNull()]
            if kind != "normal" { fields["kind"] = kind }
        } else if let c = existing {
            if trimmed != c.name { fields["name"] = trimmed }
            if color != c.color { fields["color"] = color }
            if icon != c.icon { fields["icon"] = icon ?? NSNull() }
            if kind != c.kind { fields["kind"] = kind }
        }
        if let id, !fields.isEmpty { await store.updateCategory(id, fields) }
        if sectionsToo, let id {
            for s in store.categories.sections(of: id) where s.color != color {
                await store.updateCategory(s.id, ["color": color])
            }
        }
        dismiss()
    }
}
