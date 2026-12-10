import SwiftUI

/// The "+" button's sheet: type a reminder in plain English and pick where it goes.
struct AddSheet: View {
    let target: AddTarget
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var creator = ""
    @State private var categoryId: String?
    @State private var focusTask = false
    @State private var busy = false
    @FocusState private var typing: Bool

    private var category: Category? { categoryId.flatMap { id in store.categories.first { $0.id == id } } }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 14) {
                TextField("Call mom Friday 5pm", text: $text, axis: .vertical)
                    .font(.system(.title3, design: .rounded))
                    .lineLimit(1...4)
                    .focused($typing)
                    .submitLabel(.done)
                    .onSubmit { Task { await add() } }
                    .padding(14)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))

                if let media = MediaKind(category) {
                    TextField(media.creatorLabel, text: $creator)
                        .textInputAutocapitalization(.words)
                        .padding(12)
                        .background(Theme.card, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }

                Text("Dates, times and repeats are read from what you type: “every Monday 8am”, “tomorrow”, “in 2 hours”.")
                    .font(.caption).foregroundStyle(.secondary)

                Text("Put it in").font(.system(.subheadline, design: .rounded, weight: .semibold))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        chip(nil, "Inbox")
                        ForEach(store.categories.treeOrder(), id: \.category.id) { item in
                            chip(item.category, item.depth == 1 ? "› \(item.category.name)" : item.category.name)
                        }
                    }
                }

                Toggle(isOn: $focusTask) { Label("Focus task", systemImage: "scope") }
                    .tint(Theme.coral)

                Spacer()
            }
            .padding(16)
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
                categoryId = target.categoryId
                focusTask = target.focused
                typing = true
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func chip(_ c: Category?, _ label: String) -> some View {
        let selected = categoryId == c?.id
        return Button { categoryId = c?.id } label: {
            HStack(spacing: 4) {
                CategoryMark(category: c, size: 12)
                Text(label).font(.subheadline.weight(selected ? .bold : .regular))
            }
            .padding(.horizontal, 10).padding(.vertical, 7)
            .background(selected ? Theme.tide.opacity(0.18) : Theme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Theme.tide : Theme.line))
        }
        .buttonStyle(.plain)
    }

    private func add() async {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !busy else { return }
        busy = true
        defer { busy = false }
        if await store.add(t, categoryId: categoryId, creator: creator, focused: focusTask) != nil { dismiss() }
    }
}
