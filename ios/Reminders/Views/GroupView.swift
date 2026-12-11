import SwiftUI

/// Several reminders went off at the same time: all of them, each with Done and Snooze.
struct GroupView: View {
    let ids: [String]
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var handled: Set<String> = []

    private var items: [Reminder] {
        ids.compactMap { id in store.reminders.first { $0.id == id } }.filter { !$0.isDone && !handled.contains($0.id) }
    }

    private static let snoozes: [(String, TimeInterval)] = [("10 min", 600), ("30 min", 1800), ("1 hour", 3600), ("3 hours", 10800)]

    var body: some View {
        NavigationStack {
            List {
                ForEach(items) { r in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.title).font(.headline)
                                if let first = r.notes.split(separator: "\n").first { Text(first).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                            }
                            Spacer()
                            Menu {
                                ForEach(Self.snoozes, id: \.0) { label, secs in
                                    Button(label) { snooze(r, secs) }
                                }
                                Button("Tomorrow morning") { snooze(r, Self.tomorrow9().timeIntervalSinceNow) }
                            } label: {
                                Text("Snooze").font(.subheadline.weight(.medium))
                                    .padding(.horizontal, 12).padding(.vertical, 7)
                                    .background(Color.secondary.opacity(0.15), in: Capsule())
                            }
                            Button {
                                handled.insert(r.id)
                                Task { await store.complete(r) }
                            } label: {
                                Text("Done").font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                                    .padding(.horizontal, 14).padding(.vertical, 7)
                                    .background(Theme.tide, in: Capsule())
                            }
                            .buttonStyle(.borderless)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle("\(items.count) reminders at once")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Close") { dismiss() } }
            }
            .safeAreaInset(edge: .bottom) {
                HStack(spacing: 10) {
                    Button {
                        let all = items
                        all.forEach { handled.insert($0.id) }
                        Task { for r in all { await store.complete(r) } }
                    } label: { Text("All done").bold().frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent)
                    Button {
                        items.forEach { snooze($0, 600) }
                    } label: { Text("Snooze all 10 min").frame(maxWidth: .infinity) }
                    .buttonStyle(.bordered)
                }
                .controlSize(.large)
                .padding()
                .background(.bar)
            }
            .onChange(of: items.isEmpty) { _, empty in if empty { dismiss() } }
        }
        .presentationDetents([.medium, .large])
    }

    private func snooze(_ r: Reminder, _ secs: TimeInterval) {
        handled.insert(r.id)
        Task { await store.update(r.id, ["snoozeUntil": API.iso(Date().addingTimeInterval(secs))]) }
    }

    private static func tomorrow9() -> Date {
        let cal = Calendar.current
        let t = cal.date(byAdding: .day, value: 1, to: Date()) ?? Date()
        return cal.date(bySettingHour: 9, minute: 0, second: 0, of: t) ?? t
    }
}
