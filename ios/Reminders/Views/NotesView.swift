import SwiftUI

/// Notes: free writing with no dates or checkboxes. A card for each (its title and the
/// start of what's written), newest first; tap one to write in it. Same as the website.
struct NotesView: View {
    let category: Category
    @Environment(Store.self) private var store
    @State private var query = ""
    @State private var open: NoteTarget?

    private var sections: [Category] { [category] + store.categories.sections(of: category.id) }

    var body: some View {
        List {
            ForEach(sections) { c in
                let shown = notes(in: c.id)
                Section {
                    if shown.isEmpty {
                        Text(query.isEmpty ? "No notes yet." : "No notes match.").foregroundStyle(.secondary)
                    }
                    ForEach(shown) { r in
                        Button { open = NoteTarget(noteId: r.id, categoryId: r.categoryId) } label: { card(r) }
                            .buttonStyle(.plain)
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) { Task { await store.delete(r) } } label: { Label("Delete", systemImage: "trash") }
                            }
                    }
                } header: {
                    if sections.count > 1 {
                        HStack {
                            Text(c.name)
                            Spacer()
                            Button("+ Note") { open = NoteTarget(noteId: nil, categoryId: c.id) }.font(.caption.weight(.semibold))
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.page.ignoresSafeArea())
        .navigationTitle(category.name)
        .searchable(text: $query, prompt: "Search notes")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { open = NoteTarget(noteId: nil, categoryId: category.id) } label: { Label("New note", systemImage: "square.and.pencil") }
            }
        }
        .sheet(item: $open) { NoteEditor(target: $0) }
    }

    private func notes(in id: String) -> [Reminder] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return store.reminders
            .filter { $0.categoryId == id && $0.parentId == nil && !$0.isDone }
            .filter { q.isEmpty || "\($0.title)\n\($0.notes)".lowercased().contains(q) }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private func card(_ r: Reminder) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(r.title).font(.system(.body, design: .rounded, weight: .semibold)).lineLimit(1)
            let n = r.notes.trimmingCharacters(in: .whitespacesAndNewlines)
            if !n.isEmpty {
                Text(n).font(.subheadline).foregroundStyle(.secondary).lineLimit(3)
            }
            Text(r.createdAt.formatted(date: .abbreviated, time: .omitted)).font(.caption2).foregroundStyle(.tertiary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .padding(.vertical, 2)
    }
}

struct NoteTarget: Identifiable, Hashable {
    var noteId: String?
    var categoryId: String?
    var id: String { noteId ?? "new.\(categoryId ?? "")" }
}

/// Writing a note: a title and as much as you like. Saves as you go.
struct NoteEditor: View {
    let target: NoteTarget
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var noteId: String?
    @State private var title = ""
    @State private var text = ""
    @State private var saved = (title: "", text: "")
    @State private var saving = false
    @State private var confirmDelete = false
    @FocusState private var focus: Field?
    private enum Field { case title, body }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 8) {
                TextField("Title", text: $title)
                    .font(.system(.title2, design: .rounded, weight: .bold))
                    .focused($focus, equals: .title)
                TextEditor(text: $text)
                    .font(.body)
                    .scrollContentBackground(.hidden)
                    .focused($focus, equals: .body)
                    .overlay(alignment: .topLeading) {
                        if text.isEmpty {
                            Text("Write anything…").foregroundStyle(.tertiary).padding(.top, 8).padding(.leading, 5).allowsHitTesting(false)
                        }
                    }
            }
            .padding()
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle(noteId == nil ? "New note" : "Note")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { Task { await save(); dismiss() } }
                }
                if noteId != nil {
                    ToolbarItem(placement: .destructiveAction) {
                        Button(role: .destructive) { confirmDelete = true } label: { Image(systemName: "trash") }
                            .accessibilityLabel("Delete note")
                    }
                }
            }
            .confirmationDialog("Delete this note?", isPresented: $confirmDelete) {
                Button("Delete", role: .destructive) {
                    if let r = store.reminders.first(where: { $0.id == noteId }) { Task { await store.delete(r) } }
                    noteId = nil
                    dismiss()
                }
            }
            // Saves a moment after you stop typing.
            .task(id: "\(title)\u{1}\(text)") {
                try? await Task.sleep(for: .milliseconds(800))
                if !Task.isCancelled { await save() }
            }
            .onDisappear { Task { await save() } }
        }
        .onAppear {
            noteId = target.noteId
            if let r = store.reminders.first(where: { $0.id == target.noteId }) {
                title = r.title
                text = r.notes
                saved = (title: r.title, text: r.notes)
            }
            focus = target.noteId == nil ? .title : .body
        }
    }

    /// A note with no title is named after its first line.
    private var titled: String {
        let t = title.trimmingCharacters(in: .whitespaces)
        if !t.isEmpty { return t }
        let first = text.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: "\n").first.map(String.init) ?? ""
        return String(first.prefix(80))
    }

    private func save() async {
        let t = titled
        guard !t.isEmpty, !saving, t != saved.title || text != saved.text else { return }
        saving = true
        defer { saving = false }
        saved = (title: t, text: text)
        if let id = noteId {
            var f: [String: Any] = [:]
            if let r = store.reminders.first(where: { $0.id == id }) {
                if r.title != t { f["title"] = t }
                if r.notes != text { f["notes"] = text }
            }
            if !f.isEmpty { await store.update(id, f) }
        } else if let made = await store.add(t, categoryId: target.categoryId) {
            noteId = made.id
            if !text.isEmpty { await store.update(made.id, ["notes": text]) }
        }
    }
}
