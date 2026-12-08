import SwiftUI

/// What a list screen shows.
enum ListFilter: Hashable {
    case today, upcoming, inbox, all, completed
    case category(String)
}

struct HomeView: View {
    @Environment(Store.self) private var store
    @Environment(Router.self) private var router
    @State private var path = NavigationPath()
    @State private var newCategory = false
    @State private var categoryName = ""

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    link(.today, "Today", "calendar", .blue)
                    link(.upcoming, "Upcoming", "calendar.badge.clock", .red)
                    link(.inbox, "Inbox", "tray", .gray)
                    link(.all, "All", "list.bullet", .indigo)
                }
                Section("Categories") {
                    ForEach(store.categories.treeOrder(), id: \.category.id) { item in
                        NavigationLink(value: ListFilter.category(item.category.id)) {
                            HStack {
                                Circle().fill(Color(hex: item.category.color)).frame(width: 10, height: 10)
                                Text(item.category.name)
                                Spacer()
                                count(.category(item.category.id))
                            }
                            .padding(.leading, item.depth == 1 ? 18 : 0)
                        }
                    }
                    Button("New category", systemImage: "plus") { newCategory = true }
                }
                Section {
                    link(.completed, "Completed", "checkmark.circle", .green)
                }
            }
            .navigationTitle("Reminders")
            .navigationDestination(for: ListFilter.self) { ReminderListView(filter: $0) }
            .navigationDestination(for: Reminder.ID.self) { id in ReminderEditor(id: id) }
            .toolbar {
                NavigationLink { SettingsView() } label: { Image(systemName: "gearshape") }
            }
            .refreshable { await store.load() }
            .alert("New category", isPresented: $newCategory) {
                TextField("Name", text: $categoryName)
                Button("Add") {
                    let name = categoryName.trimmingCharacters(in: .whitespaces)
                    categoryName = ""
                    if !name.isEmpty { Task { await store.addCategory(name) } }
                }
                Button("Cancel", role: .cancel) { categoryName = "" }
            }
            .onChange(of: router.openReminderId) { _, id in
                if let id { path.append(id); router.openReminderId = nil }
            }
        }
        .overlay(alignment: .bottom) { ToastView() }
    }

    private func link(_ f: ListFilter, _ title: String, _ icon: String, _ color: Color) -> some View {
        NavigationLink(value: f) {
            HStack {
                Label { Text(title) } icon: { Image(systemName: icon).foregroundStyle(color) }
                Spacer()
                if f != .completed { count(f) }
            }
        }
    }

    private func count(_ f: ListFilter) -> some View {
        let n = store.items(f).count
        return Text(n > 0 ? "\(n)" : "").foregroundStyle(.secondary)
    }
}

extension Store {
    func items(_ f: ListFilter) -> [Reminder] {
        let endOfToday = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: Date()))!
        let open = reminders.filter { !$0.isDone }
        switch f {
        case .today: return open.filter { ($0.dueAt ?? .distantFuture) < endOfToday }.sorted(by: Reminder.order)
        case .upcoming: return open.filter { ($0.dueAt ?? .distantPast) >= endOfToday }.sorted(by: Reminder.order)
        case .inbox: return open.filter { $0.categoryId == nil }.sorted(by: Reminder.order)
        case .all: return open.sorted(by: Reminder.order)
        case .completed:
            return reminders.filter(\.isDone).sorted { ($0.completedAt ?? .distantPast) > ($1.completedAt ?? .distantPast) }
        case .category(let id):
            let ids = Set([id] + categories.sections(of: id).map(\.id))
            return open.filter { $0.categoryId.map(ids.contains) ?? false }.sorted(by: Reminder.order)
        }
    }
}

struct ToastView: View {
    @Environment(Store.self) private var store

    var body: some View {
        let text = store.error ?? store.toast
        if let text {
            Text(text)
                .font(.subheadline)
                .padding(.horizontal, 16).padding(.vertical, 10)
                .background(.thinMaterial, in: Capsule())
                .foregroundStyle(store.error != nil ? .red : .primary)
                .padding(.bottom, 90)
                .task(id: text) {
                    try? await Task.sleep(for: .seconds(3))
                    store.toast = nil
                    store.error = nil
                }
                .onTapGesture { store.toast = nil; store.error = nil }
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
