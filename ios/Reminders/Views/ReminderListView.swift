import SwiftUI

struct ReminderListView: View {
    let filter: ListFilter
    @Environment(Store.self) private var store
    @State private var text = ""
    @State private var creator = ""
    @State private var sectionId: String?
    @FocusState private var typing: Bool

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
        case .completed: return "Completed"
        case .category: return category?.name ?? "Category"
        }
    }

    var body: some View {
        let items = store.items(filter)
        List {
            if let category {
                let sections = store.categories.sections(of: category.id)
                rows(items.filter { $0.categoryId == category.id })
                ForEach(sections) { s in
                    Section(s.name) { rows(items.filter { $0.categoryId == s.id }) }
                }
            } else {
                rows(items)
            }
            if items.isEmpty {
                Text(filter == .completed ? "Nothing completed yet." : "Nothing here.")
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle(title)
        .refreshable { await store.load() }
        .safeAreaInset(edge: .bottom) { if filter != .completed { quickAdd } }
    }

    @ViewBuilder
    private func rows(_ list: [Reminder]) -> some View {
        ForEach(list) { r in
            NavigationLink(value: r.id) { ReminderRow(reminder: r, showCategory: category == nil) }
                .swipeActions(edge: .trailing) {
                    Button(role: .destructive) { Task { await store.delete(r) } } label: { Label("Delete", systemImage: "trash") }
                    if !r.isDone {
                        Menu {
                            snoozeButton(r, "10 minutes", Date().addingTimeInterval(600))
                            snoozeButton(r, "1 hour", Date().addingTimeInterval(3600))
                            snoozeButton(r, "Tonight", Calendar.current.date(bySettingHour: 19, minute: 0, second: 0, of: Date())!)
                            snoozeButton(r, "Tomorrow morning", tomorrowMorning)
                        } label: { Label("Snooze", systemImage: "moon.zzz") }
                        .tint(.orange)
                    }
                }
                .swipeActions(edge: .leading) {
                    Button { Task { await store.complete(r, !r.isDone) } } label: {
                        Label(r.isDone ? "Not done" : "Done", systemImage: "checkmark")
                    }
                    .tint(.green)
                }
        }
    }

    private var tomorrowMorning: Date {
        let t = Calendar.current.date(byAdding: .day, value: 1, to: Date())!
        let (h, m) = Alerts.parseHHMM(store.me?.allDayTime ?? "09:00") ?? (9, 0)
        return Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: t)!
    }

    private func snoozeButton(_ r: Reminder, _ label: String, _ until: Date) -> some View {
        Button(label) { Task { await store.snooze(r, until: until) } }
    }

    private var quickAdd: some View {
        let media = MediaKind(category)
        let sections = category.map { store.categories.sections(of: $0.id) } ?? []
        return VStack(spacing: 8) {
            if typing && !sections.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        chip(category?.name ?? "", selected: sectionId == nil) { sectionId = nil }
                        ForEach(sections) { s in chip(s.name, selected: sectionId == s.id) { sectionId = s.id } }
                    }
                }
            }
            HStack {
                TextField(placeholder, text: $text, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($typing)
                    .submitLabel(.done)
                    .onSubmit(add)
                Button(action: add) { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                    .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            if let media, typing || !text.isEmpty {
                TextField(media.creatorLabel, text: $creator)
                    .textInputAutocapitalization(.words)
                    .focused($typing)
            }
        }
        .padding(12)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
        .padding(.horizontal)
        .padding(.bottom, 6)
    }

    private var placeholder: String {
        switch MediaKind(category) {
        case .book: return "Add a book"
        case .movie: return "Add a movie"
        case .show: return "Add a show"
        case nil: return "Add a reminder: “Call mom Friday 5pm”"
        }
    }

    private func chip(_ name: String, selected: Bool, _ action: @escaping () -> Void) -> some View {
        Button(name, action: action)
            .font(.caption)
            .padding(.horizontal, 10).padding(.vertical, 5)
            .background(selected ? Color.accentColor.opacity(0.2) : Color.secondary.opacity(0.12), in: Capsule())
            .buttonStyle(.plain)
    }

    private func add() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        let target = sectionId ?? category?.id
        let by = creator
        text = ""
        creator = ""
        Task {
            var typed = t
            // Today's list: a reminder with no date of its own is for today.
            if filter == .today && !t.lowercased().contains("today") { typed += " today" }
            _ = await store.add(typed, categoryId: target, creator: by)
        }
    }
}

struct ReminderRow: View {
    let reminder: Reminder
    var showCategory = true
    @Environment(Store.self) private var store

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Button {
                Task { await store.complete(reminder, !reminder.isDone) }
            } label: {
                Image(systemName: reminder.isDone ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(reminder.isDone ? .green : .secondary)
            }
            .buttonStyle(.plain)
            VStack(alignment: .leading, spacing: 3) {
                Text(reminder.title)
                    .strikethrough(reminder.isDone)
                    .foregroundStyle(reminder.isDone ? .secondary : .primary)
                HStack(spacing: 6) {
                    if let due = reminder.dueText {
                        Text(due).foregroundStyle(reminder.isOverdue ? .red : .secondary)
                    }
                    if reminder.alarm { Image(systemName: "alarm").foregroundStyle(.orange) }
                    if reminder.recurrence != nil { Image(systemName: "repeat") }
                    if let p = reminder.place {
                        Label(p.name, systemImage: p.arriving ? "location.fill" : "location.slash")
                            .labelStyle(.titleAndIcon)
                    }
                    if let e = reminder.expiresOn { Text("Expires \(e)") }
                    if showCategory, reminder.categoryId != nil {
                        Text(store.categories.label(for: reminder.categoryId))
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
        }
    }
}
